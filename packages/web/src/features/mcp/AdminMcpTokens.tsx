import { useState } from "react";
import { Copy, KeyRound, Trash2 } from "lucide-react";
import { request, type Identity } from "../../shared/api/authoring.ts";
import { Button, ChoiceSelect, Input } from "../../shared/ui/primitives.tsx";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Failure, Loading } from "../../shared/ui/feedback.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { tokenPath, type McpToken } from "./tokens.ts";

export const AdminMcpTokens = () => {
  const { state, reload } = useResource<{ tokens: McpToken[] }>(tokenPath);
  const members = useResource<{ members: (Identity & { disabled: boolean })[] }>("/members");
  const [name, setName] = useState("");
  const [recipient, setRecipient] = useState("");
  const [revealed, setRevealed] = useState<{ secret: string; token: McpToken }>();
  const [confirming, setConfirming] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  const tokens = "data" in state ? state.data.tokens : [];
  const people = "data" in members.state ? members.state.data.members.filter(({ disabled }) => !disabled) : [];
  const atLimit = tokens.filter(({ recipientEmail }) => recipientEmail === recipient).length >= 3;

  const copy = async (value: string, copied: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(copied);
    } catch {
      setNotice("Clipboard unavailable. Select the text to copy it manually.");
    }
  };

  const generate = async () => {
    if (busy || revealed || atLimit || !name.trim() || !people.some(({ email }) => email === recipient)) return;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      setRevealed(await request<{ secret: string; token: McpToken }>(tokenPath, {
        method: "POST", body: { name: name.trim(), recipientEmail: recipient },
      }));
      setName("");
      reload();
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (token: McpToken) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setNotice("");
    try {
      await request<void>(`${tokenPath}/${encodeURIComponent(token.id)}`, { method: "DELETE" });
      setConfirming(undefined);
      setRevealed((current) => current?.token.id === token.id ? undefined : current);
      setNotice("Token revoked.");
      reload();
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  };

  return <section className="panel flow" aria-labelledby="token-heading">
      <h2 id="token-heading" className="section-heading"><KeyRound size={17} aria-hidden="true" />Issue an MCP token</h2>
      <p className="muted">Each member can have up to 3 read-only tokens. Tokens expire after 90 days.</p>
      {"error" in members.state && <Failure error={members.state.error} retry={members.reload} />}
      <form className="token-form" onSubmit={(event) => { event.preventDefault(); void generate(); }}>
        <label className="field">
          <span>Recipient</span>
          <ChoiceSelect label="Recipient" value={recipient} onValueChange={setRecipient} disabled={busy || people.length === 0} required
            options={[
              { value: "", label: "loading" in members.state ? "Loading members..." : "Select an active member" },
              ...people.map(({ email }) => ({ value: email, label: visibleText(email) })),
            ]} />
        </label>
        <label className="field">
          <span>Token name</span>
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Laptop" maxLength={64} required />
        </label>
        <Button type="submit" disabled={busy || !!revealed || atLimit || !recipient || !name.trim() || !("data" in state)}>
          <KeyRound aria-hidden="true" />Generate token
        </Button>
      </form>
      {atLimit && <p className="muted">This member has 3 active tokens. Revoke one before issuing another.</p>}
      {revealed && <div className="notice flow">
        <p><strong>Copy once and share privately with {visibleText(revealed.token.recipientEmail)}.</strong> The token cannot be shown again.</p>
        <Input aria-label="New MCP token" value={revealed.secret} onFocus={(event) => event.currentTarget.select()}
          readOnly spellCheck={false} autoComplete="off" />
        <div className="actions">
          <Button type="button" onClick={() => void copy(revealed.secret, "Token copied.")}><Copy aria-hidden="true" />Copy token</Button>
          <Button type="button" variant="outline" onClick={() => { setRevealed(undefined); setNotice(""); }}>Hide token</Button>
        </div>
      </div>}
      {"loading" in state ? <Loading what="active tokens" /> : "error" in state ?
        <Failure error={state.error} retry={reload} /> : tokens.length === 0 ? <p className="muted">No active tokens.</p> :
          <ul className="records" aria-label="Active MCP tokens">
            {tokens.map((token) => <li className="record" key={token.id}>
              <div className="record-primary">
                <strong>{visibleText(token.name)}</strong>
                <small className="muted">{visibleText(token.recipientEmail)} · Expires {displayDate(token.expiresAt)}</small>
                <small><code>{token.prefix}</code></small>
              </div>
              {confirming === token.id ? <div className="actions">
                <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirming(undefined)}>Cancel</Button>
                <Button type="button" variant="danger" disabled={busy} onClick={() => void revoke(token)}>Confirm revoke</Button>
              </div> : <Button type="button" variant="ghost" disabled={busy}
                aria-label={`Revoke ${visibleText(token.name)}`} onClick={() => setConfirming(token.id)}>
                <Trash2 aria-hidden="true" />Revoke
              </Button>}
            </li>)}
          </ul>}
      {error !== undefined && <Failure error={error} />}
      {notice && <p role="status" className="muted">{notice}</p>}
    </section>;
};
