# AGENTS.md

Guidance for coding agents working in this repository. Read this first, then the linked docs for the area you touch.

## Project overview

Muster keeps a team's coding standards for AI agents in one versioned, reviewed place and delivers the **approved** standards to whichever agent client each developer uses (Claude Code today; Copilot CLI, Codex CLI and Antigravity are being verified). It has two independent workflows:

- **Authoring and review (online):** a React console where any member drafts standards and submits a Change. A maintainer or admin reviews it, and the author can't approve their own Change. Approved versions are exposed read-only over MCP.
- **Offline runtime:** the `std` CLI compiles a YAML standards directory into a local snapshot, explains rule selection, composes task Briefs, exports native Claude Code files, and prepares portable workflow bundles. Workflow runs come in two formats: format 1 is the fixed plan, implement and review run, and format 2 runs the configured step graph from the console. A format 2 agent step can use approved Skills and Templates, and one step can open the pull request. A Command is another item kind: approved text an agent runs by name, exported to `.claude/commands/<id>.md` (snapshot format 6). Format 2 is not yet release-verified.

Read before domain work: [PRODUCT.md](PRODUCT.md) (users, positioning, principles), [docs/architecture.md](docs/architecture.md), [docs/glossary.md](docs/glossary.md), [docs/portable-agent-workflow.md](docs/portable-agent-workflow.md). Use the glossary terms (Role, Agent Profile, Brief, Skill, Template, Command, Discovery Tag, MCP Token). The console's catalog is called the **Library** (`#/library`; the old `#/standards` addresses redirect), and its list pages ten rows at a time. "Template" means only the item kind; the workflow editor's starter workflows are examples. Avoid "per-task profile" and "policy enforcement".

## Repository layout

| Path | Contents |
| --- | --- |
| `packages/core` (`@std/core`) | Schemas (zod), validation/lint, canonical JSON and digests, rule selection, Brief composition, native export. Shared by every other package. Exports `.`, `./authoring`, `./catalog`, `./classification`, `./workflow`. |
| `packages/runtime` (`@std/runtime`) | Offline `std` CLI source (`src/cli.ts`, `src/cli/*`). Bundled by esbuild into `plugin/dist/std.mjs`. |
| `packages/server` (`@std/server`) | NestJS + TypeORM + PostgreSQL authoring API and the read-only MCP endpoint (`src/mcp`). Also serves the built console. |
| `packages/worker` (`@std/worker`) | Alternate Cloudflare Worker (Hono) + D1 authoring API. No MCP. Migrations in `migrations/`. |
| `packages/web` (`@std/web`) | React console (Vite). `src/app` (shell, routes, session), `src/features/*` (catalog, changes, members, classification, mcp, workflows), `src/shared` (api, ui primitives, hooks, text). |
| `plugin/` | Claude Code plugin `std`; `plugin/dist/std.mjs` is a **committed** build artifact. |
| `docker/` | Compose previews: `compose.nest.yaml` (Nest + Postgres, port 8789) and `compose.preview.yaml` (Worker, port 8788). |
| `fixtures/` | `authoring-preview.json` (seed data), `corpus-acme/` (sample offline corpus). |
| `scripts/` | `build.mjs` (CLI bundle), `seed-docker-preview.mjs` (preview seeder). |
| `tools/measure` | Measurement baseline tooling. |
| `docs/` | Architecture, glossary, workflow docs, and `docs/agents/` (tracker, triage, domain). |

## Tech stack and rules

- **Runtime:** Node >= 22.18 (CI uses 22), ESM everywhere (`"type": "module"`).
- **Package manager:** pnpm 12.28.0 workspaces (`packages/*`). Always `pnpm install --frozen-lockfile`, and don't hand-edit `pnpm-lock.yaml`. `workerd` builds are disabled in `pnpm-workspace.yaml`.
- **TypeScript 7** (`tsconfig.base.json`):
  - Compiler options: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `NodeNext` modules.
  - Import local files **with their `.ts`/`.tsx` extension** (`allowImportingTsExtensions`), and use `import type` for type-only imports.
  - `noEmit` everywhere except `packages/server`, which compiles to `dist/`.
  - Web overrides: `Bundler` resolution, `react-jsx`, DOM libs.
- **Validation:** zod 4 for all external input (API bodies, config, env). Keep schemas in `@std/core` when shared.
- **Server:** NestJS modules per feature (`auth`, `catalog`, `changes`, `members`, `classification`, `mcp`, …), TypeORM with SQL migrations in `src/migrations`, MCP via `@modelcontextprotocol/server`.
- **Worker:** Hono on Workers with D1. Run `wrangler types` (part of `typecheck`) after binding changes; `worker-configuration.d.ts` is generated.
- **Web:** React 19, Vite 8, Tailwind 4 (theme only, `@tailwindcss/vite`), Base UI primitives in `src/shared/ui/primitives.tsx` (shadcn-style `cva` variants), lucide-react icons, `@xyflow/react` for the workflow canvas.
  - Styling lives in `src/style.css` CSS custom properties and component classes.
  - Use tokens (`var(--accent)`, `--space-*`, `--radius-control`, …); never hard-code colors.
  - Every route has a layout skeleton (`src/app/route-skeleton.tsx`, `src/shared/ui/skeletons.tsx`) built from the page's own layout classes; loaders never collapse to 0px. A page that gains a column gains it in its skeleton.
  - Wide pages switch to two columns at `@container workspace (min-width: 75rem)`. The workflow canvas fills the window and has a Full screen mode (button, `F`, `Esc`).
  - Every color needs a dark-theme counterpart under `:root[data-theme="dark"]`.
