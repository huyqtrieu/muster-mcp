# Architecture

Muster has two separate workflows: a web workspace for authoring and reviewing team standards, and a local CLI for using a standards directory offline.

## Authoring and MCP

[The React console](../packages/web/) calls the authoring API. [The NestJS backend](../packages/server/) stores item versions, changes, and approval state in PostgreSQL. [The Worker backend](../packages/worker/) provides a local D1 alternative for the authoring workflow; it does not serve the MCP endpoint.

An item has a stable `kind:id` key and separate pointers to its draft and approved versions. A Change submits specific versions for review. Approval updates the approved pointers; editing a draft does not. The NestJS MCP endpoint reads approved versions only and uses admin-issued bearer tokens. Item kinds also include Skills, Templates and Commands (approved text an agent runs by name; they ride the same draft, Change and approval path, and the MCP endpoint lists and reads approved Commands like the other kinds). A workspace with a Command compiles to snapshot format 6; one without keeps its earlier format, digest and pins. A Skill or Command can link Rules and Templates, and an Agent Profile can link Skills and Templates. One core renderer (`renderDelivered`) delivers them with the item: the MCP `get_standard` tool adds `linked` (approved Rules, Templates and, for an Agent Profile, Skills one hop deep, plus `missing` keys) and `delivered` (the rendered text) for these kinds and leaves others unchanged, and `std pull --id`, native export and staged workflow Skills use the same text. Draft saves on both backends refuse a link to an ID the workspace lacks, while an approved link to an ID missing from the compiled catalog is a compile warning and is listed as not included. A workspace that uses links compiles to snapshot format 7; one without keeps its earlier format, digest and pins. Catalog classification is versioned alongside content but is not part of offline rule selection.

`GET /api/standards/approved?after=` returns approved versions only, in the page shape of the MCP `export_standards` tool, to any signed-in member. The console's Brief preview (`#/preview`) and the Project page's "Used by this Project" section read it. `GET /api/items` rows also carry `draftAuthor` (who wrote the current draft) and `inReview` (an open Change still includes the current draft version), which the dashboard and the batch submit page use. `GET /api/items/:key/used-by` lists, for any signed-in member, the Skills, Commands and Agent Profiles whose approved version or pending draft links the item, each with `in`: `approved`, `draft` or `both`; the item page's "Used by" section reads it with one request.

The authoring catalog searches IDs and latest draft Rule Summaries as literal substrings using NFC and Unicode simple case folding. Both backends scan bounded chunks in key order for text search; Kind and, in Nest, classification narrow those chunks before matching. The next cursor is the last returned key, and the list does not include version bodies.

## Offline runtime

[The `std` CLI](../packages/runtime/) loads authored YAML and kit files, validates the corpus and fixtures, and activates a local snapshot with `std build`. The runtime matches projects and detects stacks from the target repository. `std why` explains rule selection; `std brief` uses the selected rules, role, and task to compose advisory guidance. `std export` can render a standards directory or native Claude Code files. `std build` and `std brief` do not download the MCP catalog. `std workflow pull` is the exception: it reads the approved standards and one approved workflow from a Nest server's MCP endpoint, authenticated by the MCP Token in `MUSTER_MCP_TOKEN`. It compiles them into a snapshot kept inside the bundle, pinned to the catalog it read, and never uses or changes the local snapshot.

### Standards directory

```text
standards/
  rules/<id>.yaml
  stacks/<id>.yaml
  agents/<id>.yaml
  workflows/<id>.yaml
  projects/<id>.yaml
  kits/<id>/kit.yaml
  kits/<id>/files/
  settings.yaml
  fixtures.yaml
```

The path supplies the item ID, so `rules/api/cursor-pagination.yaml` identifies `rule:api/cursor-pagination`. `settings.yaml` is required; `fixtures.yaml` is optional. See the [sample corpus](../fixtures/corpus-acme/) and the [layout loader](../packages/core/src/layout.ts).

### Canonical content

[Core](../packages/core/) is shared by the authoring backends and the offline runtime. It validates authored content and produces a reproducible digest from canonical JSON. The digest covers an item's kind, ID, and content fields. It excludes owner and review-date metadata as well as catalog classification, and a workflow's canvas layout. For exact included fields and normalization rules, see the [encoder](../packages/core/src/canonical.ts) and its [golden test](../packages/core/test/canonical.test.mjs).
