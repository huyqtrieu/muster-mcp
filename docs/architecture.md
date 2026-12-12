# Architecture

Muster has two separate workflows: a web workspace for authoring and reviewing team standards, and a local CLI for using a standards directory offline.

## Authoring and MCP

[The React console](../packages/web/) calls the authoring API. [The NestJS backend](../packages/server/) stores item versions, changes, and approval state in PostgreSQL. [The Worker backend](../packages/worker/) provides a local D1 alternative for the authoring workflow; it does not serve the MCP endpoint.

An item has a stable `kind:id` key and separate pointers to its draft and approved versions. A Change submits specific versions for review. Approval updates the approved pointers; editing a draft does not. The NestJS MCP endpoint reads approved versions only and uses admin-issued bearer tokens. Catalog classification is versioned alongside content but is not part of offline rule selection.

## Offline runtime

[The `std` CLI](../packages/runtime/) loads authored YAML and kit files, validates the corpus and fixtures, and activates a local snapshot with `std build`. The runtime matches projects and detects stacks from the target repository. `std why` explains rule selection; `std brief` uses the selected rules, role, and task to compose advisory guidance. `std export` can render a standards directory or native Claude Code files. This workflow does not download the MCP catalog.

### Standards directory

```text
standards/
  rules/<id>.yaml
  stacks/<id>.yaml
  agents/<id>.yaml
  projects/<id>.yaml
  kits/<id>/kit.yaml
  kits/<id>/files/
  settings.yaml
  fixtures.yaml
```

The path supplies the item ID, so `rules/api/cursor-pagination.yaml` identifies `rule:api/cursor-pagination`. `settings.yaml` is required; `fixtures.yaml` is optional. See the [sample corpus](../fixtures/corpus-acme/) and the [layout loader](../packages/core/src/layout.ts).

### Canonical content

[Core](../packages/core/) is shared by the authoring backends and the offline runtime. It validates authored content and produces a reproducible digest from canonical JSON. The digest covers an item's kind, ID, and content fields. It excludes owner and review-date metadata as well as catalog classification. For exact included fields and normalization rules, see the [encoder](../packages/core/src/canonical.ts) and its [golden test](../packages/core/test/canonical.test.mjs).