- **Domain invariants:** don't break these.
  - Item keys are `kind:id` and stable.
  - Drafts and approved pointers are separate; approval is the only thing that moves approved.
  - MCP never exposes drafts or open Changes.
  - Briefs are advisory.
  - Classification, Discovery Tags, Skills, Templates and Commands never affect rule *selection*. A Skill, Command or Agent Profile may *link* Rules and Templates (an Agent Profile also Skills), which are delivered with it, one hop deep, approved versions only. A link to something not approved is listed as not included and never fails delivery. Items without links keep their digests, and a catalog that uses links compiles to snapshot format 7 (min_runtime 0.0.6).
  - A Project's Git workflow (`git`: base branch and protected branches) never affects rule selection. It is pinned into a bundle (runbook revision 5) and guards the pull request step; it catches mistakes and does not replace branch protection on the Git host.
  - Canonical digests exclude owner, review date and classification.
  - Changing `packages/core/src/canonical.ts` requires updating its golden test deliberately.
- **Security:** demo sign-in is local-only. The server refuses demo auth on non-loopback hosts (except the Compose preview), and MCP requires demo mode in local previews. Never commit tokens, and never write `MUSTER_MCP_TOKEN` into config files.

## Commands

```sh
pnpm install --frozen-lockfile
pnpm build:app          # build the console into packages/web/dist (needed before backend tests and previews)
pnpm typecheck          # all packages
pnpm test               # node --test across the repo (Postgres suites skip unless enabled)
pnpm build              # regenerate plugin/dist/std.mjs; commit the result
pnpm --dir packages/web test        # Playwright browser suite (needs local Google Chrome or CHROME_EXECUTABLE)
pnpm build:server && pnpm test:postgres   # needs STD_AUTHORING_TEST_DATABASE_URL to a dedicated test DB
```

Run the app locally:

- `pnpm dev:app` builds the console, migrates the local D1 and runs the Worker on **http://127.0.0.1:8787** with demo sign-in. The D1 starts empty, so seed it if you need sample data (see below).
- `pnpm preview:nest` runs Nest + Postgres in Docker on **http://127.0.0.1:8789**, seeded, with MCP at `/mcp`.
- `pnpm preview:worker` runs the Worker in Docker on **http://127.0.0.1:8788**.
- The console's Brief preview lives at `#/preview` (for example `http://127.0.0.1:8787/#/preview`, with `role`, `project`, `path`, `task`, `stacks` and `with` query parameters). It reads approved standards from `GET /api/standards/approved?after=`, a signed-in endpoint on both backends that never returns drafts.
- `node scripts/seed-workflows.mjs --origin http://127.0.0.1:8787` adds the sample Skill and Template and the Rules the sample Skill and Command link (approved) and then the sample workflows (approved, in review, draft) to a running local console through the demo personas; it skips keys that exist and refuses non-loopback origins.
- Offline CLI: `STD_HOME="$(mktemp -d)" node plugin/dist/std.mjs build fixtures/corpus-acme`
- Pull a workflow: `MUSTER_MCP_TOKEN=… node plugin/dist/std.mjs workflow pull <key> --server http://127.0.0.1:8789 --dest <new-dir> --task-file <file>` (paths are optional; none means any repository file) reads the approved workflow and standards from the Nest preview's MCP endpoint into a bundle. The Worker preview has no MCP.
- Pull standards from a bundle: `node plugin/dist/std.mjs pull --bundle <dir> (--id <rule:id|kit:id|skill:id|template:id|command:id> | --role <role> (--path <file> | --task <text>))`, run from the repository root. It reads only the standards the bundle pinned and never contacts a server.

CI (`.github/workflows/ci.yml`) runs `build:app → typecheck → test → build`, fails if `plugin/dist` differs from a fresh build, and runs the Postgres suite separately. Run the same steps before claiming work is done.

## Configuration and environment

