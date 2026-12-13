# Muster MCP

Muster is a workspace for versioning team coding standards. Authors draft rules, agent profiles, and other standards in a web console. A reviewer approves changes before MCP clients can discover or read them. A separate offline CLI compiles YAML standards and turns them into task briefs or native Claude Code files.

See the [portable agent workflow guide](docs/portable-agent-workflow.md) to prepare a task bundle, resume from a handoff, or check which client capabilities have been verified.

## Run the local preview

You'll need Node.js 22.18 or newer, pnpm 12.28.0, and Docker with the Compose plugin.

```sh
git clone https://github.com/huyqtrieu/muster-mcp.git
cd muster-mcp
pnpm preview:nest
```

Open [http://127.0.0.1:8789](http://127.0.0.1:8789). The first run starts PostgreSQL, applies migrations, and seeds sample standards and changes in the empty database. Sign in as the demo **Member** to draft a standard, then as the **Maintainer** or **Admin** to review it.

**Local demo only.** Demo sign-in is not production authentication. Keep the preview on loopback, use sample data, and don't expose it to a network.

To stop the preview without deleting its data:

```sh
docker compose --project-name muster-mcp-nest-preview --env-file /dev/null -f docker/compose.nest.yaml down
```

## Connect an MCP client

1. In the NestJS preview, sign in as **Admin** and open **Connect MCP**. Issue a token for an active team member and save it when shown.
2. Set `MUSTER_MCP_TOKEN` in your MCP client's environment. Don't put the token itself in a configuration file or commit it to Git.
3. Use the configuration shown in **Connect MCP**. For Claude Code, put it in `.mcp.json` at the root of your client project. The transport is Streamable HTTP at `http://127.0.0.1:8789/mcp`, with `Authorization: Bearer ${MUSTER_MCP_TOKEN}`.

The same endpoint and token configuration work with both 2025-handshake clients and clients pinned to MCP `2026-07-28`. Both tools publish input and output schemas and return equivalent structured data and JSON text. The `get_standard` output schema describes the authored content for each item kind. MCP HTTP replies use `Cache-Control: no-store` on both protocols.

| Tool | Purpose |
| --- | --- |
| `list_standards` | Find approved standards by kind, stack, role, or tag. Use `next` as `after` with the same filters to read the next page. |
| `get_standard` | Read the current approved version using an exact `kind:id` key, such as `rule:demo/api/cursor-pagination` in the preview. |

MCP is read-only. Drafts and pending changes aren't exposed by these tools. Classification filters help with discovery; they don't change which rules apply to an offline brief.

## Develop

```sh
pnpm install --frozen-lockfile
pnpm build:app
pnpm typecheck
pnpm test
pnpm build
```

`pnpm build` regenerates the checked-in offline CLI bundle. Try the bundled CLI with the sample corpus without changing your usual `~/.std` state:

```sh
STD_HOME="$(mktemp -d)" node plugin/dist/std.mjs build fixtures/corpus-acme
node plugin/dist/std.mjs export --help
```

For the alternate Cloudflare Worker/D1 console, run `pnpm dev:app` and open [http://127.0.0.1:8787](http://127.0.0.1:8787). To run that backend in Docker instead, use `pnpm preview:worker` and open [http://127.0.0.1:8788](http://127.0.0.1:8788). Use the NestJS preview for MCP.

PostgreSQL integration tests require a dedicated test database. Set `STD_AUTHORING_TEST_DATABASE_URL` to its connection URL, then run `pnpm build:server && pnpm test:postgres`.

## Repository layout

| Path | Contents |
| --- | --- |
| [`packages/core/`](packages/core/) | Standards schemas, validation, rule selection, and compilation |
| [`packages/server/`](packages/server/) | NestJS/PostgreSQL authoring API and read-only MCP server |
| [`packages/web/`](packages/web/) | React authoring console |
| [`packages/worker/`](packages/worker/) | Alternate Cloudflare Worker/D1 authoring API |
| [`packages/runtime/`](packages/runtime/), [`plugin/`](plugin/) | Offline `std` CLI source and bundle |
| [`docker/`](docker/) | Local preview configurations |
| [`fixtures/`](fixtures/), [`tools/measure/`](tools/measure/) | Sample data and measurement tools |

See the [architecture](docs/architecture.md) for the data flow and file formats, or the [glossary](docs/glossary.md) for project terminology.
