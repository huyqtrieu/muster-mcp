CREATE TABLE member (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('member', 'maintainer', 'admin')),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1))
);

INSERT INTO member (email, role) VALUES
  ('member@example.test', 'member'),
  ('maintainer@example.test', 'maintainer'),
  ('admin@example.test', 'admin');

CREATE TABLE dev_session (
  hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES member(email),
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX dev_session_email ON dev_session(email);

CREATE TABLE audit (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL REFERENCES member(email),
  action TEXT NOT NULL,
  object TEXT NOT NULL,
  detail TEXT NOT NULL
);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit
BEGIN
  SELECT RAISE(ABORT, 'append-only');
END;

CREATE TABLE item (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('rule', 'stack', 'kit', 'agent', 'project', 'settings', 'fixture')),
  id TEXT NOT NULL,
  draft_version INTEGER,
  approved_version INTEGER,
  CHECK (key = kind || ':' || id),
  FOREIGN KEY (key, draft_version) REFERENCES item_version(item_key, version),
  FOREIGN KEY (key, approved_version) REFERENCES item_version(item_key, version)
);

CREATE TABLE item_version (
  item_key TEXT NOT NULL REFERENCES item(key),
  version INTEGER NOT NULL CHECK (version > 0),
  etag TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL,
  digest TEXT NOT NULL,
  author TEXT NOT NULL REFERENCES member(email),
  created_at TEXT NOT NULL,
  PRIMARY KEY (item_key, version)
) WITHOUT ROWID;

-- A Version insert is the only way to open an Item. Creation and pointer
-- changes cannot leave a placeholder item behind after a failed precondition.
CREATE TRIGGER item_version_open_item BEFORE INSERT ON item_version
BEGIN
  INSERT INTO item (key, kind, id)
  VALUES (NEW.item_key, substr(NEW.item_key, 1, instr(NEW.item_key, ':') - 1),
    substr(NEW.item_key, instr(NEW.item_key, ':') + 1))
  ON CONFLICT (key) DO NOTHING;
END;

CREATE TRIGGER item_version_advance_draft AFTER INSERT ON item_version
BEGIN
  UPDATE item SET draft_version = NEW.version WHERE key = NEW.item_key;
END;
CREATE TRIGGER item_version_no_update BEFORE UPDATE ON item_version
BEGIN
  SELECT RAISE(ABORT, 'immutable');
END;
CREATE TRIGGER item_version_no_delete BEFORE DELETE ON item_version
BEGIN
  SELECT RAISE(ABORT, 'immutable');
END;

CREATE TABLE change_record (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected')),
  author TEXT NOT NULL REFERENCES member(email),
  reviewer TEXT REFERENCES member(email),
  note TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  CHECK (
    (status = 'open' AND reviewer IS NULL AND note IS NULL AND reviewed_at IS NULL)
    OR (status != 'open' AND reviewer IS NOT NULL AND author != reviewer AND reviewed_at IS NOT NULL)
  )
);
CREATE INDEX change_by_time ON change_record (created_at DESC, id DESC);

CREATE TABLE change_item (
  change_id TEXT NOT NULL REFERENCES change_record(id),
  item_key TEXT NOT NULL REFERENCES item(key),
  position INTEGER NOT NULL,
  before_version INTEGER,
  to_version INTEGER NOT NULL,
  PRIMARY KEY (change_id, item_key),
  UNIQUE (change_id, position),
  FOREIGN KEY (item_key, before_version) REFERENCES item_version(item_key, version),
  FOREIGN KEY (item_key, to_version) REFERENCES item_version(item_key, version)
) WITHOUT ROWID;

-- The guarded status update, local approval pointers, and audit commit together.
CREATE TRIGGER change_review AFTER UPDATE OF status ON change_record
WHEN OLD.status = 'open' AND NEW.status != 'open'
BEGIN
  UPDATE item SET approved_version = (
    SELECT to_version FROM change_item WHERE change_id = NEW.id AND item_key = item.key
  )
  WHERE NEW.status = 'approved' AND key IN (SELECT item_key FROM change_item WHERE change_id = NEW.id);

  INSERT INTO audit (ts, actor, action, object, detail)
  VALUES (NEW.reviewed_at, NEW.reviewer, 'change_reviewed', NEW.id, json_object('status', NEW.status));
END;