| Variable | Used by | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | server | Postgres URL (required). |
| `LOCAL_DEMO_AUTH` | server, worker | `enabled`/`disabled` (default disabled). Demo personas: member, maintainer, admin. |
| `LOCAL_MCP` | server | `enabled` turns on `/mcp`; requires demo auth. |
| `HOST`, `PORT` | server | Default `127.0.0.1:8789`. |
| `WEB_DIRECTORY` | server | Directory of the built console to serve. |
| `STD_DOCKER_PREVIEW` | server, seeder | `nest` lets the Compose preview bind `0.0.0.0:8789`; `1` allows the seeder to run. |
| `STD_HOME` | runtime CLI | Local snapshot state (default `~/.std`); point at a temp dir for tests and fixtures. |
| `STD_AUTHORING_BACKEND=postgres`, `STD_AUTHORING_TEST_DATABASE_URL` | tests | Enable the Postgres suites against a dedicated database. |
| `CHROME_EXECUTABLE` | web browser tests | Chrome/Chromium path if not at the macOS default. |
| `MUSTER_MCP_TOKEN` | MCP clients | Bearer token issued in **Connect MCP**; keep it in the environment only. |

Other config files:

- `packages/worker/wrangler.jsonc` (D1 binding `DB`, assets from `../web/dist`, port 8787).
- `docker/*.yaml`.
- `plugin/.claude-plugin/plugin.json`.
- `.impeccable/` (design tooling; see below).
- Worker secrets go in `packages/worker/.dev.vars`, which is git-ignored.

## Testing conventions

- Tests use `node:test` + `node:assert/strict` in `.mjs` files under each package's `test/`, with helpers in `test-support/`. There is no Jest or Vitest.
- **Web:** browser cases live in `packages/web/browser/*.cases.mjs`, imported by `console.browser.mjs`. They run the console in Vite with a synthetic `/api` fixture and assert on accessible roles and names. Changing visible copy usually means updating a case.
- **Behaviour:** test observable behaviour through public interfaces, not internals. Keep fixtures small and synthetic.

## UI and design

- **Design system:** [DESIGN.md](DESIGN.md) (North Star "The Atelier") and `.impeccable/design.json` describe the console's design system. Follow its named rules:
  - One accent color (Atelier Plum, `--accent`). Tint only by meaning: plum tint for drafts and agent steps, sage tint for the catalog and gates.
  - Status colors only for review state, always with a text label.
  - Sentence case; no uppercase or tracked labels.
  - IDs and source shown literally, in mono when shown as code.
  - Radii by role: 22px cards, 16px soft surfaces (trays, notices, menus, workflow nodes), 12px controls, 8px chips, pills for badges.
  - Soft green-tinted shadows, none on nested elements or tinted panels. The plum glow belongs only to the primary button; the nav marker and the chosen segment are flat plum fills.
  - One type scale (12, 14, 16, 20, page title) and two weights (400, 600; 650 for Bricolage titles only).
  - Bricolage Grotesque for titles, Figtree for UI text, Fragment Mono for IDs.
  - Gentle spring motion, removed under `prefers-reduced-motion`.
- **Copy:** plain, sentence case, and explicit about what an action does and doesn't do. Keep one name per action through a flow (button "Submit for review" → heading "Submit for review").
- **Accessibility floor**, enforced by tests: visible keyboard focus, 4.5:1 text contrast and 3:1 UI contrast in both themes, `prefers-reduced-motion`, and no horizontal scroll at 320px.
- **Impeccable:** the skill is installed (`/impeccable`, `.claude/skills/impeccable`). Its hooks run on Edit/Write. `/impeccable critique` snapshots go to `.impeccable/critique/`.

## Git and workflow conventions

- **Branches:** `main` is the integration target. Feature work happens on `ticket/*`, `ux/*` or `integration/*` branches, often in git worktrees under `.worktrees/` (git-ignored).
- **Commits:**
  - Subject in imperative sentence case, describing the user-visible effect ("Allow reviewers to close stale changes without approving them"). Merge commits name the merged effort.
  - Commit or push only when asked.
  - `plugin/dist/std.mjs` must match `pnpm build` in any commit that changes runtime or core code.
- **Removed on purpose:** the root planning docs (`ARCHITECTURE.md`, the old backend `DESIGN.md`, `IMPLEMENTATION-PLAN.md`, `REVIEW.md`, `GLOSSARY.md`), `spike/`, and tracked `.scratch/` tickets were deleted upstream. Today's root `DESIGN.md` is the console design system, not that document. Don't restore them from older branches or stashes when merging. The current docs live in `docs/`.
- **Ignored files are not backed up:**
  - `.scratch/` (local specs and tickets) and `.worktrees/` hold work that exists nowhere else.
  - Never `rm -rf` them.
  - Check for ignored files before `git worktree remove`, which deletes them.
  - Prefer `git rm --cached` when untracking.
- **Tooling quirk:** a shell hook (RTK) may rewrite `git diff` output. When you need an exact patch, redirect it to a file (`git diff --no-color … > file.patch`).

## Agent skills

### Issue tracker

Specs and tickets use local Markdown. For tracker operations, read [issue-tracker.md](docs/agents/issue-tracker.md).

### Triage labels

When assigning ticket statuses, read [triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Single context. Before domain work, read [domain.md](docs/agents/domain.md).
