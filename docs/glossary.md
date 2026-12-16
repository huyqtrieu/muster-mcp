# Glossary

Muster keeps team coding standards in one place. The offline runtime can use those standards to compose guidance for an agent's assignment.

## Language

**Role**:
A responsibility an agent takes on for an assignment, such as coder or reviewer. A role is distinct from a technology stack or task type.

**Agent Profile**:
The team's standing configuration for a **Role**: its instructions, definition of done, and associated standards. It can also link Skills and output Templates, which agents get with it, including in a workflow step that uses it, whose bundle stages them beside the step's own.
_Avoid_: Brief, per-task profile

**Brief**:
The guidance for one assignment, drawn from an **Agent Profile** and the standards relevant to that assignment's project, task, and target files. It is advisory and does not grant permissions.
_Avoid_: Agent Profile, policy enforcement

**Skill**:
Approved instructions that teach an agent how to do one kind of work, such as opening a pull request. An agent step names the Skills it uses, and its bundle stages each one beside the step's **Brief**. A Skill can link the Rules to follow first and the Templates for its output; agents get the approved versions with it, before they start. A Skill is advisory and never affects which Rules are selected.
_Avoid_: asset (the reviewed external planning, TDD, verification and review assets)

**Template**:
The approved format of an output an agent writes, such as a pull request description. An agent step names its Templates, and the agent writes the step's output in that format. A Skill, Command or Agent Profile can link Templates as its output format. Nothing fills in or checks a Template automatically.
_Avoid_: example (a starter workflow in the workflow editor)

**Command**:
Approved text an agent runs by name, like `/review-pr` in Claude Code. Muster delivers the text and never runs it. A Command exports to `.claude/commands/<id>.md` and `std pull --id command:<id>` accepts its key. It can link Rules to follow first and Templates for its output, which are delivered with it. It is advisory, never affects which Rules are selected, and is not staged into workflow bundles yet.
_Avoid_: shell command (the test, lint and build commands a **Project** records)

**Project**:
How Muster recognises one codebase, by Git remote or checkout folder, and the commands, paths and Git workflow that apply there. A Rule can be scoped to a Project, and a Brief is composed for one.

**Brief preview**:
A console page (`#/preview`) that shows which approved Rules a **Brief** would select for a **Role**, **Project**, optional file path and task. It reads approved standards, plus one draft only when you ask for it (`with=<key>`), and is advisory like the Brief itself.
_Avoid_: policy enforcement

**Git workflow**:
A Project's declaration of the branch pull requests target (`base_branch`) and the branches an agent must never push to (`protected_branches`, names or patterns). A workflow run pins it and checks the pull request's branch against it. These checks catch mistakes and drift; they do not replace branch protection on the Git host.
_Avoid_: branch policy, policy enforcement

**Discovery Tag**:
A topic label on a Rule, Project, or **Agent Profile** that helps people and agents find relevant guidance. It does not determine whether a Rule applies or grant access.

**MCP Token**:
A credential issued by a workspace admin to one team member for connecting an MCP client to the approved standards.
