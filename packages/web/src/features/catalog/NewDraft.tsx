import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { kindOptions, type Identity, type Kind, type SavedDraft } from "../../shared/api/authoring.ts";
import { Diagnostics } from "../../shared/standards/diagnostics.tsx";
import { DraftEditor } from "./editor/DraftEditor.tsx";
import { starterItem } from "./examples.ts";
import { links } from "../../app/routes.ts";
import { buttonVariants, ChoiceSelect } from "../../shared/ui/primitives.tsx";

export const NewDraft = ({ identity }: { identity: Identity }) => {
  const [saved, setSaved] = useState<SavedDraft>();
  const [kind, setKind] = useState<Kind>("rule");
  return <div className="new-draft-workspace flow">
    <header className="page-heading">
      <div className="draft-title">
        <a className={buttonVariants({ variant: "ghost", size: "icon" })} href={links.standards}
          aria-label="Back to standards" title="Back to standards"><ArrowLeft aria-hidden="true" /></a>
        <h1>New draft</h1>
      </div>
      {!saved && <div className="kind-picker">
        <label htmlFor="draft-kind">Kind</label>
        <ChoiceSelect id="draft-kind" label="Kind" value={kind} descriptionId="draft-kind-hint"
          options={kindOptions} onValueChange={setKind} />
        <span id="draft-kind-hint" className="sr-only">Switching kinds replaces the editor with that kind’s starter example.</span>
      </div>}
    </header>
    {saved ? <section className="panel flow">
      <p className="notice" role="status">Draft v{saved.draft.version} saved.</p>
      <Diagnostics entries={saved.warnings} title="Save warnings" />
      <p>Digest <code>{saved.draft.digest}</code></p>
      <div><a className="button" href={links.item(saved.key)}>Open draft</a></div>
    </section> : <DraftEditor key={kind} initial={starterItem(kind, identity.email)} onSaved={setSaved} />}
  </div>;
};
