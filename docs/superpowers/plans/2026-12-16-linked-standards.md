# Linked standards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Skills and Commands link the Rules to follow first and their output Templates; Agent Profiles link Skills and Templates; every delivery channel hands the agent the linked approved items.

**Architecture:** New optional fields in `@std/core` schema with lint and canonical handling, a snapshot format 7 gated on use, one core renderer used by native export, runtime pull, workflow staging and the MCP server, then console editors and item-page blocks.

**Tech Stack:** TypeScript 7, zod 4, NestJS + MCP SDK, React 19, Playwright browser cases, node:test.

**Spec:** `docs/superpowers/specs/2026-12-16-linked-standards-design.md`

## Global Constraints

- Read AGENTS.md. `.ts`/`.tsx` import extensions; `import type`; zod for input.
- Rule selection and Briefs unchanged; existing sha256/digest pins unchanged (fields absent/empty are omitted from canonical JSON).
- Format 7 (min_runtime 0.0.6) only when an item uses `rules`/`templates` on Skill/Command or `skills`/`templates` on Agent Profile.
- Limits: Skill/Command rules ≤ 20, templates ≤ 5; Agent Profile skills ≤ 10, templates ≤ 5; no duplicates.
- Only approved versions are delivered; missing ones listed in "Not yet approved, so not included: <keys>."
- Renderer section headings exactly "## Rules to follow first" and "## Output format" with the lead lines from the spec.
- `plugin/dist/std.mjs` must match `pnpm build` in commits that change core/runtime.
- Console: design tokens only, sentence case, accessible names; browser cases updated for copy changes.
- Commit messages imperative sentence case, ending "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". Don't dispatch subagents. Run the web suite under `caffeinate -ims` (loaded machine).

## Review Focus

1. A Skill linking a Rule that was approved then got a newer open draft: the approved version is delivered, not the draft.
2. A workspace using no links: compile output byte-identical to before (format and pins).
3. An Agent Profile linking a Skill that links a Template the workflow step also names: the template body appears once in the bundle.
4. Deleting/renaming a linked Rule id in a later Change: lint flags the dangling link on the Skill at its next save, and delivery lists it as not included rather than failing.
5. MCP get_standard for a rule key returns exactly the same shape as before.

---

### Task 1: Link fields in core (schema, files, lint, canonical, format)

**Files:** `packages/core/src/{schema,layout,lint,canonical,compile,export-standards}.ts`, core tests.
**Produces:** AuthoredItem skill/command `rules?: string[]; templates?: string[]`; agent `skills?: string[]; templates?: string[]`; `snapshotCompatibility.links = { format: 7, min_runtime: "0.0.6" }`; `usesLinks(item)`.
- [ ] Tests: files round-trip with the new front-matter/YAML lists; lint codes from spec (unknown ids with catalog, limits, duplicates, `skill_reserved_id` for `team-standards`); canonical omits empty lists and existing pins unchanged; compile picks format 7 only when links used; format 6 parse refuses links.
- [ ] Implement; `pnpm typecheck && pnpm test && pnpm build`; commit (with plugin/dist if changed).

### Task 2: One renderer, used by native export, std pull and workflow staging

**Files:** new `packages/core/src/linked.ts` (export from index), `packages/core/src/export-native.ts`, `packages/runtime/src/{cli/pull.ts,workflow-stage.ts,workflow-records.ts}`, `plugin/.claude-plugin/plugin.json` (0.0.6), `plugin/dist/std.mjs`, tests.
**Produces:** `resolveLinks(item, items): { rules, templates, skills, missing }` (approved snapshot items only) and `renderDelivered(item, items, options?: { omitTemplates?: Set<string> }): string`.
- [ ] Tests: renderer output exact text for a Skill with 2 Rules + 1 Template + 1 missing; Command; Agent Profile one hop; native export writes `.claude/skills/<id>/SKILL.md` for each Skill, commands with links, agent `skills:` list and Output format; `std pull --id skill:x` prints rendered text; bundle SKILL.md includes links and a Template also named by the step is not repeated (refers by id); bundle accepts format 7.
- [ ] Implement; typecheck, test, `pnpm build`; commit including dist.

### Task 3: MCP get_standard returns linked and delivered

**Files:** `packages/server/src/catalog/approved-standards.service.ts`, `packages/server/src/mcp/standards-tools.ts` (+ output schema), `packages/server/test/mcp.test.mjs`.
- [ ] Tests: get_standard skill/command/agent returns `linked` (approved only, `missing`) and `delivered` equal to core `renderDelivered`; a rule key returns the unchanged shape; draft-only link listed in missing.
- [ ] Implement using Task 2's functions; build:app, typecheck, test, Postgres suite on a temporary container you stop afterwards; commit.

### Task 4: Console editors, item blocks and seed

**Files:** `packages/web/src/features/catalog/editor/{SkillFields,CommandFields,AgentFields,NamedBodyFields}.tsx`, item page components (`features/catalog/Item.tsx` and the rail/blocks it uses), shared choice component from `features/workflows/ItemChoice.tsx` (move to shared if needed), `fixtures/authoring-preview.json` (+ seed scripts if they map fields), browser cases.
- [ ] Browser cases: Skill editor "Rules to follow first" and "Output format" choose and save; Agent Profile "Skills" and "Output format"; item page "What agents get with it" lists links with approval state and the not-approved note; Rule page "Used by" lists the linking Skill (draft labelled); lint message for an unknown id shows on save.
- [ ] Implement per spec Console; seed links per spec with ids that exist.
- [ ] Web suite, typecheck, `pnpm test` (seed tests); commit.

### Task 5: Docs

**Files:** `AGENTS.md`, `docs/glossary.md`, `docs/portable-agent-workflow.md`, `docs/architecture.md`, `DESIGN.md` (new blocks).
- [ ] Update per spec Docs; typecheck; commit.
