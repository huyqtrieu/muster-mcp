import { Collapsible } from "@base-ui/react/collapsible";
import { Braces, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import type { VersionInfo } from "../api/authoring.ts";
import { displayDate, jsonSource, visibleText } from "../text.ts";
import { Button } from "./primitives.tsx";

export const JsonSource = ({ value, label }: { value: unknown; label: string }) => (
  <pre className="source" tabIndex={0} aria-label={label}>{jsonSource(value)}</pre>
);

export const SourceDisclosure = ({ children, label, variant = "outline" }: {
  children: ReactNode; label: string; variant?: "outline" | "ghost";
}) => (
  <Collapsible.Root className="source-disclosure">
    <Collapsible.Trigger render={<Button type="button" variant={variant} />}>
      <Braces aria-hidden="true" />{label}<ChevronDown className="disclosure-arrow" aria-hidden="true" />
    </Collapsible.Trigger>
    <Collapsible.Panel>{children}</Collapsible.Panel>
  </Collapsible.Root>
);

export const VersionMeta = ({ value }: { value: VersionInfo }) => (
  <dl className="metadata">
    <div><dt>Author</dt><dd>{visibleText(value.author)}</dd></div>
    <div><dt>Saved</dt><dd><time dateTime={value.createdAt}>{displayDate(value.createdAt)}</time></dd></div>
    <div><dt>Digest</dt><dd><code>{visibleText(value.digest)}</code></dd></div>
  </dl>
);
