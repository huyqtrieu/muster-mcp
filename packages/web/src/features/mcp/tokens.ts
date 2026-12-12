export type McpToken = {
  id: string;
  name: string;
  recipientEmail: string;
  prefix: string;
  createdAt: string;
  expiresAt: string;
};

export const tokenPath = "/mcp/tokens";
