import type { AuthoredItem } from "@std/core";
import type { Diagnostic } from "../../../shared/standards/diagnostics.tsx";
import { ListField, TextField } from "../../../shared/ui/fields.tsx";
import { ChoiceSelect } from "../../../shared/ui/primitives.tsx";
import { GitWorkflowFields } from "./GitWorkflowFields.tsx";

type Project = Extract<AuthoredItem, { kind: "project" }>;
export const projectSections = ["identity", "commands", "git"] as const;
export type ProjectSection = typeof projectSections[number];
export const projectTabs: Record<ProjectSection, string> = { identity: "Identity", commands: "Commands", git: "Git workflow" };
/** The tab that holds a field of a Project, so a changed field can mark its tab. */
export const projectSectionOf = (path: string[]): ProjectSection => {
  const field = path[0] ?? "";
  if (field === "git") return "git";
  return field === "config" || field === "ungated" ? "commands" : "identity";
};

/** One tab of a Project: who it is (Identity), what agents run and avoid (Commands), or its Git workflow. */
export const ProjectFields = ({ project, setProject, locked, diagnostics, section }: {
  project: Project;
  setProject: (project: Project) => void;
  locked: boolean;
  /** The draft's diagnostics, so a field can show the errors about it. */
  diagnostics?: readonly Diagnostic[];
  section: ProjectSection;
}) => {
  const config = project.config ?? {};
  if (section === "git") return <GitWorkflowFields git={project.git} problems={diagnostics} setGit={(git) => {
    const { git: _previous, ...rest } = project;
    setProject(git ? { ...rest, git } : rest);
  }} />;
  if (section === "commands") return <section className="flow project-section" aria-label="Commands">
    <p className="section-help">Commands are stored as text and are never run here. Use full JSON for folder descriptions, stack overrides, and other settings.</p>
    <div className="field-grid field-trio">
      {(["test", "lint", "run"] as const).map((field) => <TextField key={field}
        label={`${field.charAt(0).toUpperCase()}${field.slice(1)} command`} value={config[field] ?? ""}
        onChange={(text) => setProject({ ...project, config: { ...config, [field]: text || undefined } })} />)}
    </div>
    <div className="field-grid field-pair">
      <ListField label="Do not touch" hint="Paths agents are told not to change, one per line." values={config.do_not_touch} onChange={(do_not_touch) =>
        setProject({ ...project, config: { ...config, do_not_touch } })} />
      <ListField label="Ungated paths" hint="Files that receive no Rules, such as generated/**." values={project.ungated} onChange={(ungated) => setProject({ ...project, ungated })} />
    </div>
  </section>;
  return <section className="flow project-section" aria-label="Identity">
    <div className="field-grid field-pair">
      <TextField label="ID" value={project.id} disabled={locked} onChange={(id) => setProject({ ...project, id })}
        hint={locked ? "Item IDs cannot change after creation." : "Use a single ID segment, such as example-app."} />
      <div className="field">
        <label htmlFor="project-mode">Mode</label>
        <ChoiceSelect id="project-mode" label="Mode" value={project.mode} descriptionId="project-mode-hint"
          onValueChange={(mode) => setProject({ ...project, mode })}
          options={[
            { value: "observe", label: "Observe" },
            { value: "inject", label: "Inject" },
            { value: "enforce", label: "Enforce" },
          ]} />
        <small id="project-mode-hint">This setting is authored here; the console does not activate it.</small>
      </div>
    </div>
    <div className="field-grid field-pair">
      <ListField label="Repository remotes" hint="Git remote URLs that identify this Project, one per line." values={project.match.remotes} onChange={(remotes) =>
        setProject({ ...project, match: { ...project.match, remotes } })} />
      <ListField label="Root globs" hint="Checkout folders that identify this Project, such as **/example-app." values={project.match.roots} onChange={(roots) =>
        setProject({ ...project, match: { ...project.match, roots } })} />
    </div>
  </section>;
};
