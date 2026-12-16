import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { Copy, KeyRound } from "lucide-react";
import { links, routePath } from "../../app/routes.ts";
import type { RegisterDepartureGuard } from "../../app/use-workspace-navigation.ts";
import { request, type Identity } from "../../shared/api/authoring.ts";
import { Button, ChoiceSelect, Input } from "../../shared/ui/primitives.tsx";
import { displayDate, visibleText } from "../../shared/text.ts";
import { Failure } from "../../shared/ui/feedback.tsx";
import { TokenRowsSkeleton } from "../../shared/ui/skeletons.tsx";
import { EmptyState } from "../../shared/ui/kokonut/empty-state.tsx";
import { HoldButton } from "../../shared/ui/kokonut/hold-button.tsx";
import { useToast } from "../../shared/ui/kokonut/promise-toast.tsx";
import { useResource } from "../../shared/hooks/use-resource.ts";
import { tokenPath, type McpToken } from "./tokens.ts";

type DeparturePrompt = { kind: "hide" } | { kind: "leave"; leave: () => void; stay: () => void };
const activeTokenWarning = "The token will stay active, but its value can't be shown again.";
const hideToken = { title: "Hide this one-time token?", cancel: "Keep token", confirm: "Discard token", description: activeTokenWarning };
const leaveToken = { title: "Leave this one-time token?", cancel: "Keep token", confirm: "Discard token and leave", description: activeTokenWarning };
const leaveIssuing = {
  title: "Leave while issuing an MCP token?",
  cancel: "Stay here",
  confirm: "Leave anyway",
  description: "The token may still be issued and stay active, but you won't see its value. Check Active MCP tokens and revoke any token you didn't copy.",
};

