import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { Button, Input, Select, Surface, Switch } from "components/ui";

import { useFeatureTranslation } from "@/i18n/useFeatureTranslation";
import {
  AdminSettingsActions,
  useAdminSettingsGuard,
  useSettingsCommandKey,
} from "./AdminSettingsActions";
import { ReaderLearningAdminPanel } from "./ReaderLearningAdminPanel";
import { AgentQuotaField } from "./AgentQuotaField";
import {
  agentPolicyIssues,
  agentPeakMultiplier,
  agentPeakMultipliers,
  applyAgentPeakMultiplier,
  agentQuotaInteger,
  type AgentPolicyDraft,
  type AgentPolicyIssue,
  type AgentPolicyTextField,
} from "./agentPolicyForm";
import {
  loadWalletAdminAgentPolicy,
  loadWalletAdminDeepSeekPrice,
  loadWalletAdminReaderTestMode,
  loadWalletAdminAgentUsage,
  updateWalletAdminAgentPolicy,
  updateWalletAdminReaderTestMode,
  WalletAdminError,
  type WalletAdminAgentPolicy,
  type WalletAdminDeepSeekPrice,
  type WalletAdminAgentPolicyUpdate,
  type WalletAdminReaderTestMode,
  type WalletAdminAgentUsage,
  type WalletAdminAgentUsageFilter,
} from "@/services/domains/walletAdmin";

const emptyDraft: AgentPolicyDraft = {
  enabled: false,
  model: "deepseek-flash",
  providerPriceVersion: "",
  providerInputCnyMicrosPerMillion: "0",
  providerCachedInputCnyMicrosPerMillion: "0",
  providerOutputCnyMicrosPerMillion: "0",
  inputSgPerMillion: "0",
  cachedInputSgPerMillion: "0",
  outputSgPerMillion: "0",
  maxIterations: "1",
  maxOutputTokens: "1",
  taskBudgetSg: "1",
  dailyCallsLimit: "1",
  dailyTokensLimit: "1",
  dailySgLimit: "1",
};

const reviewedLaunchDraft: AgentPolicyDraft = Object.freeze({
  enabled: false,
  model: "deepseek-flash",
  providerPriceVersion: "deepseek-flash-cny-peak-20261030",
  providerInputCnyMicrosPerMillion: "2",
  providerCachedInputCnyMicrosPerMillion: "0.04",
  providerOutputCnyMicrosPerMillion: "8",
  inputSgPerMillion: "3",
  cachedInputSgPerMillion: "0.06",
  outputSgPerMillion: "12",
  maxIterations: "24",
  maxOutputTokens: "1024",
  taskBudgetSg: "10",
  dailyCallsLimit: "200",
  dailyTokensLimit: "2000000",
  dailySgLimit: "100",
});

const walletCnyMicrosPerSg = "100000";

