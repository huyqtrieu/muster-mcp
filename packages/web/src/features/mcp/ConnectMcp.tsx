import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RegisterDepartureGuard } from "../../app/use-workspace-navigation.ts";
import type { Identity } from "../../shared/api/authoring.ts";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { TokenRowsSkeleton } from "../../shared/ui/skeletons.tsx";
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
    {"loading" in state ? <TokenRowsSkeleton admin={false} /> : "error" in state ? <Failure error={state.error} retry={reload} /> :
      state.data.tokens.length === 0 ? <EmptyState framed={false} title="No active tokens."
        description="Ask a workspace admin to issue one, then set it as MUSTER_MCP_TOKEN in your client." /> :
        <ul className="records">
          {state.data.tokens.map((token) => <li key={token.id} className="record">
            <div className="record-primary"><strong>{visibleText(token.name)}</strong><small><code>{token.prefix}</code></small></div>
            <Badge variant="outline">Expires {displayDate(token.expiresAt)}</Badge>
          </li>)}
        </ul>}
  </section>;
};

/** `issuesTokens`: the reader is the admin who issues tokens, so step 1 is theirs to do. */
const ClientSetup = ({ issuesTokens }: { issuesTokens: boolean }) => {
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const reset = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);
  const config = { mcpServers: { muster: {
    type: "http",
    url: new URL("/mcp", window.location.origin).href,
    headers: { Authorization: "Bearer ${MUSTER_MCP_TOKEN}" },
  } } };
  // The button confirms in place for 2s; the status line says it for assistive tech, and only a failure shows as text.
  const copy = async () => {
    clearTimeout(reset.current);
    try {
      await navigator.clipboard.writeText(JSON.stringify(config, null, 2));
      setNotice("Configuration copied.");
      setFailed(false);
      setCopied(true);
      reset.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setNotice("Clipboard unavailable. Select the configuration to copy it manually.");
      setFailed(true);
      setCopied(false);
    }
  };
  return <section className="panel flow mcp-setup" aria-labelledby="client-heading">
    <div className="row-between">
      <h2 id="client-heading" className="section-heading">Set up your MCP client</h2>
      <div className="copy-action">
        <Button type="button" variant="outline" onClick={() => void copy()}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {/* Both labels share one cell, so the button keeps the width of the longer one. */}
          <span className="swap-label">
            <span data-shown={!copied || undefined}>Copy configuration</span>
            <span data-shown={copied || undefined}>Copied</span>
          </span>
        </Button>
        <small role="status" className={failed ? "muted" : "sr-only"}>{notice}</small>
      </div>
    </div>
    <ol className="setup-steps">
      <li>{issuesTokens ? "Issue a token on this page and hand it over privately." : "Get a token privately from an admin."}</li>
      <li>Set <code>MUSTER_MCP_TOKEN</code> in your client’s environment.</li>
      <li>For Claude Code, paste the configuration into <code>.mcp.json</code>.</li>
    </ol>
    <SourceDisclosure label="View JSON">
      <JsonSource value={config} label="Claude Code MCP configuration" />
    </SourceDisclosure>
  </section>;
};

export const ConnectMcp = ({ identity, registerDepartureGuard }: { identity: Identity; registerDepartureGuard: RegisterDepartureGuard }) => (
  <>
    <PageHeading title="Connect MCP" />
    {/* Stacked on narrow screens; on wide ones the tokens take the main column and the client setup a side column. */}
    <div className="mcp-layout">
      {identity.role === "admin" && <AdminMcpTokens registerDepartureGuard={registerDepartureGuard} />}
      <ClientSetup issuesTokens={identity.role === "admin"} />
      {identity.role !== "admin" && <AssignedTokens />}
    </div>
  </>
);