export const AdminMcpTokens = ({ registerDepartureGuard }: { registerDepartureGuard: RegisterDepartureGuard }) => {
  const { state, reload, stale } = useResource<{ tokens: McpToken[] }>(tokenPath);
  const members = useResource<{ members: (Identity & { disabled: boolean })[] }>("/members");
  const [name, setName] = useState("");
  const [recipient, setRecipient] = useState("");
  const [revealed, setRevealed] = useState<{ secret: string; token: McpToken }>();
  const [prompt, setPrompt] = useState<DeparturePrompt>();
  const [operation, setOperation] = useState<"issue" | "revoke">();
  const issuing = operation === "issue";
  const busy = operation !== undefined;
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState("");
  const [copying, setCopying] = useState(false);
  const copyAttempt = useRef<object>(null);
  const issueAttempt = useRef<AbortController>(null);
  const revealHeadingId = useId();
  const tokenInputId = useId();
  const recipientId = useId();
  const revokeWarningId = useId();
  const toast = useToast();
  const revealHeading = useRef<HTMLHeadingElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const statusElement = useRef<HTMLParagraphElement>(null);
  const stayButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<() => HTMLElement | null>(null);
  // After an issue or a revoke, the list stays in place, busy, until the reloaded one lands.
  const listed = "data" in state ? state.data : stale;
  const refreshing = !("data" in state) && listed !== undefined;
  const tokens = listed?.tokens ?? [];
  const people = "data" in members.state ? members.state.data.members.filter(({ disabled }) => !disabled) : [];
  const atLimit = tokens.filter(({ recipientEmail }) => recipientEmail === recipient).length >= 3;

  const protectHandoff = issuing || !!revealed || prompt?.kind === "leave";
  useLayoutEffect(() => {
    if (!protectHandoff) return;
    return registerDepartureGuard({
      blocks: (destination) => destination.kind === "sign-out" || routePath(destination.hash) !== links.connectMcp,
      confirm: (decision) => {
        returnFocus.current = () => revealHeading.current ?? (issueAttempt.current ? statusElement.current : nameInput.current);
        setPrompt({ kind: "leave", ...decision });
      },
    });
  }, [protectHandoff, registerDepartureGuard]);

  useLayoutEffect(() => () => {
    issueAttempt.current?.abort();
    copyAttempt.current = null;
  }, []);

  const focusHandoff = useEffectEvent(() => {
    if (prompt) return;
    if (revealed) revealHeading.current?.focus();
    else if (issuing) statusElement.current?.focus();
    else if (document.activeElement === statusElement.current) nameInput.current?.focus();
  });
  useLayoutEffect(() => { focusHandoff(); }, [issuing, revealed]);

  const clearReveal = () => {
    copyAttempt.current = null;
    setCopying(false);
    setRevealed(undefined);
    setNotice("");
  };

  const stay = () => {
    if (prompt?.kind === "leave") prompt.stay();
    setPrompt(undefined);
  };
  const discard = () => {
    if (!prompt) return;
    setPrompt(undefined);
    clearReveal();
    if (prompt.kind === "hide") {
      returnFocus.current = () => nameInput.current;
      return;
    }
    returnFocus.current = null;
    if (issueAttempt.current) {
      // Aborting only stops the client from receiving the value, not issuance on the server.
      issueAttempt.current.abort();
      issueAttempt.current = null;
      setOperation(undefined);
    }
    prompt.leave();
  };
  const dialog = prompt?.kind === "hide" ? hideToken : revealed ? leaveToken : leaveIssuing;

  const done = () => {
    if (copyAttempt.current) return;
    clearReveal();
    nameInput.current?.focus();
  };

  const copy = async (value: string) => {
    if (copyAttempt.current) return;
    const attempt = {};
    copyAttempt.current = attempt;
    setCopying(true);
    let result: string;
    try {
      await navigator.clipboard.writeText(value);
      result = "Token copied.";
    } catch {
      result = "Clipboard unavailable. Select the text to copy it manually.";
    }
    if (copyAttempt.current !== attempt) return;
    copyAttempt.current = null;
    setCopying(false);
    setNotice(result);
  };

  const generate = async () => {
    if (issueAttempt.current || busy || revealed || atLimit || !name.trim() || !people.some(({ email }) => email === recipient)) return;
    const attempt = new AbortController();
    issueAttempt.current = attempt;
    setOperation("issue");
    setError(undefined);
    setNotice("Issuing MCP token…");
    try {
      const result = await request<{ secret: string; token: McpToken }>(tokenPath, {
        method: "POST", body: { name: name.trim(), recipientEmail: recipient }, signal: attempt.signal,
      });
      if (attempt.signal.aborted) return;
      setRevealed(result);
      setNotice("MCP token ready to copy.");
      setName("");
      reload();
    } catch (error) {
      if (attempt.signal.aborted) return;
      setNotice("");
      setError(error);
    } finally {
      if (issueAttempt.current === attempt && !attempt.signal.aborted) {
        issueAttempt.current = null;
        setOperation(undefined);
      }
    }
  };

  const revoke = async (token: McpToken) => {
    if (busy) return;
    setOperation("revoke");
    setError(undefined);
    setNotice("");
    const tokenName = visibleText(token.name);
    try {
      await toast.promise(request<void>(`${tokenPath}/${encodeURIComponent(token.id)}`, { method: "DELETE" }), {
        loading: `Revoking ${tokenName}`, success: ["Token revoked", `MCP clients using ${tokenName} lost access.`],
        // The section reports a failure in place.
        error: false,
      });
      if (revealed?.token.id === token.id) clearReveal();
      reload();
    } catch (error) {
      setError(error);
    } finally {
      setOperation(undefined);
    }
  };

  return <section className="panel flow" aria-labelledby="token-heading">
      <h2 id="token-heading" className="section-heading">Issue an MCP token</h2>
      <p className="muted">Each member can have up to 3 read-only tokens. Tokens expire after 90 days.</p>
      {"error" in members.state && <Failure error={members.state.error} retry={members.reload} />}
      <form className="token-form" onSubmit={(event) => { event.preventDefault(); void generate(); }}>
        <label className="field">
          <span>Recipient</span>
          <ChoiceSelect id={recipientId} label="Recipient" value={recipient} onValueChange={setRecipient} disabled={busy || people.length === 0} required
            options={[
              { value: "", label: "loading" in members.state ? "Loading members…" : "Select an active member" },
              ...people.map(({ email }) => ({ value: email, label: visibleText(email) })),
            ]} />
        </label>
        <label className="field">
          <span>Token name</span>
          <Input ref={nameInput} value={name} onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Laptop" maxLength={64} required />
        </label>
        <Button type="submit" disabled={busy || !!revealed || atLimit || !recipient || !name.trim() || listed === undefined}>
          <KeyRound aria-hidden="true" />Generate token
        </Button>
      </form>
      {atLimit && <p className="muted">This member has 3 active tokens. Revoke one before issuing another.</p>}
      {revealed && <section className="notice flow" aria-labelledby={revealHeadingId}>
        <h3 id={revealHeadingId} ref={revealHeading} tabIndex={-1}>One-time MCP token</h3>
        <p><strong>Copy once and share privately with {visibleText(revealed.token.recipientEmail)}.</strong> The token cannot be shown again.</p>
        <label className="field" htmlFor={tokenInputId}>
          <span>New MCP token</span>
          <Input id={tokenInputId} value={revealed.secret} onFocus={(event) => event.currentTarget.select()}
            readOnly spellCheck={false} autoComplete="off" />
        </label>
        <div className="actions">
          <Button type="button" disabled={copying} focusableWhenDisabled onClick={() => void copy(revealed.secret)}>
            <Copy aria-hidden="true" />Copy token
          </Button>
          <Button type="button" variant="outline" disabled={copying} focusableWhenDisabled onClick={done}>Done</Button>
          <Button type="button" variant="ghost" onClick={(event) => {
            const button = event.currentTarget;
            returnFocus.current = () => button;
            setPrompt({ kind: "hide" });
          }}>Hide token</Button>
        </div>
      </section>}
      <p ref={statusElement} role="status" className="muted token-status" tabIndex={-1}>
        {copying ? "Copying MCP token… Wait before choosing Done, or select the token to copy it manually." : notice}
      </p>
      <AlertDialog.Root open={!!prompt} onOpenChange={(open) => { if (!open) stay(); }}
        onOpenChangeComplete={(open) => {
          if (!open) {
            const target = returnFocus.current?.();
            if (target === revealHeading.current || target === statusElement.current) target?.scrollIntoView({ block: "center" });
          }
        }}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="review-backdrop" />
          <AlertDialog.Popup className="panel flow review-dialog" initialFocus={stayButton}
            finalFocus={() => returnFocus.current?.() ?? false}>
            <AlertDialog.Title>{dialog.title}</AlertDialog.Title>
            <AlertDialog.Description className="muted">{dialog.description}</AlertDialog.Description>
            <div className="actions review-dialog-actions">
              <AlertDialog.Close render={<Button ref={stayButton} type="button" variant="outline" />}>{dialog.cancel}</AlertDialog.Close>
              <Button type="button" variant="danger" onClick={discard}>{dialog.confirm}</Button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
      {"error" in state ? <Failure error={state.error} retry={reload} /> :
        listed === undefined ? <TokenRowsSkeleton admin /> : tokens.length === 0
          ? <EmptyState framed={false} title="No active tokens."
            description="Issue one above for a member whose MCP client needs read access." /> : <>
            <p id={revokeWarningId} className="muted">Revoking a token cuts off the MCP clients using it at once. It can’t be undone.</p>
            <ul className="records" aria-label="Active MCP tokens" aria-busy={refreshing || undefined}>
              {tokens.map((token) => <li className="record" key={token.id}>
                <div className="record-primary">
                  <strong>{visibleText(token.name)}</strong>
                  <small className="muted">{visibleText(token.recipientEmail)} · Expires {displayDate(token.expiresAt)}</small>
                  <small><code>{token.prefix}</code></small>
                </div>
                <HoldButton aria-label={`Hold to revoke ${visibleText(token.name)}`} completeLabel="Confirmed" disabled={busy}
                  aria-describedby={revealed?.token.id === token.id ? `${revokeWarningId} ${revokeWarningId}-reveal` : revokeWarningId}
                  onHoldComplete={() => void revoke(token)}>Hold to revoke</HoldButton>
                {revealed?.token.id === token.id && <span id={`${revokeWarningId}-reveal`} hidden>
                  Revoking this token also discards its one-time reveal.
                </span>}
              </li>)}
            </ul>
          </>}
      {error !== undefined && <Failure error={error} />}
    </section>;
};
