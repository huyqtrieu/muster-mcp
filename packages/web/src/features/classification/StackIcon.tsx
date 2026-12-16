import type { ClassificationFacet } from "@std/core/classification";
import { Layers3 } from "lucide-react";
import {
  siAngular, siCloudflare, siDocker, siGo, siJavascript, siKubernetes, siNestjs, siNextdotjs, siNodedotjs,
  siPnpm, siPostgresql, siPython, siReact, siRedis, siSvelte, siTailwindcss, siTypeorm, siTypescript, siVite, siVuedotjs,
} from "simple-icons";
import { visibleText } from "../../shared/text.ts";

const brands = new Map([
  ["angular", siAngular], ["cloudflare", siCloudflare], ["docker", siDocker], ["go", siGo], ["golang", siGo],
  ["javascript", siJavascript], ["js", siJavascript], ["kubernetes", siKubernetes], ["k8s", siKubernetes],
  ["nestjs", siNestjs], ["nextjs", siNextdotjs], ["nextdotjs", siNextdotjs], ["nodejs", siNodedotjs], ["node", siNodedotjs],
  ["pnpm", siPnpm], ["postgresql", siPostgresql], ["postgres", siPostgresql], ["python", siPython], ["react", siReact],
  ["reactjs", siReact], ["redis", siRedis], ["svelte", siSvelte], ["tailwind", siTailwindcss], ["tailwindcss", siTailwindcss],
  ["typeorm", siTypeorm], ["typescript", siTypescript], ["ts", siTypescript], ["vite", siVite], ["vue", siVuedotjs], ["vuejs", siVuedotjs],
]);

/** The key a stored label is known by: lower case, without spaces, dots, dashes or underscores ("Next.js" is "nextjs"). */
const stackKey = (value: string) => value.trim().toLowerCase().replace(/[\s._-]+/gu, "");

/** How the best-known stacks are written; other brands use their own title. */
const stackNames = new Map([
  ["typescript", "TypeScript"], ["javascript", "JavaScript"], ["react", "React"], ["nestjs", "NestJS"], ["python", "Python"],
  ["nodejs", "Node.js"], ["node", "Node.js"], ["go", "Go"], ["golang", "Go"], ["java", "Java"], ["kotlin", "Kotlin"],
  ["swift", "Swift"], ["rust", "Rust"], ["nextjs", "Next.js"], ["vue", "Vue"], ["vuejs", "Vue"], ["angular", "Angular"],
  ["postgres", "PostgreSQL"], ["postgresql", "PostgreSQL"],
]);

/**
 * A Tech stack label as people write it ("typescript" reads "TypeScript"): a known stack's own name, otherwise the label
 * with its first letter capitalised. Labels are stored lower case; filters and addresses keep the stored label.
 */
export const stackDisplayName = (value: string) => {
  const key = stackKey(value);
  const known = stackNames.get(key) ?? brands.get(key)?.title;
  if (known) return known;
  const text = value.trim();
  return text.charAt(0).toLocaleUpperCase("en-US") + text.slice(1);
};

/** A label as shown: a Tech stack by its display name, any other label as stored. */
export const classificationLabelName = (facet: ClassificationFacet, value: string) =>
  visibleText(facet === "stacks" ? stackDisplayName(value) : value);

export const StackIcon = ({ value, size = 14 }: { value: string; size?: number }) => {
  const brand = brands.get(stackKey(value));
  if (!brand) return <Layers3 className="stack-icon" size={size} aria-hidden="true" />;
  const fill = brand.hex === "000000" || brand.hex === "0F0F11" ? "currentColor" : `#${brand.hex}`;
  return <svg className="stack-icon" data-tech-logo={brand.slug} width={size} height={size}
    viewBox="0 0 24 24" fill={fill} focusable="false" aria-hidden="true">
    <path d={brand.path} />
  </svg>;
};

/** A label with its stack icon. Classification, where admins manage the stored labels, shows them literally. */
export const ClassificationLabelText = ({ facet, value, literal = false }: { facet: ClassificationFacet; value: string; literal?: boolean }) => (
  <span className="classification-label-text">
    {facet === "stacks" && <StackIcon value={value} />}
    <span>{literal ? visibleText(value) : classificationLabelName(facet, value)}</span>
  </span>
);
