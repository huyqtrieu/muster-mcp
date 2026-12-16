import type { AuthoredItem } from "@std/core";
import { LinkFields } from "./LinkFields.tsx";
import { NamedBodyFields, type NamedBodyCopy } from "./NamedBodyFields.tsx";

type Command = Extract<AuthoredItem, { kind: "command" }>;

const copy: NamedBodyCopy = {
  intro: "A prompt an agent runs by name, like /review-pr. Muster delivers the text; it never runs it.",
  namePlaceholder: "e.g. Review a pull request",
  idPlaceholder: "e.g. review-pr",
  descriptionHint: "What the Command does, in a sentence. Clients show this next to its name.",
  descriptionPlaceholder: "e.g. Review a pull request against the approved Rules.",
  argumentHint: { hint: "Optional. What to type after the name.", placeholder: "e.g. [pr-number]" },
  bodyLabel: "Prompt",
  bodyHint: "The prompt the agent receives when the Command runs, in Markdown.",
  bodyPlaceholder: "e.g. Review the pull request the user names. Check it against the approved Rules and list what to change.",
};

export const CommandFields = ({ command, setCommand, locked }: { command: Command; setCommand: (command: Command) => void; locked: boolean }) =>
  <NamedBodyFields item={command} setItem={setCommand} locked={locked} copy={copy}>
    <LinkFields item={command} setItem={setCommand} links={["rules", "templates"]} />
  </NamedBodyFields>;
