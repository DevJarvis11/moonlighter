import { chatCompletionsModel } from "@future-agi/omega-core";
import type { Config } from "@moonlighter/shared";

/**
 * Creates a model provider from the configuration.
 * 
 * Uses chatCompletionsModel configured with the bedrock-compatible endpoint
 * from Global Constraints in the plan.
 */
export function createModelProvider(cfg: Config) {
  return chatCompletionsModel({
    id: cfg.model.id,
    model: cfg.model.name,
    baseUrl: cfg.model.baseUrl,
    apiKey: cfg.secrets.bedrockKey,
  });
}
