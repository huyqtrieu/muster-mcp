import { stringify } from "yaml";
import type { StandardsFile } from "./layout.ts";
import type { Snapshot } from "./schema.ts";

/** Render the authored layout, not a serialization of compiled Snapshot internals. */
export function renderStandards(snapshot: Snapshot): StandardsFile[] {
  const files: StandardsFile[] = [];
  const fixtures = [];
  for (const item of [snapshot.settings, ...snapshot.stacks, ...snapshot.projects, ...snapshot.items, ...snapshot.fixtures]) {
    const { kind, id, digest: _digest, ...fields } = item;
    switch (kind) {
      case "fixture":
        fixtures.push({ id, ...fields });
        break;
      case "kit": {
        const root = `kits/${id}`;
        files.push(yaml(`${root}/kit.yaml`, { ...fields, files: item.files.map(({ path }) => ({ path })) }));
        for (const { path, body } of item.files) files.push({ path: `${root}/files/${path}`, text: body });
        break;
      }
      case "settings":
        files.push(yaml("settings.yaml", fields));
        break;
      default:
        files.push(yaml(`${kind}s/${id}.yaml`, fields));
    }
  }
  files.push(yaml("fixtures.yaml", fixtures));
  return files;
}

function yaml(path: string, fields: unknown): StandardsFile {
  return { path, text: stringify(fields, { lineWidth: 0, aliasDuplicateObjects: false }) };
}
