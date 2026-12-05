export type AgentPolicyDraft = Readonly<{
  enabled: boolean;
  model: "deepseek-flash";
  providerPriceVersion: string;
  providerInputCnyMicrosPerMillion: string;
  providerCachedInputCnyMicrosPerMillion: string;
  providerOutputCnyMicrosPerMillion: string;
  inputSgPerMillion: string;
  cachedInputSgPerMillion: string;
  outputSgPerMillion: string;
  maxIterations: string;
  maxOutputTokens: string;
  taskBudgetSg: string;
  dailyCallsLimit: string;
  dailyTokensLimit: string;
  dailySgLimit: string;
}>;

export type AgentPolicyTextField = Exclude<
  keyof AgentPolicyDraft,
  "enabled" | "model"
>;

// The existing Agent API accepts these bounds. Presets never replace a loaded value.
export const agentQuotaFields = {
  maxIterations: { max: 128, options: [24, 48, 64, 96, 128] },
  maxOutputTokens: {
    max: 393216,
    options: [1024, 4096, 8192, 16384, 32768, 65536, 131072, 262144, 393216],
  },
  taskBudgetSg: {
    max: 1_000_000_000_000,
    options: [50, 100, 500, 1000, 2000, 5000],
  },
  dailyCallsLimit: {
    max: 1_000_000_000,
    options: [200, 500, 2000, 5000, 10000],
  },
  dailyTokensLimit: {
    max: 1_000_000_000_000,
    options: [2_000_000, 10_000_000, 20_000_000, 50_000_000, 100_000_000],
  },
  dailySgLimit: {
    max: 1_000_000_000_000,
    options: [100, 500, 1000, 5000, 10000, 50000],
  },
} as const;
export type AgentQuotaFieldName = keyof typeof agentQuotaFields;
export type AgentPolicyIssue =
  | { kind: "range"; max: number }
  | {
      kind:
        | "amount"
        | "positiveAmount"
        | "cachedAmount"
        | "dailyBudget"
        | "dailyTokens";
    };
export type AgentPolicyIssues = Partial<
  Record<AgentPolicyTextField, AgentPolicyIssue>
>;

export const agentPeakMultipliers = [
  10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
] as const;

function yuan(micros: bigint): string {
  const fraction = (micros % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${micros / 1_000_000n}${fraction ? `.${fraction}` : ""}`;
}

export function applyAgentPeakMultiplier(
  draft: AgentPolicyDraft,
  prices: Readonly<Record<string, string>>,
  tenths: number,
): AgentPolicyDraft {
  if (!Number.isInteger(tenths) || tenths < 10 || tenths > 19)
    throw new TypeError("invalid multiplier");
  const input = amount(prices.input_cache_miss_peak);
  const cached = amount(prices.input_cache_hit_peak);
  const output = amount(prices.output_peak);
  if (input === 0n || output === 0n || cached > input)
    throw new TypeError("invalid peak prices");
  const retail = (cost: bigint) => yuan((cost * BigInt(tenths) + 9n) / 10n);
  return {
    ...draft,
    providerInputCnyMicrosPerMillion: yuan(input),
    providerCachedInputCnyMicrosPerMillion: yuan(cached),
    providerOutputCnyMicrosPerMillion: yuan(output),
    inputSgPerMillion: retail(input),
    cachedInputSgPerMillion: retail(cached),
    outputSgPerMillion: retail(output),
  };
}

export function agentPeakMultiplier(
  draft: AgentPolicyDraft,
  prices: Readonly<Record<string, string>> | null,
): number | null {
  if (!prices) return null;
  try {
    for (const multiplier of agentPeakMultipliers) {
      const preset = applyAgentPeakMultiplier(draft, prices, multiplier);
      const fields = [
        "inputSgPerMillion",
        "cachedInputSgPerMillion",
        "outputSgPerMillion",
      ] as const;
      if (
        fields.every((field) => amount(draft[field]) === amount(preset[field]))
      )
        return multiplier;
    }
  } catch {
    return null;
  }
  return null;
}

export function agentQuotaInteger(raw: string): string {
  const value = raw.trim();
  if (!/^\d+$/.test(value)) throw new TypeError("invalid quota");
  return BigInt(value).toString();
}

function amount(raw: string): bigint {
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,6}))?$/.exec(raw.trim());
  if (!match) throw new TypeError("invalid amount");
  const value =
    BigInt(match[1]) * 1_000_000n +
    BigInt((match[2] || "").padEnd(6, "0") || "0");
  if (value > 1_000_000_000_000n) throw new TypeError("amount too large");
  return value;
}

export function agentPolicyIssues(draft: AgentPolicyDraft): AgentPolicyIssues {
  const issues: AgentPolicyIssues = {};
  const quotas: Partial<Record<AgentQuotaFieldName, bigint>> = {};
  for (const field of Object.keys(agentQuotaFields) as AgentQuotaFieldName[]) {
    const { max } = agentQuotaFields[field];
    try {
      const value = BigInt(agentQuotaInteger(draft[field]));
      if (value < 1n || value > BigInt(max))
        throw new TypeError("out of range");
      quotas[field] = value;
    } catch {
      issues[field] = { kind: "range", max };
    }
  }
  if (
    quotas.taskBudgetSg !== undefined &&
    quotas.dailySgLimit !== undefined &&
    quotas.taskBudgetSg > quotas.dailySgLimit
  )
    issues.dailySgLimit = { kind: "dailyBudget" };
  if (
    quotas.maxOutputTokens !== undefined &&
    quotas.dailyTokensLimit !== undefined &&
    quotas.maxOutputTokens > quotas.dailyTokensLimit
  )
    issues.dailyTokensLimit = { kind: "dailyTokens" };

  for (const [input, cached, output] of [
    [
      "providerInputCnyMicrosPerMillion",
      "providerCachedInputCnyMicrosPerMillion",
      "providerOutputCnyMicrosPerMillion",
    ],
    ["inputSgPerMillion", "cachedInputSgPerMillion", "outputSgPerMillion"],
  ] as const) {
    const values: Partial<Record<AgentPolicyTextField, bigint>> = {};
    for (const field of [input, cached, output]) {
      try {
        values[field] = amount(draft[field]);
        if (draft.enabled && field !== cached && values[field] === 0n)
          issues[field] = { kind: "positiveAmount" };
      } catch {
        issues[field] = { kind: "amount" };
      }
    }
    const inputValue = values[input];
    const cachedValue = values[cached];
    if (
      inputValue !== undefined &&
      cachedValue !== undefined &&
      cachedValue > inputValue
    )
      issues[cached] = { kind: "cachedAmount" };
  }
  return issues;
}
