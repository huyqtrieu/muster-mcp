import type { AuthoredItem } from "@std/core";
import { NamedBodyFields, type NamedBodyCopy } from "./NamedBodyFields.tsx";

type Template = Extract<AuthoredItem, { kind: "template" }>;

const copy: NamedBodyCopy = {
  intro: "Set the format of what an agent writes. A workflow step that names this Template asks its agent to follow it; nothing checks the output.",
  namePlaceholder: "e.g. Pull request description",
  idPlaceholder: "e.g. pr-description",
  descriptionHint: "What the output is for, in a sentence or two.",
  descriptionPlaceholder: "e.g. The description a pull request opens with.",
  bodyHint: "The Markdown shape of the output, such as its headings.",
  bodyPlaceholder: "## Summary\n\n## Why\n\n## How it was tested\n\n## Risks",
};

export const TemplateFields = ({ template, setTemplate, locked }: {
  template: Template; setTemplate: (template: Template) => void; locked: boolean;
}) => <NamedBodyFields item={template} setItem={setTemplate} locked={locked} copy={copy} />;
