import { DataSource, type DataSourceOptions } from "typeorm";
import { Sessions } from "../auth/session.entity.ts";
import { Versions } from "../catalog/item-version.entity.ts";
import { Items } from "../catalog/item.entity.ts";
import { ChangeItems } from "../changes/change-item.entity.ts";
import { Changes } from "../changes/change.entity.ts";
import { ClassificationLabels } from "../classification/classification-label.entity.ts";
import { appOptions } from "../config.ts";
import { McpCredentials } from "../mcp/mcp-token.entity.ts";
import { Members } from "../members/member.entity.ts";
import { InitialAuthoring1797033600000 } from "../migrations/initial-authoring.ts";
import { McpTokens1797058050000 } from "../migrations/mcp-tokens.ts";
import { McpAdminCutover1797086040000 } from "../migrations/mcp-admin-cutover.ts";
import { ClassificationLabels1797087000000 } from "../migrations/classification-labels.ts";
import { LiveReviewIndex1797087060000 } from "../migrations/live-review-index.ts";
import { WorkflowKind1797200000000 } from "../migrations/workflow-kind.ts";
import { SkillTemplateKinds1797300000000 } from "../migrations/skill-template-kinds.ts";
import { CommandKind1797400000000 } from "../migrations/command-kind.ts";
import { Audits } from "./audit.entity.ts";

export const databaseOptions = (databaseUrl: string, schema = "public"): DataSourceOptions => {
  const config = appOptions({ databaseUrl, schema, demo: false });
  return {
    type: "postgres",
    url: config.databaseUrl,
    schema: config.schema,
    entities: [Members, Sessions, McpCredentials, Items, Versions, Changes, ChangeItems, Audits, ClassificationLabels],
    migrations: [
      InitialAuthoring1797033600000, McpTokens1797058050000, McpAdminCutover1797086040000,
      ClassificationLabels1797087000000, LiveReviewIndex1797087060000, WorkflowKind1797200000000,
      SkillTemplateKinds1797300000000,
      CommandKind1797400000000,
    ],
    migrationsTableName: "authoring_migrations",
    synchronize: false,
    installExtensions: false,
    logging: false,
    invalidWhereValuesBehavior: { null: "throw", undefined: "throw" },
  };
};

export const createDataSource = (databaseUrl: string, schema?: string) => new DataSource(databaseOptions(databaseUrl, schema));
