import { Copy, KeyRound, Plug } from "lucide-react";
import { useState } from "react";
import type { RegisterDepartureGuard } from "../../app/use-workspace-navigation.ts";
import type { Identity } from "../../shared/api/authoring.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Failure, Loading } from "../../shared/ui/feedback.tsx";
import { PageHeading } from "../../shared/ui/page-heading.tsx";
import { Badge, Button } from "../../shared/ui/primitives.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { JsonSource, SourceDisclosure } from "../../shared/ui/source.tsx";
import { AdminMcpTokens } from "./AdminMcpTokens.tsx";
import { tokenPath, type McpToken } from "./tokens.ts";

const AssignedTokens = () => {
  const { state, reload } = useResource<{ tokens: McpToken[] }>(tokenPath);
  return <section className="panel flow" aria-labelledby="assigned-heading">
    <h2 id="assigned-heading">Tokens assigned to you</h2>
    {"loading" in state ? <Loading what="assigned tokens" /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      state.data.tokens.length === 0 ? <EmptyState framed={false} icon={KeyRound} title="No active tokens."
        description="Ask a workspace admin to issue one, then set it as MUSTER_MCP_TOKEN in your client." /> :
        <ul className="records">
          {state.data.tokens.map((token) => <li key={token.id} className="record">
            <div className="record-primary"><strong>{visibleText(token.name)}</strong><small><code>{token.prefix}</code></small></div>
            <Badge variant="outline">Expires {displayDate(token.expiresAt)}</Badge>
          </li>)}
        </ul>}
  </section>;
};

const ClientSetup = () => {
  const [notice, setNotice] = useState("");
  const config = { mcpServers: { muster: {
    type: "http",
    url: new URL("/mcp", window.location.origin).href,
    headers: { Authorization: "Bearer ${MUSTER_MCP_TOKEN}" },
  } } };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(config, null, 2));
      setNotice("Configuration copied.");
    } catch {
      setNotice("Clipboard unavailable. Select the configuration to copy it manually.");
    }
  };
  return <section className="panel flow mcp-setup" aria-labelledby="client-heading">
    <div className="row-between">
      <h2 id="client-heading" className="section-heading"><Plug size={16} aria-hidden="true" />Set up your MCP client</h2>
      <Button type="button" variant="outline" onClick={() => void copy()}><Copy aria-hidden="true" />Copy configuration</Button>
    </div>
    <ol className="setup-steps">
      <li>Get a token privately from an admin.</li>
      <li>Set <code>MUSTER_MCP_TOKEN</code> in your client's environment.</li>
      <li>For Claude Code, paste the configuration into <code>.mcp.json</code>.</li>
    </ol>
    {notice && <small role="status" className="muted">{notice}</small>}
    <SourceDisclosure label="View JSON" variant="ghost">
      <JsonSource value={config} label="Claude Code MCP configuration" />
    </SourceDisclosure>
  </section>;
};

export const ConnectMcp = ({ identity, registerDepartureGuard }: { identity: Identity; registerDepartureGuard: RegisterDepartureGuard }) => (
  <>
    <PageHeading title="Connect MCP"
      action={<Badge variant="outline"><Plug size={13} aria-hidden="true" />Local preview</Badge>} />
    {identity.role === "admin" && <AdminMcpTokens registerDepartureGuard={registerDepartureGuard} />}
    <ClientSetup />
    {identity.role !== "admin" && <AssignedTokens />}
  </>
);