export function agentMicrosToYuan(raw: string): string {
  const value = BigInt(raw);
  if (value < 0n) throw new TypeError("negative amount");
  const fraction = (value % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${value / 1_000_000n}${fraction ? `.${fraction}` : ""}`;
}

export function agentYuanToMicros(raw: string): string {
  const match = /^(0|[1-9]\d*)(?:\.(\d{1,6}))?$/.exec(raw);
  if (!match) throw new TypeError("invalid CNY amount");
  return (
    BigInt(match[1]) * 1_000_000n +
    BigInt((match[2] || "").padEnd(6, "0") || "0")
  ).toString();
}

export function agentScaledSgToYuan(raw: string, rawScale: string): string {
  const value = BigInt(raw);
  const scale = BigInt(rawScale);
  if (value < 0n || scale < 1n) throw new TypeError("invalid scaled rate");
  const numerator = value * BigInt(walletCnyMicrosPerSg);
  if (numerator % scale !== 0n)
    throw new TypeError("rate exceeds CNY precision");
  return agentMicrosToYuan((numerator / scale).toString());
}

function isBootstrapPolicy(policy: WalletAdminAgentPolicy): boolean {
  return (
    !policy.enabled &&
    policy.providerPriceVersion === "disabled-bootstrap" &&
    policy.providerInputCnyMicrosPerMillion === "0" &&
    policy.providerOutputCnyMicrosPerMillion === "0"
  );
}

function policyDraft(policy: WalletAdminAgentPolicy): AgentPolicyDraft {
  if (isBootstrapPolicy(policy)) return { ...reviewedLaunchDraft };
  return {
    enabled: policy.enabled,
    model: policy.model,
    providerPriceVersion: policy.providerPriceVersion,
    providerInputCnyMicrosPerMillion: agentMicrosToYuan(
      policy.providerInputCnyMicrosPerMillion,
    ),
    providerCachedInputCnyMicrosPerMillion: agentMicrosToYuan(
      policy.providerCachedInputCnyMicrosPerMillion,
    ),
    providerOutputCnyMicrosPerMillion: agentMicrosToYuan(
      policy.providerOutputCnyMicrosPerMillion,
    ),
    inputSgPerMillion: agentScaledSgToYuan(
      policy.inputSgPerMillion,
      policy.sgRateScale,
    ),
    cachedInputSgPerMillion: agentScaledSgToYuan(
      policy.cachedInputSgPerMillion,
      policy.sgRateScale,
    ),
    outputSgPerMillion: agentScaledSgToYuan(
      policy.outputSgPerMillion,
      policy.sgRateScale,
    ),
    maxIterations: String(policy.maxIterations),
    maxOutputTokens: String(policy.maxOutputTokens),
    taskBudgetSg: policy.taskBudgetSg,
    dailyCallsLimit: String(policy.dailyCallsLimit),
    dailyTokensLimit: policy.dailyTokensLimit,
    dailySgLimit: policy.dailySgLimit,
  };
}

function integer(raw: string): number {
  if (!/^(?:0|[1-9]\d*)$/.test(raw)) throw new TypeError("invalid integer");
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) throw new TypeError("unsafe integer");
  return parsed;
}

function localTime(raw: string): string | undefined {
  if (!raw) return undefined;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.valueOf())) throw new TypeError("invalid time");
  return parsed.toISOString();
}

function formatMicros(raw: string | null): string {
  if (raw === null) return "—";
  const value = BigInt(raw);
  const absolute = value < 0n ? -value : value;
  const fraction = (absolute % 1_000_000n)
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "");
  return `${value < 0n ? "−" : ""}¥${absolute / 1_000_000n}${fraction ? `.${fraction}` : ""}`;
}

function PolicyInput({
  label,
  value,
  onChange,
  inputMode = "numeric",
  disabled = false,
  field,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputMode?: "numeric" | "decimal";
  disabled?: boolean;
  field?: AgentPolicyTextField;
  error?: string;
}) {
  const id = useId();
  return (
    <div className="admin-agent-field" data-policy-field={field}>
      <label>
        {label}
        <Input
          inputMode={inputMode}
          disabled={disabled}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? id : undefined}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </label>
      {error ? (
        <p id={id} className="admin-refunds-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function RinAgentAdminPanel({
  uid,
  canConfigure,
  section = "agent",
}: {
  uid: string;
  canConfigure: boolean;
  section?: "agent" | "reader" | "usage";
}) {
  const { t } = useFeatureTranslation("admin");
  const [policy, setPolicy] = useState<WalletAdminAgentPolicy | null>(null);
  const [draft, setDraft] = useState<AgentPolicyDraft>(emptyDraft);
  const [reason, setReason] = useState("");
  const [policyBusy, setPolicyBusy] = useState(false);
  const [policyError, setPolicyError] = useState("");
  const [policySuccess, setPolicySuccess] = useState("");
  const [quotaReset, setQuotaReset] = useState(0);
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [peakPrice, setPeakPrice] = useState<WalletAdminDeepSeekPrice | null>(
    null,
  );
  const [peakBusy, setPeakBusy] = useState(false);
  const [peakError, setPeakError] = useState("");
  const multiplier = agentPeakMultiplier(
    draft,
    peakPrice?.latestPrices ?? null,
  );
  const savedMultiplier = policy
    ? agentPeakMultiplier(policyDraft(policy), peakPrice?.latestPrices ?? null)
    : null;
  const [readerTestMode, setReaderTestMode] =
    useState<WalletAdminReaderTestMode | null>(null);
  const [readerTestDraft, setReaderTestDraft] = useState(false);
  const [readerTestDailyCalls, setReaderTestDailyCalls] = useState("1000");
  const [readerTestConcurrent, setReaderTestConcurrent] = useState("3");
  const [readerTestMaxOutput, setReaderTestMaxOutput] = useState("4096");
  const [readerTestBusy, setReaderTestBusy] = useState(false);
  const [readerTestError, setReaderTestError] = useState("");
  const [readerTestSuccess, setReaderTestSuccess] = useState("");
  const [usage, setUsage] = useState<readonly WalletAdminAgentUsage[]>([]);
  const [usageBusy, setUsageBusy] = useState(false);
  const [usageError, setUsageError] = useState("");
  const [actorUid, setActorUid] = useState("");
  const [runId, setRunId] = useState("");
  const [usageState, setUsageState] = useState<
    "all" | "pending" | "settled" | "failed"
  >("all");
  const [usageModel, setUsageModel] = useState<"" | "deepseek-flash">("");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [usagePage, setUsagePage] = useState(1);
  const commandKey = useSettingsCommandKey();
  const providerCommandKey = useSettingsCommandKey();
  const dirty = Boolean(
    policy &&
    (JSON.stringify(draft) !== JSON.stringify(policyDraft(policy)) ||
      reason.trim()),
  );
  const readerDirty = Boolean(
    readerTestMode &&
    (readerTestDraft !== readerTestMode.enabled ||
      readerTestDailyCalls !== String(readerTestMode.dailyCallsLimit) ||
      readerTestConcurrent !== String(readerTestMode.concurrentLimit) ||
      readerTestMaxOutput !== String(readerTestMode.maxOutputTokens)),
  );
  const issues = agentPolicyIssues(draft);
  const issueMessage = (issue: AgentPolicyIssue): string => {
    if (issue.kind === "range")
      return t("agent.rangeError", { max: issue.max.toLocaleString() });
    if (issue.kind === "amount") return t("agent.amountError");
    if (issue.kind === "positiveAmount") return t("agent.positiveAmountError");
    if (issue.kind === "cachedAmount") return t("agent.cachedAmountError");
    if (issue.kind === "dailyBudget") return t("agent.dailyBudgetError");
    return t("agent.dailyTokensError");
  };
  const fieldError = (field: AgentPolicyTextField): string | undefined => {
    const issue = issues[field];
    return issue && (dirty || validationAttempted)
      ? issueMessage(issue)
      : undefined;
  };
  useAdminSettingsGuard(
    section === "agent" ? dirty : section === "reader" && readerDirty,
  );

  const loadPolicy = useCallback(async () => {
    setPolicyBusy(true);
    setPolicyError("");
    try {
      const value = await loadWalletAdminAgentPolicy();
      setPolicy(value);
      setDraft(policyDraft(value));
      setReason("");
      setPolicySuccess("");
      setValidationAttempted(false);
      setQuotaReset((current) => current + 1);
    } catch {
      setPolicyError(t("agent.loadFailed"));
    } finally {
      setPolicyBusy(false);
    }
  }, [t]);

  const loadUsage = useCallback(
    async (filter: WalletAdminAgentUsageFilter = {}) => {
      setUsageBusy(true);
      setUsageError("");
      try {
        setUsage(await loadWalletAdminAgentUsage(filter));
        setUsagePage(1);
      } catch {
        setUsageError(t("agent.auditLoadFailed"));
      } finally {
        setUsageBusy(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (section === "agent") void loadPolicy();
  }, [loadPolicy, section]);

  const loadPeakPrice = useCallback(async () => {
    setPeakBusy(true);
    setPeakError("");
    try {
      const value = await loadWalletAdminDeepSeekPrice();
      if (value.stale || value.status === "error" || !value.latestPrices)
        throw new TypeError("Official peak snapshot is not current");
      applyAgentPeakMultiplier(emptyDraft, value.latestPrices, 10);
      setPeakPrice(value);
    } catch {
      setPeakPrice(null);
      setPeakError(t("agent.peakUnavailable"));
    } finally {
      setPeakBusy(false);
    }
  }, [t]);
  useEffect(() => {
    if (section === "agent") void loadPeakPrice();
  }, [loadPeakPrice, section]);

  const loadReaderTestMode = useCallback(async () => {
    setReaderTestBusy(true);
    try {
      const value = await loadWalletAdminReaderTestMode();
      setReaderTestMode(value);
      setReaderTestDraft(value.enabled);
      setReaderTestDailyCalls(String(value.dailyCallsLimit));
      setReaderTestConcurrent(String(value.concurrentLimit));
      setReaderTestMaxOutput(String(value.maxOutputTokens));
      setReaderTestError("");
      setReaderTestSuccess("");
    } catch {
      setReaderTestError(t("agent.readerTestLoadFailed"));
    } finally {
      setReaderTestBusy(false);
    }
  }, [t]);
  useEffect(() => {
    if (section === "reader") void loadReaderTestMode();
  }, [loadReaderTestMode, section]);

  const saveReaderTestMode = async () => {
    if (!readerTestMode || readerTestBusy) return;
    setReaderTestBusy(true);
    setReaderTestError("");
    setReaderTestSuccess("");
    try {
      const dailyCalls = integer(readerTestDailyCalls);
      const concurrent = integer(readerTestConcurrent);
      const maxOutput = integer(readerTestMaxOutput);
      const value = await updateWalletAdminReaderTestMode(
        uid,
        readerTestMode.version,
        readerTestDraft,
        dailyCalls,
        concurrent,
        maxOutput,
        "调整 Reader 琳测试模式",
      );
      setReaderTestMode(value);
      setReaderTestDraft(value.enabled);
      setReaderTestDailyCalls(String(value.dailyCallsLimit));
      setReaderTestConcurrent(String(value.concurrentLimit));
      setReaderTestMaxOutput(String(value.maxOutputTokens));
      setReaderTestSuccess(t("agent.readerTestSaved"));
    } catch (error) {
      if (
        error instanceof WalletAdminError &&
        error.code === "VERSION_CONFLICT"
      ) {
        setReaderTestError(t("agent.versionConflict"));
      } else if (
        error instanceof WalletAdminError &&
        error.code === "PERMISSION_DENIED"
      ) {
        setReaderTestError(t("agent.permissionDenied"));
      } else if (
        (error instanceof WalletAdminError &&
          error.code === "INVALID_REQUEST") ||
        error instanceof TypeError
      ) {
        setReaderTestError(t("agent.invalid"));
      } else {
        setReaderTestError(t("agent.readerTestSaveFailed"));
      }
    } finally {
      setReaderTestBusy(false);
    }
  };
  useEffect(() => {
    if (section === "usage") void loadUsage();
  }, [loadUsage, section]);

  const setDraftValue = (field: AgentPolicyTextField, value: string) => {
    setPolicySuccess("");
    setDraft((current) => ({ ...current, [field]: value }));
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!policy || policyBusy) return;
    setPolicyError("");
    setPolicySuccess("");
    setValidationAttempted(true);
    const firstIssue = Object.keys(issues)[0];
    if (firstIssue) {
      setPolicyError(t("agent.invalidFields"));
      const form = event.currentTarget;
      const field = form.querySelector<HTMLElement>(
        `[data-policy-field="${firstIssue}"]`,
      );
      const control =
        field?.querySelector<HTMLElement>("input") ??
        field?.querySelector<HTMLElement>("select");
      for (
        let ancestor = control?.parentElement;
        ancestor;
        ancestor = ancestor.parentElement
      )
        if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
      control?.focus();
      control?.scrollIntoView?.({ block: "center" });
      return;
    }
    let input: WalletAdminAgentPolicyUpdate;
    try {
      const providerInput = agentYuanToMicros(
        draft.providerInputCnyMicrosPerMillion.trim(),
      );
      const providerCached = agentYuanToMicros(
        draft.providerCachedInputCnyMicrosPerMillion.trim(),
      );
      const providerOutput = agentYuanToMicros(
        draft.providerOutputCnyMicrosPerMillion.trim(),
      );
      const providerChanged =
        providerInput !== policy.providerInputCnyMicrosPerMillion ||
        providerCached !== policy.providerCachedInputCnyMicrosPerMillion ||
        providerOutput !== policy.providerOutputCnyMicrosPerMillion;
      const peakPreset =
        providerInput ===
          agentYuanToMicros(
            reviewedLaunchDraft.providerInputCnyMicrosPerMillion,
          ) &&
        providerCached ===
          agentYuanToMicros(
            reviewedLaunchDraft.providerCachedInputCnyMicrosPerMillion,
          ) &&
        providerOutput ===
          agentYuanToMicros(
            reviewedLaunchDraft.providerOutputCnyMicrosPerMillion,
          );
      const savedDraft = policyDraft(policy);
      const pricingChanged =
        providerChanged ||
        draft.inputSgPerMillion !== savedDraft.inputSgPerMillion ||
        draft.cachedInputSgPerMillion !== savedDraft.cachedInputSgPerMillion ||
        draft.outputSgPerMillion !== savedDraft.outputSgPerMillion;
      input = {
        expectedVersion: policy.version,
        enabled: draft.enabled,
        model: draft.model,
        providerPriceVersion: providerChanged
          ? peakPreset
            ? reviewedLaunchDraft.providerPriceVersion
            : `deepseek-flash-cny-admin-${providerCommandKey({ providerInput, providerCached, providerOutput })}`
          : policy.providerPriceVersion,
        providerInputCnyMicrosPerMillion: providerInput,
        providerCachedInputCnyMicrosPerMillion: providerCached,
        providerOutputCnyMicrosPerMillion: providerOutput,
        inputSgPerMillion: agentYuanToMicros(draft.inputSgPerMillion.trim()),
        cachedInputSgPerMillion: agentYuanToMicros(
          draft.cachedInputSgPerMillion.trim(),
        ),
        outputSgPerMillion: agentYuanToMicros(draft.outputSgPerMillion.trim()),
        sgRateScale: walletCnyMicrosPerSg,
        maxIterations: integer(agentQuotaInteger(draft.maxIterations)),
        maxOutputTokens: integer(agentQuotaInteger(draft.maxOutputTokens)),
        taskBudgetSg: agentQuotaInteger(draft.taskBudgetSg),
        dailyCallsLimit: integer(agentQuotaInteger(draft.dailyCallsLimit)),
        dailyTokensLimit: agentQuotaInteger(draft.dailyTokensLimit),
        dailySgLimit: agentQuotaInteger(draft.dailySgLimit),
        sgCnyMicrosPerUnit: walletCnyMicrosPerSg,
        reason:
          reason.trim() ||
          (pricingChanged && multiplier !== null
            ? t("agent.multiplierReason", {
                value: (multiplier / 10).toFixed(1),
              })
            : t("settings.agentReason")),
      };
    } catch {
      setPolicyError(t("agent.invalid"));
      return;
    }
    setPolicyBusy(true);
    try {
      const value = await updateWalletAdminAgentPolicy(
        uid,
        commandKey(input),
        input,
      );
      setPolicy(value);
      setDraft(policyDraft(value));
      setReason("");
      setPolicySuccess(t("agent.saved"));
      setValidationAttempted(false);
    } catch (error) {
      if (error instanceof WalletAdminError && error.code === "INVALID_REQUEST")
        setPolicyError(t("agent.invalid"));
      else if (
        error instanceof WalletAdminError &&
        error.code === "PERMISSION_DENIED"
      )
        setPolicyError(t("agent.permissionDenied"));
      else if (
        error instanceof WalletAdminError &&
        error.code === "VERSION_CONFLICT"
      ) {
        setPolicyError(t("agent.versionConflict"));
      } else if (
        error instanceof WalletAdminError &&
        error.code === "IDEMPOTENCY_CONFLICT"
      ) {
        setPolicyError(t("agent.priceVersionConflict"));
      } else {
        setPolicyError(
          `${t("agent.updateUnknown")} ${error instanceof WalletAdminError ? `(${error.code})` : ""}`.trim(),
        );
      }
    } finally {
      setPolicyBusy(false);
    }
  };

  const filterUsage = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await loadUsage({
        actorUid: actorUid || undefined,
        runId: runId || undefined,
        model: usageModel || undefined,
        state: usageState,
        createdFrom: localTime(createdFrom),
        createdTo: localTime(createdTo),
        limit: 50,
      });
    } catch {
      setUsageError(t("agent.invalidFilter"));
    }
  };

  return (
    <Surface
      className="admin-wallet-policy admin-risk-section"
      id="wallet-risk-agent-policy"
    >
      <div className="admin-risk-section-heading">
        <h2>
          {t(
            section === "reader"
              ? "agent.readerTestTitle"
              : section === "usage"
                ? "agent.auditTitle"
                : "agent.title",
          )}
        </h2>
      </div>
      {section === "agent" ? (
        <>
          {policyError && !policy ? (
            <div>
              <p role="alert" className="admin-refunds-error">
                {policyError}
              </p>
              <Button
                type="button"
                variant="secondary"
                disabled={policyBusy}
                onClick={() => {
                  void loadPolicy();
                }}
              >
                {t("shared.refresh")}
              </Button>
            </div>
          ) : null}
          {policy ? (
            <>
              <details className="admin-agent-advanced">
                <summary>{t("settings.currentPolicy")}</summary>
                <dl>
                  <div>
                    <dt>{t("agent.state")}</dt>
                    <dd>
                      {t(policy.enabled ? "agent.enabled" : "agent.disabled")}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("agent.model")}</dt>
                    <dd>{policy.model}</dd>
                  </div>
                  <div>
                    <dt>{t("agent.version")}</dt>
                    <dd>{policy.version}</dd>
                  </div>
                  <div>
                    <dt>{t("agent.providerPriceVersion")}</dt>
                    <dd>{policy.providerPriceVersion}</dd>
                  </div>
                  <div>
                    <dt>{t("agent.taskBudget")}</dt>
                    <dd>{policy.taskBudgetSg} SG</dd>
                  </div>
                  <div>
                    <dt>{t("agent.dailySg")}</dt>
                    <dd>{policy.dailySgLimit} SG</dd>
                  </div>
                  <div>
                    <dt>{t("agent.dailyTokens")}</dt>
                    <dd>{policy.dailyTokensLimit}</dd>
                  </div>
                  <div>
                    <dt>{t("agent.reason")}</dt>
                    <dd>{policy.reason}</dd>
                  </div>
                </dl>
              </details>
              {canConfigure ? (
                <form
                  className="admin-risk-policy-form admin-agent-policy-form"
                  onSubmit={save}
                >
                  <fieldset
                    className="admin-settings-fields"
                    disabled={policyBusy}
                  >
                    <div className="admin-agent-switch">
                      <Switch
                        label={t("agent.enable")}
                        checked={draft.enabled}
                        onCheckedChange={(checked) => {
                          setPolicySuccess("");
                          setDraft((current) => ({
                            ...current,
                            enabled: checked,
                          }));
                          setReason(
                            (current) =>
                              current ||
                              t(
                                checked
                                  ? "agent.defaultEnableReason"
                                  : "agent.defaultDisableReason",
                              ),
                          );
                        }}
                      />
                    </div>
                    <label>
                      {t("settings.note")}
                      <Input
                        value={reason}
                        maxLength={1000}
                        onChange={(event) => {
                          setPolicySuccess("");
                          setReason(event.currentTarget.value);
                        }}
                      />
                    </label>
                    <fieldset className="admin-settings-group">
                      <legend>{t("agent.pricing")}</legend>
                      <label>
                        {t("agent.peakMultiplier")}
                        <Select
                          value={multiplier ?? "custom"}
                          disabled={peakBusy || !peakPrice}
                          onChange={(event) => {
                            if (!peakPrice?.latestPrices) return;
                            try {
                              const next = applyAgentPeakMultiplier(
                                draft,
                                peakPrice.latestPrices,
                                Number(event.currentTarget.value),
                              );
                              setDraft(next);
                              setPolicyError("");
                              setPolicySuccess("");
                            } catch {
                              setPeakError(t("agent.peakUnavailable"));
                            }
                          }}
                        >
                          {agentPeakMultipliers.map((value) => (
                            <option key={value} value={value}>
                              {(value / 10).toFixed(1)}×
                            </option>
                          ))}
                          <option value="custom" disabled>
                            {t("agent.custom")}
                          </option>
                        </Select>
                      </label>
                      <div className="admin-agent-price-source">
                        {savedMultiplier !== null ? (
                          <p>
                            {t("agent.activeMultiplier", {
                              value: (savedMultiplier / 10).toFixed(1),
                            })}
                          </p>
                        ) : null}
                        <a
                          href="https://api-docs.deepseek.com/zh-cn/quick_start/pricing/"
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t("agent.peakSource")}
                        </a>
                        {peakError ? <p role="status">{peakError}</p> : null}
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={peakBusy}
                          onClick={() => {
                            void loadPeakPrice();
                          }}
                        >
                          {t("shared.refresh")}
                        </Button>
                      </div>
                      <p className="admin-agent-output-hint">{t("agent.pricePreview")}</p>
                      <dl
                        className="admin-agent-price-preview"
                        aria-label={t("agent.pricePreview")}
                      >
                        <div>
                          <dt>{t("agent.previewInput")}</dt>
                          <dd>¥{draft.inputSgPerMillion}</dd>
                        </div>
                        <div>
                          <dt>{t("agent.previewCached")}</dt>
                          <dd>¥{draft.cachedInputSgPerMillion}</dd>
                        </div>
                        <div>
                          <dt>{t("agent.previewOutput")}</dt>
                          <dd>¥{draft.outputSgPerMillion}</dd>
                        </div>
                      </dl>
                    </fieldset>
                    <fieldset className="admin-settings-group">
                      <legend>{t("settings.usageLimits")}</legend>
                      <AgentQuotaField
                        field="maxIterations"
                        resetKey={`${policy.version}:${quotaReset}`}
                        error={fieldError("maxIterations")}
                        label={t("agent.maxIterations")}
                        value={draft.maxIterations}
                        onChange={(value) =>
                          setDraftValue("maxIterations", value)
                        }
                      />
                      <AgentQuotaField
                        field="maxOutputTokens"
                        resetKey={`${policy.version}:${quotaReset}`}
                        error={fieldError("maxOutputTokens")}
                        label={t("agent.maxOutputTokens")}
                        value={draft.maxOutputTokens}
                        onChange={(value) =>
                          setDraftValue("maxOutputTokens", value)
                        }
                      />
                      <AgentQuotaField
                        field="taskBudgetSg"
                        resetKey={`${policy.version}:${quotaReset}`}
                        error={fieldError("taskBudgetSg")}
                        label={t("agent.taskBudget")}
                        value={draft.taskBudgetSg}
                        onChange={(value) =>
                          setDraftValue("taskBudgetSg", value)
                        }
                      />
                      <AgentQuotaField
                        field="dailyCallsLimit"
                        resetKey={`${policy.version}:${quotaReset}`}
                        error={fieldError("dailyCallsLimit")}
                        label={t("agent.dailyCalls")}
                        value={draft.dailyCallsLimit}
                        onChange={(value) =>
                          setDraftValue("dailyCallsLimit", value)
                        }
                      />
                      <AgentQuotaField
                        field="dailyTokensLimit"
                        resetKey={`${policy.version}:${quotaReset}`}
                        error={fieldError("dailyTokensLimit")}
                        label={t("agent.dailyTokens")}
                        value={draft.dailyTokensLimit}
                        onChange={(value) =>
                          setDraftValue("dailyTokensLimit", value)
                        }
                      />
                      <AgentQuotaField
                        field="dailySgLimit"
                        resetKey={`${policy.version}:${quotaReset}`}
                        error={fieldError("dailySgLimit")}
                        label={t("agent.dailySg")}
                        value={draft.dailySgLimit}
                        onChange={(value) =>
                          setDraftValue("dailySgLimit", value)
                        }
                      />
                      <p className="admin-agent-output-hint">
                        {t("agent.outputReservationHint")}
                      </p>
                    </fieldset>
                    <details className="admin-agent-advanced">
                      <summary>{t("settings.pricesAndCosts")}</summary>
                      <div className="admin-agent-advanced-grid">
                        <PolicyInput
                          field="inputSgPerMillion"
                          error={fieldError("inputSgPerMillion")}
                          label={t("agent.retailInputRate")}
                          value={draft.inputSgPerMillion}
                          inputMode="decimal"
                          onChange={(value) =>
                            setDraftValue("inputSgPerMillion", value)
                          }
                        />
                        <PolicyInput
                          field="cachedInputSgPerMillion"
                          error={fieldError("cachedInputSgPerMillion")}
                          label={t("agent.retailCachedRate")}
                          value={draft.cachedInputSgPerMillion}
                          inputMode="decimal"
                          onChange={(value) =>
                            setDraftValue("cachedInputSgPerMillion", value)
                          }
                        />
                        <PolicyInput
                          field="outputSgPerMillion"
                          error={fieldError("outputSgPerMillion")}
                          label={t("agent.retailOutputRate")}
                          value={draft.outputSgPerMillion}
                          inputMode="decimal"
                          onChange={(value) =>
                            setDraftValue("outputSgPerMillion", value)
                          }
                        />
                        <details className="admin-agent-advanced">
                          <summary>{t("agent.advanced")}</summary>
                          <div className="admin-agent-advanced-grid">
                            <label>
                              {t("agent.providerPriceVersion")}
                              <Input
                                value={draft.providerPriceVersion}
                                maxLength={128}
                                readOnly
                              />
                            </label>
                            <PolicyInput
                              field="providerInputCnyMicrosPerMillion"
                              error={fieldError(
                                "providerInputCnyMicrosPerMillion",
                              )}
                              label={t("agent.providerInputRate")}
                              value={draft.providerInputCnyMicrosPerMillion}
                              inputMode="decimal"
                              onChange={(value) =>
                                setDraftValue(
                                  "providerInputCnyMicrosPerMillion",
                                  value,
                                )
                              }
                            />
                            <PolicyInput
                              field="providerCachedInputCnyMicrosPerMillion"
                              error={fieldError(
                                "providerCachedInputCnyMicrosPerMillion",
                              )}
                              label={t("agent.providerCachedRate")}
                              value={
                                draft.providerCachedInputCnyMicrosPerMillion
                              }
                              inputMode="decimal"
                              onChange={(value) =>
                                setDraftValue(
                                  "providerCachedInputCnyMicrosPerMillion",
                                  value,
                                )
                              }
                            />
                            <PolicyInput
                              field="providerOutputCnyMicrosPerMillion"
                              error={fieldError(
                                "providerOutputCnyMicrosPerMillion",
                              )}
                              label={t("agent.providerOutputRate")}
                              value={draft.providerOutputCnyMicrosPerMillion}
                              inputMode="decimal"
                              onChange={(value) =>
                                setDraftValue(
                                  "providerOutputCnyMicrosPerMillion",
                                  value,
                                )
                              }
                            />
                            <label>
                              {t("agent.sgCnyValue")}
                              <Input
                                value={t("agent.sgCnyValueFixed")}
                                readOnly
                              />
                            </label>
                          </div>
                        </details>
                      </div>
                    </details>
                    <AdminSettingsActions
                      dirty={dirty}
                      busy={policyBusy}
                      error={policyError}
                      success={policySuccess}
                      onReload={() => {
                        void loadPolicy();
                      }}
                      onDiscard={() => {
                        setDraft(policyDraft(policy));
                        setReason("");
                        setPolicyError("");
                        setPolicySuccess("");
                        setValidationAttempted(false);
                        setQuotaReset((current) => current + 1);
                      }}
                    />
                  </fieldset>
                </form>
              ) : null}
            </>
          ) : policyBusy ? (
            <p role="status">{t("shared.loading")}</p>
          ) : null}
        </>
      ) : null}
      {section === "reader" ? (
        <>
          {readerTestError && !readerTestMode ? (
            <div>
              <p role="alert" className="admin-refunds-error">
                {readerTestError}
              </p>
              <Button
                type="button"
                variant="secondary"
                disabled={readerTestBusy}
                onClick={() => {
                  void loadReaderTestMode();
                }}
              >
                {t("shared.refresh")}
              </Button>
            </div>
          ) : null}
          {readerTestBusy && !readerTestMode ? (
            <p role="status">{t("shared.loading")}</p>
          ) : null}
          {readerTestMode ? (
            <form
              className="admin-risk-policy-form admin-agent-policy-form"
              onSubmit={(event) => {
                event.preventDefault();
                void saveReaderTestMode();
              }}
            >
              <Switch
                label={t("agent.readerTestEnable")}
                checked={readerTestDraft}
                disabled={!canConfigure || readerTestBusy}
                onCheckedChange={(checked) => {
                  setReaderTestDraft(checked);
                  setReaderTestError("");
                  setReaderTestSuccess("");
                }}
              />
              <PolicyInput
                label={t("agent.readerTestDailyCalls")}
                value={readerTestDailyCalls}
                onChange={setReaderTestDailyCalls}
                disabled={!canConfigure || readerTestBusy}
              />
              <PolicyInput
                label={t("agent.readerTestConcurrent")}
                value={readerTestConcurrent}
                onChange={setReaderTestConcurrent}
                disabled={!canConfigure || readerTestBusy}
              />
              <PolicyInput
                label={t("agent.readerTestMaxOutput")}
                value={readerTestMaxOutput}
                onChange={setReaderTestMaxOutput}
                disabled={!canConfigure || readerTestBusy}
              />
              {canConfigure ? (
                <AdminSettingsActions
                  dirty={readerDirty}
                  busy={readerTestBusy}
                  error={readerTestError}
                  success={readerTestSuccess}
                  onReload={() => {
                    void loadReaderTestMode();
                  }}
                  onDiscard={() => {
                    setReaderTestDraft(readerTestMode.enabled);
                    setReaderTestDailyCalls(
                      String(readerTestMode.dailyCallsLimit),
                    );
                    setReaderTestConcurrent(
                      String(readerTestMode.concurrentLimit),
                    );
                    setReaderTestMaxOutput(
                      String(readerTestMode.maxOutputTokens),
                    );
                    setReaderTestError("");
                    setReaderTestSuccess("");
                  }}
                />
              ) : null}
            </form>
          ) : null}

          <ReaderLearningAdminPanel uid={uid} canConfigure={canConfigure} />
        </>
      ) : null}
      {section === "usage" ? (
        <>
          <p>{t("settings.auditWindow")}</p>
          <form className="admin-agent-audit-filter" onSubmit={filterUsage}>
            <label>
              {t("agent.actor")}
              <Input
                value={actorUid}
                maxLength={256}
                onChange={(event) => setActorUid(event.currentTarget.value)}
              />
            </label>
            <label>
              {t("agent.run")}
              <Input
                value={runId}
                maxLength={36}
                onChange={(event) =>
                  setRunId(event.currentTarget.value.toLowerCase())
                }
              />
            </label>
            <label>
              {t("agent.auditState")}
              <Select
                value={usageState}
                onChange={(event) =>
                  setUsageState(event.currentTarget.value as typeof usageState)
                }
              >
                <option value="all">{t("agent.all")}</option>
                <option value="pending">{t("agent.pending")}</option>
                <option value="settled">{t("agent.settled")}</option>
                <option value="failed">{t("agent.failed")}</option>
              </Select>
            </label>
            <label>
              {t("agent.model")}
              <Select
                value={usageModel}
                onChange={(event) =>
                  setUsageModel(event.currentTarget.value as typeof usageModel)
                }
              >
                <option value="">{t("agent.all")}</option>
                <option value="deepseek-flash">deepseek-flash</option>
              </Select>
            </label>
            <label>
              {t("agent.from")}
              <Input
                type="datetime-local"
                value={createdFrom}
                onChange={(event) => setCreatedFrom(event.currentTarget.value)}
              />
            </label>
            <label>
              {t("agent.to")}
              <Input
                type="datetime-local"
                value={createdTo}
                onChange={(event) => setCreatedTo(event.currentTarget.value)}
              />
            </label>
            <Button type="submit" disabled={usageBusy}>
              {t("agent.filter")}
            </Button>
          </form>
          {usageError ? (
            <p role="alert" className="admin-refunds-error">
              {usageError}
            </p>
          ) : null}
          <div className="admin-rin-provider-table admin-agent-audit-table">
            <table aria-label={t("agent.auditTitle")}>
              <thead>
                <tr>
                  <th>{t("agent.auditState")}</th>
                  <th>{t("agent.identity")}</th>
                  <th>{t("agent.tokens")}</th>
                  <th>{t("agent.providerCost")}</th>
                  <th>{t("agent.sgCharged")}</th>
                  <th>{t("agent.revenueProfit")}</th>
                  <th>{t("agent.receipt")}</th>
                  <th>{t("agent.updated")}</th>
                </tr>
              </thead>
              <tbody>
                {usage
                  .slice((usagePage - 1) * 10, usagePage * 10)
                  .map((item) => (
                    <tr key={item.operationId}>
                      <td>{t(`agent.states.${item.state}`)}</td>
                      <td>
                        <strong>{item.actorUid}</strong>
                        <small>{item.projectId}</small>
                        <code>{item.runId}</code>
                      </td>
                      <td>
                        {item.inputTokens === null
                          ? "—"
                          : `${item.inputTokens} / ${item.cachedInputTokens} / ${item.outputTokens}`}
                      </td>
                      <td>{formatMicros(item.providerCostCnyMicros)}</td>
                      <td>{item.goodnessChargedSg ?? "—"}</td>
                      <td>
                        {formatMicros(item.goodnessRevenueCnyMicros)} /{" "}
                        {formatMicros(item.profitCnyMicros)}
                      </td>
                      <td>
                        <code>{item.providerRequestId || "—"}</code>
                      </td>
                      <td>{new Date(item.updatedAt).toLocaleString()}</td>
                    </tr>
                  ))}
                {!usageBusy && usage.length === 0 ? (
                  <tr>
                    <td colSpan={8}>{t("agent.auditEmpty")}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          {usage.length > 10 ? (
            <nav
              className="admin-settings-pagination"
              aria-label={t("agent.auditTitle")}
            >
              <Button
                type="button"
                variant="secondary"
                disabled={usagePage === 1 || usageBusy}
                onClick={() => setUsagePage((page) => page - 1)}
              >
                {t("settings.previous")}
              </Button>
              <span>
                {usagePage} / {Math.ceil(usage.length / 10)}
              </span>
              <Button
                type="button"
                variant="secondary"
                disabled={usagePage * 10 >= usage.length || usageBusy}
                onClick={() => setUsagePage((page) => page + 1)}
              >
                {t("settings.next")}
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}
    </Surface>
  );
}
