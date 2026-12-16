import type { AuthoredItem } from "@std/core";
import { LinkFields } from "./LinkFields.tsx";
import { NamedBodyFields, type NamedBodyCopy } from "./NamedBodyFields.tsx";

type Skill = Extract<AuthoredItem, { kind: "skill" }>;

const copy: NamedBodyCopy = {
  intro: "Teach agents how to do a kind of work. A workflow step that names this Skill hands it to its agent as guidance.",
  namePlaceholder: "e.g. Create a pull request",
  idPlaceholder: "e.g. create-pr",
  descriptionHint: "When agents should use this Skill, in a sentence or two.",
  descriptionPlaceholder: "e.g. Use when a step opens the pull request.",
  bodyHint: "Markdown instructions, such as what to check first and which command to run.",
  bodyPlaceholder: "e.g. Create the branch from the approved base, then open the pull request with gh pr create.",
};

export const SkillFields = ({ skill, setSkill, locked }: { skill: Skill; setSkill: (skill: Skill) => void; locked: boolean }) =>
  <NamedBodyFields item={skill} setItem={setSkill} locked={locked} copy={copy}>
    <LinkFields item={skill} setItem={setSkill} links={["rules", "templates"]} />
  </NamedBodyFields>;
