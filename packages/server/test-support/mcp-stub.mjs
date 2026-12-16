import { createServer } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { catalogDigest } from "@std/core/catalog";
import { withLinks } from "../src/catalog/linked-standard.ts";
import { createStandardsServer } from "../src/mcp/standards-tools.ts";

const pageSize = 50;
const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
const page = (rows, after) => {
  const sorted = rows.toSorted(byKey).filter(({ key }) => after === undefined || key > after);
  const items = sorted.slice(0, pageSize);
  return { items, next: sorted.length > pageSize ? items.at(-1).key : null };
};

/** An in-memory MCP endpoint serving the real tool definitions. `items` may be mutated while it runs. */
export async function startStubMcp({ items, token, onExport }) {
  let exportPage = 0;
  const service = {
    async list(kind, after) {
      const { items: rows, next } = page(items.filter((row) => !kind || row.item.kind === kind), after);
      return { items: rows.map(({ key, item, version }) => ({ key, kind: item.kind, id: item.id, version })), next };
    },
    async getStandard(key) {
      const row = items.find((entry) => entry.key === key);
      return row ? withLinks(row, items) : null;
    },
    async listWorkflows(after) {
      const { items: rows, next } = page(items.filter((row) => row.item.kind === "workflow"), after);
      return {
        items: rows.map(({ key, item, version, digest }) => ({ key, name: item.name, version, digest, steps: item.steps.length })),
        next,
      };
    },
    async exportApproved(after) {
      onExport?.(exportPage++);
      const { items: rows, next } = page(items, after);
      return { items: rows.map(({ key, version, digest, item }) => ({ key, version, digest, item })), next, catalog: await catalogDigest(items) };
    },
  };
  const logger = { log() {}, error() {}, warn() {} };
  const handler = createMcpHandler(() => createStandardsServer(service, logger));
  const node = toNodeHandler(handler);
  const http = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401, { "WWW-Authenticate": "Bearer" }).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString("utf8");
    await node(req, res, text ? JSON.parse(text) : undefined);
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${http.address().port}/mcp`,
    async close() {
      await handler.close();
      http.closeAllConnections();
      await new Promise((resolve) => http.close(resolve));
    },
  };
}
