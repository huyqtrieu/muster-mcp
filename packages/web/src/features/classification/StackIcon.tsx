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

export const StackIcon = ({ value, size = 14 }: { value: string; size?: number }) => {
  const key = value.trim().toLowerCase().replace(/[\s._-]+/gu, "");
  const brand = brands.get(key);
  if (!brand) return <Layers3 className="stack-icon" size={size} aria-hidden="true" />;
  const fill = brand.hex === "000000" || brand.hex === "0F0F11" ? "currentColor" : `#${brand.hex}`;
  return <svg className="stack-icon" data-tech-logo={brand.slug} width={size} height={size}
    viewBox="0 0 24 24" fill={fill} focusable="false" aria-hidden="true">
    <path d={brand.path} />
  </svg>;
};

export const ClassificationLabelText = ({ facet, value }: { facet: ClassificationFacet; value: string }) => (
  <span className="classification-label-text">
    {facet === "stacks" && <StackIcon value={value} />}
    <span>{visibleText(value)}</span>
  </span>
);
