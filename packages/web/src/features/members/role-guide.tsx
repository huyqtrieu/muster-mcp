import { useId } from "react";
import { roleAbilities, roleNames, teamRoles } from "../../shared/roles.ts";

/**
 * What each workspace role can do, one line each. It sits beside the Members table on wide screens and after it on
 * narrower ones. It holds no data, so it shows at once, while the table loads too.
 */
export const RoleGuide = () => {
  const heading = useId();
  return <section className="panel flow role-guide" aria-labelledby={heading}>
    <h2 id={heading} className="section-heading">What each role can do</h2>
    <dl className="role-guide-list">{teamRoles.map((role) => <div key={role}>
      <dt>{roleNames[role]}</dt>
      <dd>{roleAbilities[role]}</dd>
    </div>)}</dl>
  </section>;
};
