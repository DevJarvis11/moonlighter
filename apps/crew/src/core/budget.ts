import {
  createSpendBudgetLedger,
  createSpendBudgetedModelProvider,
  OmegaSpendBudgetExceededError,
  type OmegaSpendBudgetLedger,
} from "@future-agi/omega-core";
import type { ModelProvider } from "@future-agi/omega-core";
import type { Config } from "@moonlighter/shared";

/**
 * Result of creating a night budget.
 */
export interface NightBudget {
  model: ModelProvider;
  ledger: OmegaSpendBudgetLedger;
  spentUsd: () => number;
  isExhausted: () => boolean;
}

/**
 * Create a budget-aware model provider for the night.
 *
 * Uses Omega's spend ledger to track costs and enforce the budget cap.
 */
export function createNightBudget(opts: {
  nightId: string;
  budgetUsd: number;
  cfg: Config;
  spentUsd: number;
  baseModel: ModelProvider;
}): NightBudget {
  const { nightId, budgetUsd, cfg, spentUsd, baseModel } = opts;

  // Build price table from config
  const priceTable = {
    [cfg.model.id]: {
      inputPerMillionUsd: cfg.model.inputPerMillionUsd,
      outputPerMillionUsd: cfg.model.outputPerMillionUsd,
    },
  };

  // Create ledger with initial spend
  const ledger = createSpendBudgetLedger({
    id: `${nightId}:${String(Date.now())}`,
    policy: {
      maxRunUsd: budgetUsd,
      reserveOutputTokens: 2048,
      priceTable,
    },
    initialSpend: {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      usd: spentUsd,
    },
  });

  // Create budgeted provider
  const model = createSpendBudgetedModelProvider(baseModel, ledger);

  return {
    model,
    ledger,
    spentUsd: () => ledger.snapshot().usd,
    isExhausted: () => ledger.snapshot().usd >= budgetUsd,
  };
}

export { OmegaSpendBudgetExceededError };
