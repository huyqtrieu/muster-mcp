import { stringify } from "yaml";
import type { StandardsFile } from "./layout.ts";
import type { Snapshot, WorkflowItem } from "./schema.ts";

/**
 * Render the authored layout, not a serialization of compiled Snapshot internals.
 * Snapshots do not carry workflows, so callers pass authored workflow items separately.
 */
export function renderStandards(snapshot: Snapshot, workflows: readonly WorkflowItem[] = []): StandardsFile[] {
  const files: StandardsFile[] = [];
  const fixtures = [];
  for (const item of [snapshot.settings, ...snapshot.stacks, ...snapshot.projects, ...snapshot.items, ...workflows, ...snapshot.fixtures]) {
    const { kind, id, ...fields } = item;
    delete (fields as { digest?: string }).digest;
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
      case "skill":
        files.push(markdown(`skills/${id}/SKILL.md`, item));
        break;
      case "template":
        files.push(markdown(`templates/${id}.md`, item));
        break;
      case "command":
        files.push(markdown(`commands/${id}.md`, item));
        break;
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

/**
 * A Skill as an agent client reads it: front matter that names it by its ID (what clients expect) with its description,
 * a blank line, then the body. The display name stays in the catalog.
 */
export function renderAgentSkill({ id, description, body }: { id: string; description: string; body: string }): string {
  return `---\n${yaml("SKILL.md", { name: id, description }).text}---\n\n${body}\n`;
}

/**
 * Front matter, a blank line, then the body, as `loadStandards` reads a Skill, Template or Command. Link lists follow the
 * other fields and are left out when empty.
 */
function markdown(path: string, { name, description, argument_hint, body, rules, templates }: {
  name: string; description: string; argument_hint?: string; body: string; rules?: string[]; templates?: string[];
}): StandardsFile {
  const meta = {
    name, description,
    ...argument_hint === undefined ? {} : { argument_hint },
    ...rules?.length ? { rules } : {},
    ...templates?.length ? { templates } : {},
  };
  return { path, text: `---\n${yaml(path, meta).text}---\n\n${body}\n` };
}
