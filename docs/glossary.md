# Glossary

Muster keeps team coding standards in one place. The offline runtime can use those standards to compose guidance for an agent's assignment.

## Language

**Role**:
A responsibility an agent takes on for an assignment, such as coder or reviewer. A role is distinct from a technology stack or task type.

**Agent Profile**:
The team's standing configuration for a **Role**: its instructions, definition of done, and associated standards.
_Avoid_: Brief, per-task profile

**Brief**:
The guidance for one assignment, drawn from an **Agent Profile** and the standards relevant to that assignment's project, task, and target files. It is advisory and does not grant permissions.
_Avoid_: Agent Profile, policy enforcement

**Discovery Tag**:
A topic label on a Rule, Project, or **Agent Profile** that helps people and agents find relevant guidance. It does not determine whether a Rule applies or grant access.

**MCP Token**:
A credential issued by a workspace admin to one team member for connecting an MCP client to the approved standards.
