import {
  BookOpen, Bot, FlaskConical, FolderKanban, GraduationCap, LayoutTemplate, Layers3, PackageOpen, Settings2, Workflow, type LucideIcon,
} from "lucide-react";
import type { Kind } from "../api/authoring.ts";

export const kindIcons = {
  agent: Bot,
  fixture: FlaskConical,
  kit: PackageOpen,
  project: FolderKanban,
  rule: BookOpen,
  settings: Settings2,
  stack: Layers3,
  workflow: Workflow,
  skill: GraduationCap,
  template: LayoutTemplate,
} satisfies Record<Kind, LucideIcon>;
