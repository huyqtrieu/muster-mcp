-- SQLite cannot alter a CHECK in place, so rebuild item with 'skill' and 'template' allowed.
--
-- The rows wait in a plain copy while item is dropped and created again under its
-- own name. Inserting them into the new item clears the deferred foreign key
-- violations that the drop leaves on item_version and change_item, so the commit
-- passes. Building item_next and renaming it instead would leave those violations
-- counted, and the rename rejects the triggers that name item while it is gone.
-- The triggers on item_version and change_record that write item, and the foreign
-- keys from item_version and change_item, keep naming item and so survive as they
-- are. item has no indexes or triggers of its own beyond its primary key.
PRAGMA defer_foreign_keys = ON;

CREATE TABLE item_previous (
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  draft_version INTEGER,
  approved_version INTEGER
);
INSERT INTO item_previous (key, kind, id, draft_version, approved_version)
SELECT key, kind, id, draft_version, approved_version FROM item;

DROP TABLE item;

CREATE TABLE item (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('rule', 'stack', 'kit', 'agent', 'project', 'settings', 'fixture', 'workflow', 'skill', 'template')),
  id TEXT NOT NULL,
  draft_version INTEGER,
  approved_version INTEGER,
  CHECK (key = kind || ':' || id),
  FOREIGN KEY (key, draft_version) REFERENCES item_version(item_key, version),
  FOREIGN KEY (key, approved_version) REFERENCES item_version(item_key, version)
);

INSERT INTO item (key, kind, id, draft_version, approved_version)
SELECT key, kind, id, draft_version, approved_version FROM item_previous;

DROP TABLE item_previous;
