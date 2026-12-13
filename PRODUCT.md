# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The primary users are the developers on a team that works with AI coding agents. Any developer opens the console when they see guidance their agents should follow, or stop following. They draft or edit a standard and submit it as a Change for review.

Workspace roles:

- **Member:** drafts standards and submits Changes.
- **Maintainer:** drafts, and reviews teammates' Changes. Nobody can approve their own Change.
- **Admin:** reviews, manages members and classification labels, and issues MCP Tokens.

Muster is in a pilot with a real team.

## Product Purpose

Muster keeps a team's coding standards for AI agents in one versioned, reviewed place, and delivers the approved standards to whichever agent client each developer uses. Success means the team writes a standard once, reviews it once, and agents follow it in every client the team uses, with no copy maintained per client.

## Positioning

One source of standards across agent clients: Claude Code, GitHub Copilot CLI, OpenAI Codex CLI, and Google Antigravity. A shared `CLAUDE.md` or `AGENTS.md` file fixes one format and loads everything every time. Muster keeps canonical, reviewed content and delivers it through portable workflow bundles and explicit Briefs. Client-specific adapters translate that content rather than fork it.

Open: native output exists today only for Claude Code. The supported delivery mode and tier for each other client are still being verified. Don't claim parity before it is measured.

## Operating Context

- **Web console** (`packages/web`): browse the catalog, edit drafts, submit and review Changes, manage members, labels and MCP Tokens, and configure workflows. It runs against the NestJS/PostgreSQL backend (`packages/server`), which also serves a read-only MCP endpoint, or the alternate Cloudflare Worker/D1 backend (`packages/worker`), which has no MCP.
- **MCP:** the `list_standards` and `get_standard` tools over Streamable HTTP, authorized with an admin-issued bearer token. They expose approved versions only.
- **Offline `std` CLI** (`packages/runtime`, bundled as `plugin/dist/std.mjs`): `build` activates a local snapshot; `why` explains rule selection; `brief` composes guidance for a Role, task and target paths; `export` writes native Claude Code files; `workflow prepare` stages a portable bundle.
- **Workflows:** a fixed plan → implement & verify → independent review sequence. Each step has a preferred client. The console downloads JSON for `std workflow prepare`. Neither the console nor the CLI launches agents.

## Capabilities and Constraints

- Item kinds: Rule, Agent Profile, Project, Stack, Kit, Settings, Fixture. Each item has a stable `kind:id` key and separate draft and approved pointers.
- A Change submits specific saved versions. Approval moves the approved pointers. It doesn't deploy anything or update a running agent's configuration.
- Drafts and open Changes are never exposed over MCP.
- A Brief is advisory and grants no permissions. Discovery Tags and classification help people find items but don't decide which Rules apply.
- Demo sign-in is for local previews only and is not production authentication.
- Use the glossary terms in `docs/glossary.md`: Role, Agent Profile, Brief, Skill, Template, Discovery Tag, MCP Token. Avoid "per-task profile" and "policy enforcement".

## Brand Commitments

- Name: Muster. Mark: `packages/web/src/assets/muster-link.svg` (also the favicon).
- Voice in the shipped copy: plain, sentence case, and explicit about what an action does and doesn't do (for example, "Saving a draft does not publish it." and "Approval … does not deploy or update agent configuration.").

## Evidence on Hand

- Sample content: `fixtures/authoring-preview.json` (seeded preview items and Changes) and `fixtures/corpus-acme/` (offline corpus).
- Docs: `docs/architecture.md`, `docs/glossary.md`, `docs/portable-agent-workflow.md`, `docs/portable-workflow-assets.md`.
- No pilot metrics, testimonials, customer names or benchmark results are recorded. Don't invent them.

## Product Principles

1. **Approved means reviewed.** Nothing reaches an agent without another person's approval.
2. **Author once, deliver anywhere.** Standards don't fork per client. When a client can't honor a selector, deliver the Brief explicitly rather than broaden or drop the Rule.
3. **Anyone can propose; review is the gate.** Drafting is open to every member, so it should be quick to start.
4. **Say the boundary.** Every action states what it does and doesn't do: publishing, deploying, launching agents, granting permissions.

## Accessibility & Inclusion

No formal standard has been set. The console's browser tests already check visible keyboard focus, at least 4.5:1 text contrast and 3:1 UI contrast in light and dark themes, reduced motion, and layouts down to a 320px viewport. Keep those checks passing.
