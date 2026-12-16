import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import type { LoggerService } from "@nestjs/common";
import { authoredItemSchema, classificationFields } from "@std/core";
import { itemKey, itemKeyShape, itemKinds } from "@std/core/authoring";
import { z } from "zod";
import type { ApprovedStandardsService } from "../catalog/approved-standards.service.ts";

const annotations = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };

const classification = z.strictObject({
  stacks: z.array(z.string()).optional(),
  roles: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
});
const listOutput = z.object({
  items: z.array(z.object({
    key: itemKeyShape,
    kind: itemKinds,
    id: z.string(),
    version: z.int().positive(),
    classification: classification.optional(),
  })),
  next: itemKeyShape.nullable(),
});
const getOutput = z.object({
  key: itemKeyShape,
  version: z.int().positive(),
  digest: z.string().regex(/^[0-9a-f]{12}$/u),
  item: authoredItemSchema,
});

const positive = z.int().positive();
const linkedRule = z.object({ key: itemKeyShape, version: positive, level: z.enum(["must", "should"]), body: z.string() });
const linkedTemplate = z.object({ key: itemKeyShape, version: positive, name: z.string(), body: z.string() });
const linkedSkill = z.object({
  key: itemKeyShape, version: positive, name: z.string(), description: z.string(), body: z.string(),
  rules: z.array(linkedRule), templates: z.array(linkedTemplate),
});
// A Skill, Command or Agent Profile also carries what it links and the text delivered with it; other kinds don't.
const standardOutput = getOutput.extend({
  linked: z.object({
    rules: z.array(linkedRule),
    templates: z.array(linkedTemplate),
    skills: z.array(linkedSkill).optional(),
    missing: z.array(itemKeyShape),
  }).optional(),
  delivered: z.string().optional(),
});

// Stored discovery labels are already normalized. Describe their wire shape in
// place of the authoring transform while deriving every other field as-is.
const wireItem = z.union(authoredItemSchema.options.map((variant) =>
  "classification" in variant.shape ? variant.extend({ classification: classification.optional() }) : variant));
const wireOutput = getOutput.extend({ item: wireItem });
const getStandardSchema = {
  "~standard": {
    ...standardOutput["~standard"],
    jsonSchema: {
      input: standardOutput["~standard"].jsonSchema.input,
      output: standardOutput.extend({ item: wireItem })["~standard"].jsonSchema.output,
    },
  },
};

const digest = z.string().regex(/^[0-9a-f]{12}$/u);
const listWorkflowsOutput = z.object({
  items: z.array(z.object({
    key: itemKeyShape, name: z.string(), version: z.int().positive(), digest, steps: z.int().nonnegative(),
  })),
  next: itemKeyShape.nullable(),
});
const exportOutput = z.object({
  items: z.array(getOutput),
  next: itemKeyShape.nullable(),
  catalog: z.string().regex(/^[0-9a-f]{64}$/u),
});
const exportStandardsSchema = {
  "~standard": {
    ...exportOutput["~standard"],
    jsonSchema: {
      input: exportOutput["~standard"].jsonSchema.input,
      output: exportOutput.extend({ items: z.array(wireOutput) })["~standard"].jsonSchema.output,
    },
  },
};

async function readTool<Schema extends typeof listOutput | typeof standardOutput | typeof listWorkflowsOutput | typeof exportOutput>(
  logger: LoggerService, tool: "list_standards" | "get_standard" | "list_workflows" | "export_standards", schema: Schema,
  read: () => Promise<z.input<Schema> | null>,
): Promise<CallToolResult> {
  try {
    const data = await read();
    if (!data) return { content: [{ type: "text", text: "No approved Standard matches that key." }], isError: true };
    const structuredContent = schema.parse(data);
    return { content: [{ type: "text", text: JSON.stringify(structuredContent) }], structuredContent };
  } catch {
    logger.error({ event: "mcp.tool_failed", tool });
    return { content: [{ type: "text", text: "Approved Standards could not be read." }], isError: true };
  }
}

export function createStandardsServer(
  approved: Pick<ApprovedStandardsService, "list" | "getStandard" | "listWorkflows" | "exportApproved">, logger: LoggerService) {
  const server = new McpServer({ name: "muster", version: "1.0.0" });
  server.registerTool("list_standards", {
    title: "List standards",
    description: "Search approved Standards by kind, stacks, roles, or tags. Any value within a group matches, and every supplied group must match. These are discovery labels, not Rule applicability. Use next as after with the same filters.",
    inputSchema: z.object({ kind: itemKinds.optional(), after: itemKey.optional(), ...classificationFields }),
    outputSchema: listOutput,
    annotations,
  }, ({ kind, after, ...filters }) => readTool(logger, "list_standards", listOutput, () => approved.list(kind, after, filters)));
  server.registerTool("get_standard", {
    title: "Get standard",
    description: "Read the current approved version of one Standard by its exact kind:id key. For a Skill, Command or Agent Profile, linked lists the approved Rules and Templates it links (an Agent Profile: its Skills, each with theirs), missing names the links not yet approved, and delivered is its text followed by those Rules and Templates: follow delivered.",
    inputSchema: z.object({ key: itemKey }),
    outputSchema: getStandardSchema,
    annotations,
  }, ({ key }) => readTool(logger, "get_standard", standardOutput, () => approved.getStandard(key)));
  server.registerTool("list_workflows", {
    title: "List workflows",
    description: "List approved workflows. Use next as after for the next page.",
    inputSchema: z.object({ after: itemKey.optional() }),
    outputSchema: listWorkflowsOutput,
    annotations,
  }, ({ after }) => readTool(logger, "list_workflows", listWorkflowsOutput, () => approved.listWorkflows(after)));
  server.registerTool("export_standards", {
    title: "Export standards",
    description: "Read every approved Standard with its full content, a page at a time, to build an offline snapshot. catalog identifies the approved state; if it changes between pages, start again.",
    inputSchema: z.object({ after: itemKey.optional() }),
    outputSchema: exportStandardsSchema,
    annotations,
  }, ({ after }) => readTool(logger, "export_standards", exportOutput, () => approved.exportApproved(after)));
  return server;
}
