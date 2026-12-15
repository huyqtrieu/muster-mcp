import { links } from "../../app/routes.ts";
import { useApprovedSnapshot } from "../../shared/standards/approved-snapshot.ts";
import { Failure, Loading } from "../../shared/ui/feedback.tsx";
import { visibleText } from "../../shared/text.ts";

/** The approved Rules scoped to a Project and the Fixtures that run in it, with a way into the Brief preview. */
export const ProjectUsage = ({ projectId }: { projectId: string }) => {
  const state = useApprovedSnapshot();
  const snapshot = "data" in state ? state.data.snapshot : undefined;
  const rules = snapshot?.items.filter((item) => item.kind === "rule" && item.when.projects?.includes(projectId)) ?? [];
  const fixtures = snapshot?.fixtures.filter((fixture) => fixture.project === projectId) ?? [];
  return <section className="project-usage" aria-labelledby="project-usage-heading">
    <h2 id="project-usage-heading" className="section-heading">Used by this Project</h2>
    {"loading" in state ? <Loading what="approved standards" framed={false} />
      : "error" in state ? <Failure error={state.error} retry={state.retry} />
      : !snapshot ? <Failure error={new Error("The approved standards don’t compile.")} fallback="The approved standards don’t compile, so usage can’t be shown." />
      : <>
        <div>
          <h3>Rules scoped to it</h3>
          {rules.length ? <ul>{rules.map((rule) => <li key={rule.id}>
            <a href={links.item(`rule:${rule.id}`)}>{visibleText(rule.kind === "rule" && rule.summary.trim() ? rule.summary : `rule:${rule.id}`)}</a>
            <code>{visibleText(`rule:${rule.id}`)}</code>
          </li>)}</ul> : <p className="muted">None</p>}
        </div>
        <div>
          <h3>Fixtures</h3>
          {fixtures.length ? <ul>{fixtures.map((fixture) => <li key={fixture.id}>
            <a href={links.item(`fixture:${fixture.id}`)}>{visibleText(fixture.id)}</a>
          </li>)}</ul> : <p className="muted">None</p>}
        </div>
        <a className="detail-link" href={links.preview({ project: projectId })}>Preview a Brief in this Project</a>
      </>}
  </section>;
};
