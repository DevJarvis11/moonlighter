import { z } from "zod";
import { parse } from "yaml";

// Target config (all required)
const TargetSchema = z.object({
  repoPath: z.string(),
  owner: z.string(),
  repo: z.string(),
  baseBranch: z.string(),
  sonarProjectKey: z.string(),
  sonarOrganization: z.string(),
  worktreeRoot: z.string(),
  testCommand: z.array(z.string()),
  setupCommand: z.array(z.string()).min(1).optional(),
});

// Rules (all required)
const RulesSchema = z.object({
  allow: z.array(z.string()),
  approvalOnly: z.array(z.string()).default([]),
  playbooks: z.record(z.string(), z.string()),
});

// Limits (all required)
const LimitsSchema = z.object({
  maxFilesPerPr: z.number().int().positive(),
  maxLinesPerPr: z.number().int().positive(),
  maxAttempts: z.number().int().positive(),
  maxEffortMinutes: z.number().int().positive(),
  forbiddenPaths: z.array(z.string()),
});

// Model config (all required)
const ModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  baseUrl: z.url(),
  inputPerMillionUsd: z.number().positive(),
  outputPerMillionUsd: z.number().positive(),
});

// Tirion config (all required)
const TirionSchema = z.object({
  bin: z.string(),
  timeoutSec: z.number().int().positive(),
});

// Polling config (all required)
const PollingSchema = z.object({
  intervalMs: z.number().int().positive(),
  gateTimeoutMs: z.number().int().positive(),
});

// Top-level config schema
const ConfigSchema = z.object({
  target: TargetSchema,
  rules: RulesSchema,
  limits: LimitsSchema,
  model: ModelSchema,
  tirion: TirionSchema,
  polling: PollingSchema,
});

export type Config = z.infer<typeof ConfigSchema> & {
  secrets: {
    bedrockKey: string;
    sonarToken: string;
    ghToken: string;
    databaseUrl: string;
  };
};

export function loadConfig(env: NodeJS.ProcessEnv, yamlText: string): Config {
  // Validate environment variables directly, naming env var in errors
  const envVars = z
    .object({
      AWS_BEARER_TOKEN_BEDROCK: z.string().min(1),
      SONAR_TOKEN: z.string().min(1),
      GH_TOKEN: z.string().min(1),
      DATABASE_URL: z.string().min(1),
    })
    .parse(env);

  const secrets: {
    bedrockKey: string;
    sonarToken: string;
    ghToken: string;
    databaseUrl: string;
  } = {
    bedrockKey: envVars.AWS_BEARER_TOKEN_BEDROCK,
    sonarToken: envVars.SONAR_TOKEN,
    ghToken: envVars.GH_TOKEN,
    databaseUrl: envVars.DATABASE_URL,
  };

  // Parse YAML text
  const yamlConfig: unknown = parse(yamlText);

  // Validate with Zod
  const config = ConfigSchema.parse(yamlConfig);

  return {
    ...config,
    secrets,
  };
}
