import type { AuthoredItem } from "@std/core";
import { GitBranch } from "lucide-react";
import { useId, useState } from "react";
import type { Diagnostic } from "../../../shared/standards/diagnostics.tsx";
import { ListField, TextField } from "../../../shared/ui/fields.tsx";
import { ChoiceSelect } from "../../../shared/ui/primitives.tsx";
import { visibleText } from "../../../shared/text.ts";

type Git = NonNullable<Extract<AuthoredItem, { kind: "project" }>["git"]>;
type Model = "none" | "github-flow" | "git-flow" | "release-branches" | "custom";

/** Common Git models and the Git workflow each one fills in. */
const presets = [
  { value: "github-flow", label: "GitHub flow", git: { base_branch: "main", protected_branches: ["main"] } },
  { value: "git-flow", label: "Git flow", git: { base_branch: "develop", protected_branches: ["main", "develop", "release/*", "hotfix/*"] } },
  { value: "release-branches", label: "Release branches", git: { base_branch: "main", protected_branches: ["main", "release/*"] } },
] as const satisfies readonly { value: Model; label: string; git: Git }[];

const models: { value: Model; label: string }[] = [
  { value: "none", label: "None" },
  ...presets.map(({ value, label }) => ({ value, label })),
  { value: "custom", label: "Custom" },
];

const sameBranches = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

/** The preset whose base and protected branches (in any order) equal `git`, otherwise Custom; None without a Git workflow. */
const detectModel = (git: Git | undefined): Model => !git ? "none" :
  presets.find((preset) => preset.git.base_branch === git.base_branch &&
    sameBranches(preset.git.protected_branches, git.protected_branches))?.value ?? "custom";

/** The error messages for `path` and, with `entries`, for each entry under it, which names the entry it is about. */
const errorsAt = (problems: readonly Diagnostic[], path: string, entries?: readonly string[]) => problems.flatMap(({ severity, field, message }) => {
  if (severity !== "error" || field === undefined) return [];
  if (field === path) return [message];
  if (!entries || !field.startsWith(`${path}.`)) return [];
  const entry = entries[Number(field.slice(path.length + 1))];
  return [entry === undefined ? message : `${visibleText(entry)}: ${message}`];
}).join(" ") || undefined;

/**
 * The Project's Git workflow: the branch pull requests target and the branches agents must never push to. `problems` are
 * the draft's diagnostics; errors about the base or protected branches are shown on those fields.
 */
export const GitWorkflowFields = ({ git, setGit, problems = [] }: {
  git: Git | undefined;
  setGit: (git: Git | undefined) => void;
  problems?: readonly Diagnostic[];
}) => {
  const field = useId();
  // Choosing Custom keeps the select on Custom even while the values still equal a preset.
  const [customChosen, setCustomChosen] = useState(false);
  // A preset replaces the protected list, so the list field restarts from the new values.
  const [filled, setFilled] = useState(0);
  const model = customChosen && git ? "custom" : detectModel(git);

  const choose = (next: Model) => {
    setCustomChosen(next === "custom");
    setFilled((count) => count + 1);
    if (next === "none") setGit(undefined);
    else if (next === "custom") setGit(git ?? { base_branch: "main", protected_branches: ["main"] });
    else {
      const preset = presets.find(({ value }) => value === next)!.git;
      setGit({ base_branch: preset.base_branch, protected_branches: [...preset.protected_branches] });
    }
  };

  return <section className="flow editor-section" aria-labelledby={`${field}-heading`}>
    <div className="form-section-title">
      <h3 id={`${field}-heading`} className="section-heading"><GitBranch size={16} aria-hidden="true" />Git workflow</h3>
      <p>The branch pull requests target and the branches agents must never push to. The console doesn’t read or change your repository.</p>
    </div>
    <div className="field-grid">
      <div className="field">
        <label htmlFor={`${field}-model`}>Git model</label>
        <ChoiceSelect id={`${field}-model`} label="Git model" value={model} descriptionId={`${field}-model-hint`}
          onValueChange={choose} options={models} />
        <small id={`${field}-model-hint`}>{git
          ? "Choosing a model fills both fields. Editing them switches to Custom."
          : "Without a Git workflow, agents can’t push to main, master or the branch a run starts from."}</small>
      </div>
      {git && <TextField label="Base branch" value={git.base_branch} mono
        hint="Pull requests target this branch." error={errorsAt(problems, "git.base_branch")}
        onChange={(base_branch) => setGit({ ...git, base_branch })} />}
    </div>
    {git && <>
      <ListField key={filled} label="Protected branches" values={git.protected_branches} rows={4} mono
        error={errorsAt(problems, "git.protected_branches", git.protected_branches)}
        hint="One branch or pattern per line. * matches within one part of a branch name, as in release/*; ** matches any number of parts, as in hotfix/**."
        onChange={(entries) => setGit({ ...git, protected_branches: entries.map((entry) => entry.trim()) })} />
      {git.protected_branches.length > 0 && <div className="git-preview">
        <p>Agents can’t push to: {git.protected_branches.map((pattern, index) => <span key={index}>
          {index > 0 && ", "}<code>{visibleText(pattern)}</code>
        </span>)}.</p>
        <small className="muted">Runs also refuse the base branch, main, master and the branch a run starts from.</small>
      </div>}
    </>}
  </section>;
};
