import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";

import { ensureLocaleNamespaces } from "@/i18n";
beforeAll(async () => { await ensureLocaleNamespaces("zh-CN", ["admin"]); });
import { WalletRiskView } from "./WalletRiskView";
vi.mock('./ReaderLearningAdminPanel', () => ({ ReaderLearningAdminPanel: () => null }));
import { MemoryRouter } from "react-router-dom";
import { ToastProvider } from "components/ui";
import { ModelPricingView } from "./ModelPricingView";
import {
  agentMicrosToYuan,
  agentScaledSgToYuan,
  agentYuanToMicros,
} from "./RinAgentAdminPanel";
import {
  loadWalletAdminCases,
  loadWalletAdminCaseSources,
  loadWalletAdminCoverageSnapshots,
  loadWalletAdminPolicy,
  loadWalletAdminAIPrice,
  loadWalletAdminDeepSeekPrice,
  loadWalletAdminAgentPolicy,
  loadWalletAdminReaderTestMode,
  loadWalletAdminAgentUsage,
  updateWalletAdminAIPrice,
  updateWalletAdminAgentPolicy,
  updateWalletAdminReaderTestMode,
  updateWalletAdminPolicy,
  loadWalletAdminObligations,
  loadWalletAdminReconciliations,
  loadWalletAdminReconciliationItems,
  assignWalletAdminReconciliation,
  restrictWalletAdminCase,
  recordWalletAdminCoverageSnapshot,
  resolveWalletAdminReconciliation,
  reviewWalletAdminCase,
} from "@/services/domains/walletAdmin";
import {
  beginIdentityStepUp,
  completeIdentityStepUp,
} from "@/services/phoneAuth";

it("converts provider prices between exact yuan and internal micros", () => {
  expect(agentMicrosToYuan("20000")).toBe("0.02");
  expect(agentMicrosToYuan("1000000")).toBe("1");
  expect(agentYuanToMicros("0.02")).toBe("20000");
  expect(agentYuanToMicros("4")).toBe("4000000");
  expect(agentScaledSgToYuan("60000", "100000")).toBe("0.06");
  expect(() => agentYuanToMicros("0.0000001")).toThrow();
});

vi.mock("@/services/domains/walletAdmin", () => ({
  loadWalletAdminCases: vi.fn(),
  loadWalletAdminCaseSources: vi.fn(),
  loadWalletAdminCoverageSnapshots: vi.fn(),
  loadWalletAdminPolicy: vi.fn(),
  loadWalletAdminAIPrice: vi.fn(),
  loadWalletAdminDeepSeekPrice: vi.fn(),
  loadWalletAdminAgentPolicy: vi.fn(),
  loadWalletAdminReaderTestMode: vi.fn(),
  loadWalletAdminAgentUsage: vi.fn(),
  updateWalletAdminAIPrice: vi.fn(),
  updateWalletAdminAgentPolicy: vi.fn(),
  updateWalletAdminReaderTestMode: vi.fn(),
  updateWalletAdminPolicy: vi.fn(),
  loadWalletAdminObligations: vi.fn(),
  loadWalletAdminReconciliations: vi.fn(),
  loadWalletAdminReconciliationItems: vi.fn(),
  assignWalletAdminReconciliation: vi.fn(),
  reviewWalletAdminCase: vi.fn(),
  restrictWalletAdminCase: vi.fn(),
  recordWalletAdminCoverageSnapshot: vi.fn(),
  releaseWalletAdminRestriction: vi.fn(),
  resolveWalletAdminReconciliation: vi.fn(),
}));
vi.mock("@/services/phoneAuth", () => ({
  beginIdentityStepUp: vi.fn(),
  completeIdentityStepUp: vi.fn(),
}));

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.mocked(loadWalletAdminCases).mockResolvedValue({
    items: [
      {
        caseId: "12345678-1234-4234-8234-123456789abc",
        kind: "dispute",
        state: "OPEN",
        version: "1",
        subjectUid: "synthetic-user",
        paymentOperationId: "22345678-1234-4234-8234-123456789abc",
        adjustmentCount: "1",
        amountFen: "9007199254741000",
        reviewDueAt: "2026-09-21T08:00:00Z",
        reason: "渠道强退待核对",
        resolution: "",
        createdAt: "2026-09-20T08:00:00Z",
      },
    ],
    nextCursor: "",
  });
  vi.mocked(loadWalletAdminReconciliations).mockResolvedValue([]);
  vi.mocked(loadWalletAdminReconciliationItems).mockResolvedValue([]);
  vi.mocked(loadWalletAdminCaseSources).mockResolvedValue({
    sources: [],
    restrictions: [],
    appeals: [],
  });
  vi.mocked(loadWalletAdminObligations).mockResolvedValue({
    asOf: "2026-09-20T08:00:00Z",
    refundablePrincipalFen: "1000",
    refundReservedFen: "400",
    approvedUnpaidRefundFen: "300",
    openDisputeExposureFen: "700",
    unresolvedPaymentFen: "1000",
    openCaseCount: "2",
    unmatchedReconciliationCount: "1",
    reconciliationDifferenceCount: "3",
  });
  vi.mocked(loadWalletAdminCoverageSnapshots).mockResolvedValue([]);
  vi.mocked(loadWalletAdminPolicy).mockResolvedValue({
    version: "7",
    dailyRechargeLimitFen: "100000",
    rechargeEnabled: false,
    tipEnabled: true,
    convertEnabled: true,
    createdBy: "admin",
    reason: "approved default",
    createdAt: "2026-09-20T06:00:00Z",
  });
  vi.mocked(loadWalletAdminAIPrice).mockResolvedValue({
    version: "1",
    enabled: false,
    priceSg: "0",
    singleLimitSg: null,
    dailyLimitSg: null,
    dailyCallsLimit: null,
    createdBy: "system",
    reason: "disabled",
    createdAt: "2026-09-20T06:00:00Z",
  });
  vi.mocked(loadWalletAdminDeepSeekPrice).mockResolvedValue({
    currency: "CNY",
    priceUnit: "yuan_per_million_tokens",
    latestPrices: {
      input_cache_hit_off_peak: "0.02",
      input_cache_hit_peak: "0.04",
      input_cache_miss_off_peak: "1",
      input_cache_miss_peak: "2",
      output_off_peak: "4",
      output_peak: "8",
    },
    previousPrices: null,
    checkedAt: "2026-10-24T00:00:00Z",
    lastAttemptAt: "2026-10-24T00:00:00Z",
    changedAt: null,
    status: "first",
    errorCode: null,
    stale: false,
  });
  vi.mocked(updateWalletAdminAIPrice).mockResolvedValue({
    version: "2",
    enabled: true,
    priceSg: "2",
    singleLimitSg: "2",
    dailyLimitSg: "20",
    dailyCallsLimit: 10,
    createdBy: "risk-reviewer",
    reason: "configured",
    createdAt: "2026-09-20T06:01:00Z",
  });
  vi.mocked(updateWalletAdminPolicy).mockResolvedValue({
    version: "8",
    dailyRechargeLimitFen: "100000",
    rechargeEnabled: true,
    tipEnabled: true,
    convertEnabled: true,
    createdBy: "risk-reviewer",
    reason: "enable reviewed recharge",
    createdAt: "2026-10-29T02:00:00Z",
  });
  vi.mocked(loadWalletAdminAgentPolicy).mockResolvedValue({
    version: "3",
    enabled: true,
    model: "deepseek-flash",
    providerPriceVersion: "deepseek-reviewed-v3",
    providerInputCnyMicrosPerMillion: "2000000",
    providerCachedInputCnyMicrosPerMillion: "200000",
    providerOutputCnyMicrosPerMillion: "3000000",
    inputSgPerMillion: "10000",
    cachedInputSgPerMillion: "1000",
    outputSgPerMillion: "20000",
    sgRateScale: "1",
    maxIterations: 12,
    maxOutputTokens: 1024,
    taskBudgetSg: "100",
    dailyCallsLimit: 20,
    dailyTokensLimit: "100000",
    dailySgLimit: "1000",
    sgCnyMicrosPerUnit: "1000",
    createdBy: "risk-reviewer",
    reason: "reviewed Agent policy",
    createdAt: "2026-10-25T08:00:00Z",
  });
  vi.mocked(loadWalletAdminReaderTestMode).mockResolvedValue({
    enabled: false, version: 1, dailyCallsLimit: 1000, concurrentLimit: 3, maxOutputTokens: 4096,
    updatedBy: "system:bootstrap",
    reason: "Disabled by default", updatedAt: "2026-11-04T00:00:00Z",
  });
  vi.mocked(updateWalletAdminReaderTestMode).mockResolvedValue({
    enabled: true, version: 2, dailyCallsLimit: 2000, concurrentLimit: 3, maxOutputTokens: 4096,
    updatedBy: "risk-reviewer",
    reason: "启用 Reader 琳测试模式", updatedAt: "2026-11-04T01:00:00Z",
  });
  vi.mocked(loadWalletAdminAgentUsage).mockResolvedValue([
    {
      runId: "22345678-1234-4234-8234-123456789abc",
      operationId: "32345678-1234-4234-8234-123456789abc",
      actorUid: "managed-user",
      projectId: "article:42",
      model: "deepseek-flash",
      providerPriceVersion: "deepseek-reviewed-v3",
      state: "RESULT_UNKNOWN",
      inputTokens: null,
      cachedInputTokens: null,
      outputTokens: null,
      providerCostCnyMicros: null,
      goodnessChargedSg: null,
      goodnessRevenueCnyMicros: null,
      profitCnyMicros: null,
      providerRequestId: "",
      createdAt: "2026-10-25T08:00:00Z",
      updatedAt: "2026-10-25T08:01:00Z",
    },
  ]);
  vi.mocked(updateWalletAdminAgentPolicy).mockResolvedValue({
    version: "4",
    enabled: false,
    model: "deepseek-flash",
    providerPriceVersion: "deepseek-reviewed-v3",
    providerInputCnyMicrosPerMillion: "2000000",
    providerCachedInputCnyMicrosPerMillion: "200000",
    providerOutputCnyMicrosPerMillion: "3000000",
    inputSgPerMillion: "10000",
    cachedInputSgPerMillion: "1000",
    outputSgPerMillion: "20000",
    sgRateScale: "1",
    maxIterations: 12,
    maxOutputTokens: 1024,
    taskBudgetSg: "100",
    dailyCallsLimit: 20,
    dailyTokensLimit: "100000",
    dailySgLimit: "1000",
    sgCnyMicrosPerUnit: "1000",
    createdBy: "risk-reviewer",
    reason: "emergency disable",
    createdAt: "2026-10-25T08:02:00Z",
  });
  vi.mocked(beginIdentityStepUp).mockResolvedValue({
    challengeId: "challenge-1",
  });
  vi.mocked(completeIdentityStepUp).mockResolvedValue("proof-1");
  vi.mocked(reviewWalletAdminCase).mockResolvedValue({
    caseId: "12345678-1234-4234-8234-123456789abc",
    state: "UNDER_REVIEW",
    version: "2",
    createdAt: "2026-09-20T08:01:00Z",
  });
  vi.mocked(restrictWalletAdminCase).mockResolvedValue({
    caseId: "12345678-1234-4234-8234-123456789abc",
    holdId: "32345678-1234-4234-8234-123456789abc",
    lotId: "42345678-1234-4234-8234-123456789abc",
    quantity: "7",
    holdState: "ACTIVE",
    caseVersion: "3",
    holdVersion: "1",
    createdAt: "2026-09-20T08:02:00Z",
  });
  vi.mocked(assignWalletAdminReconciliation).mockResolvedValue({
    itemId: "92345678-1234-4234-8234-123456789abc",
    state: "ASSIGNED",
    version: "2",
    assignedTo: "risk-reviewer",
    resolution: "",
    evidenceReference: "",
    createdAt: "2026-09-20T08:02:00Z",
  });
  vi.mocked(resolveWalletAdminReconciliation).mockResolvedValue({
    itemId: "92345678-1234-4234-8234-123456789abc",
    state: "RESOLVED",
    version: "3",
    assignedTo: "risk-reviewer",
    resolution: "EVIDENCE_ACCEPTED",
    evidenceReference: "controlled://evidence/1",
    createdAt: "2026-09-20T08:03:00Z",
  });
  vi.mocked(recordWalletAdminCoverageSnapshot).mockResolvedValue({
    snapshotId: "52345678-1234-4234-8234-123456789abc",
    evidenceAsOf: "2026-09-20T08:00:00Z",
    availableCashFen: "100",
    approvedRequiredFen: "120",
    state: "SHORTFALL",
    shortfallFen: "20",
    methodologyReference: "controlled://methodology/v1",
    evidenceSha256: "a".repeat(64),
    evidenceReference: "controlled://statement/1",
    refundablePrincipalFen: "90",
    refundReservedFen: "20",
    approvedUnpaidRefundFen: "10",
    openDisputeExposureFen: "5",
    unresolvedPaymentFen: "0",
    alertState: "OPEN",
    createdBy: "risk-reviewer",
    reason: "日终核对",
    createdAt: "2026-09-20T08:01:00Z",
  });
});

function renderPricing(section = "agent", canConfigure = true) {
  return render(<MemoryRouter initialEntries={[`/admin?view=pricing&pricingSection=${section}`]}>
    <ToastProvider><ModelPricingView uid="risk-reviewer" canConfigure={canConfigure} /></ToastProvider>
  </MemoryRouter>);
}

it("keeps recharge and model pricing in its own admin view", async () => {
  renderPricing("recharge", false);
  expect(
    screen.getByRole("heading", { name: /模型与费率|pricing\.title/ }),
  ).toBeTruthy();
  expect(await screen.findByText("¥1000.00")).toBeTruthy();
  expect(screen.getByText("approved default")).toBeTruthy();
  expect(screen.queryByRole("switch", { name: "真实充值" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "琳对话" }));
  expect(await screen.findByText("琳的善功费用")).toBeTruthy();
  fireEvent.click(screen.getByText("DeepSeek 官方价格"));
  expect(await screen.findByText("¥8")).toBeTruthy();
  expect(screen.getByText("disabled")).toBeTruthy();

});

it("submits and adopts the authoritative recharge switch state", async () => {
  renderPricing("recharge");
  const policyPanel = within(
    document.getElementById("wallet-risk-policy") as HTMLElement,
  );
  const rechargeSwitch = await policyPanel.findByRole("switch", {
    name: "真实充值",
  });
  expect(rechargeSwitch.getAttribute("data-state")).toBe("unchecked");
  fireEvent.click(rechargeSwitch);
  fireEvent.change(policyPanel.getByLabelText("备注（选填）"), {
    target: { value: "enable reviewed recharge" },
  });
  fireEvent.click(policyPanel.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(updateWalletAdminPolicy).toHaveBeenCalledWith(
      "risk-reviewer",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      "7",
      "100000",
      "enable reviewed recharge",
      true,
    ),
  );
  await waitFor(() =>
    expect(rechargeSwitch.getAttribute("data-state")).toBe("checked"),
  );
});

it("submits a complete versioned Rin price with the existing policy permission", async () => {
  renderPricing("chat");
  await screen.findByText("琳的善功费用");
  const rinPanel = within(
    document.getElementById("wallet-risk-ai-price") as HTMLElement,
  );
  fireEvent.click(rinPanel.getByLabelText("开启琳聊天"));
  fireEvent.change(rinPanel.getByLabelText("每轮善功"), {
    target: { value: "2" },
  });
  fireEvent.change(rinPanel.getByLabelText("单轮上限"), {
    target: { value: "2" },
  });
  fireEvent.change(rinPanel.getByLabelText("单日善功上限"), {
    target: { value: "20" },
  });
  fireEvent.change(rinPanel.getByLabelText("备注（选填）"), {
    target: { value: "configured" },
  });
  fireEvent.click(rinPanel.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(updateWalletAdminAIPrice).toHaveBeenCalledWith(
      "risk-reviewer",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      expect.objectContaining({
        expectedVersion: "1",
        enabled: true,
        priceSg: "2",
        singleLimitSg: "2",
        dailyLimitSg: "20",
        dailyCallsLimit: 10,
        reason: "configured",
      }),
    ),
  );
});

it("renders exact Agent audit gaps and submits a complete emergency policy update", async () => {
  const usageView = renderPricing("usage");
  expect(await screen.findByText("结果待查证")).toBeTruthy();
  expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(3);
  usageView.unmount();
  renderPricing();
  const agentPanel = within(
    await screen
      .findByText("琳 Agent 定价与审计")
      .then(
        (title) => title.closest("#wallet-risk-agent-policy") as HTMLElement,
      ),
  );
  fireEvent.click(
    agentPanel.getByRole("switch", { name: /启用琳 Agent/ }),
  );
  fireEvent.change(agentPanel.getByLabelText("备注（选填）"), {
    target: { value: "emergency disable" },
  });
  fireEvent.click(agentPanel.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
      "risk-reviewer",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      expect.objectContaining({
        expectedVersion: "3",
        enabled: false,
        model: "deepseek-flash",
        reason: "emergency disable",
      }),
    ),
  );
});

it("saves an ordinary Agent update with an automatic audit summary", async () => {
  renderPricing();
  fireEvent.change(await screen.findByLabelText("单任务最大迭代"), { target: { value: "custom" } });
  fireEvent.change(screen.getByLabelText("单任务最大迭代（自定义）"), { target: { value: "25" } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
    "risk-reviewer", expect.any(String), expect.objectContaining({ maxIterations: 25, reason: "调整琳 Agent 设置" }),
  ));
});

it("creates a new immutable provider version when admin changes its rate", async () => {
  renderPricing();
  const panel = within(await screen.findByText("琳 Agent 定价与审计").then(title => title.closest("#wallet-risk-agent-policy") as HTMLElement));
  fireEvent.change(panel.getByLabelText("提供商输入价（人民币元／百万 token）"), { target: { value: "2.5" } });
  fireEvent.change(panel.getByLabelText("备注（选填）"), { target: { value: "更新供应商输入价" } });
  fireEvent.click(panel.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
    "risk-reviewer", expect.any(String), expect.objectContaining({
      providerPriceVersion: expect.stringMatching(/^deepseek-flash-cny-admin-/),
      providerInputCnyMicrosPerMillion: "2500000",
    }),
  ));
});

it("saves the Reader test switch through the admin API", async () => {
  renderPricing("reader");
  const panel = within(await screen.findByRole("heading", { name: "Reader 琳测试模式" }).then(title => title.closest("#wallet-risk-agent-policy") as HTMLElement));
  fireEvent.click(await panel.findByRole("switch", { name: "允许免登录试用，测试调用不扣善功" }));
  fireEvent.change(panel.getByLabelText("每天最多调用（1–10000）"), { target: { value: "2000" } });
  fireEvent.click(panel.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(updateWalletAdminReaderTestMode).toHaveBeenCalledWith(
    "risk-reviewer", 1, true, 2000, 3, 4096, "调整 Reader 琳测试模式",
  ));
  expect(await panel.findByText("测试模式已保存。")).toBeTruthy();
});

it("applies exact DeepSeek peak pricing without changing Agent budgets", async () => {
  vi.mocked(updateWalletAdminAgentPolicy).mockClear();
  renderPricing();
  const agentPanel = within(
    await screen
      .findByText("琳 Agent 定价与审计")
      .then(
        (title) => title.closest("#wallet-risk-agent-policy") as HTMLElement,
      ),
  );
  const multiplier = await agentPanel.findByLabelText("官方高峰价倍率");
  await waitFor(() => expect((multiplier as HTMLSelectElement).disabled).toBe(false));
  fireEvent.change(multiplier, { target: { value: "15" } });
  fireEvent.click(agentPanel.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
      "risk-reviewer",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      expect.objectContaining({
        providerPriceVersion: "deepseek-flash-cny-peak-20261030",
        providerInputCnyMicrosPerMillion: "2000000",
        providerCachedInputCnyMicrosPerMillion: "40000",
        providerOutputCnyMicrosPerMillion: "8000000",
        inputSgPerMillion: "3000000",
        cachedInputSgPerMillion: "60000",
        outputSgPerMillion: "12000000",
        sgRateScale: "100000",
        taskBudgetSg: "100",
        dailySgLimit: "1000",
        reason: "按官方高峰价 × 1.5 调整定价",
      }),
    ),
  );
});

it("turns the disabled bootstrap into a reviewed, saveable Agent policy", async () => {
  vi.mocked(loadWalletAdminAgentPolicy).mockResolvedValue({
    version: "1",
    enabled: false,
    model: "deepseek-flash",
    providerPriceVersion: "disabled-bootstrap",
    providerInputCnyMicrosPerMillion: "0",
    providerCachedInputCnyMicrosPerMillion: "0",
    providerOutputCnyMicrosPerMillion: "0",
    inputSgPerMillion: "0",
    cachedInputSgPerMillion: "0",
    outputSgPerMillion: "0",
    sgRateScale: "1",
    maxIterations: 1,
    maxOutputTokens: 1,
    taskBudgetSg: "1",
    dailyCallsLimit: 1,
    dailyTokensLimit: "1",
    dailySgLimit: "1",
    sgCnyMicrosPerUnit: "0",
    createdBy: "system:bootstrap",
    reason: "Disabled bootstrap policy",
    createdAt: "2026-10-25T08:00:00Z",
  });
  vi.mocked(updateWalletAdminAgentPolicy).mockImplementation(
    async (_uid, _key, input) => ({
      version: "2",
      ...input,
      createdBy: "risk-reviewer",
      createdAt: "2026-10-29T03:00:00Z",
    }),
  );

  renderPricing();
  const agentPanel = within(
    await screen
      .findByText("琳 Agent 定价与审计")
      .then(
        (title) => title.closest("#wallet-risk-agent-policy") as HTMLElement,
      ),
  );
  expect(
    (agentPanel.getByLabelText("提供商价格版本") as HTMLInputElement).value,
  ).toBe("deepseek-flash-cny-peak-20261030");
  fireEvent.click(
    agentPanel.getByRole("switch", { name: /启用琳 Agent/ }),
  );
  expect(
    (agentPanel.getByLabelText("备注（选填）") as HTMLInputElement).value,
  ).toBe("启用 Agent");
  fireEvent.click(agentPanel.getByRole("button", { name: "保存" }));

  await waitFor(() =>
    expect(updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
      "risk-reviewer",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      expect.objectContaining({
        expectedVersion: "1",
        enabled: true,
        providerPriceVersion: "deepseek-flash-cny-peak-20261030",
        providerInputCnyMicrosPerMillion: "2000000",
        providerCachedInputCnyMicrosPerMillion: "40000",
        providerOutputCnyMicrosPerMillion: "8000000",
        inputSgPerMillion: "3000000",
        cachedInputSgPerMillion: "60000",
        outputSgPerMillion: "12000000",
        sgRateScale: "100000",
        maxIterations: 24,
        maxOutputTokens: 1024,
        taskBudgetSg: "10",
        dailyCallsLimit: 200,
        dailyTokensLimit: "2000000",
        dailySgLimit: "100",
        sgCnyMicrosPerUnit: "100000",
        reason: "启用 Agent",
      }),
    ),
  );
  expect(await agentPanel.findByText("已保存。")).toBeTruthy();
});

it("records an exact coverage snapshot behind step-up verification", async () => {
  render(
    <WalletRiskView
      uid="risk-reviewer"
      canReview={false}
      canRestrict={false}
      canReconcile={false}
      canCoverage
    />,
  );
  fireEvent.click(screen.getByRole("tab", { name: /资金覆盖|risk\.coverage/ }));
  fireEvent.change(screen.getByLabelText(/证据时间|adminRisk\.evidenceTime/), {
    target: { value: "2026-09-20T16:00" },
  });
  fireEvent.change(
    screen.getByLabelText(/可用资金（分）|现金（分）|adminRisk\.availableFen/),
    { target: { value: "100" } },
  );
  fireEvent.change(
    screen.getByLabelText(/核准目标（分）|目标（分）|adminRisk\.targetFen/),
    { target: { value: "120" } },
  );
  fireEvent.change(screen.getByLabelText(/口径编号|adminRisk\.methodology/), {
    target: { value: "controlled://methodology/v1" },
  });
  fireEvent.change(
    screen.getByLabelText(/证据 SHA-256|adminRisk\.evidenceHash/),
    { target: { value: "a".repeat(64) } },
  );
  fireEvent.change(screen.getByLabelText(/证据编号|risk\.evidenceReference/), {
    target: { value: "controlled://statement/1" },
  });
  fireEvent.change(
    screen.getByLabelText(/快照理由|adminRisk\.coverageReason/),
    { target: { value: "日终核对" } },
  );
  fireEvent.click(
    screen.getByRole("button", { name: /记录快照|adminRisk\.recordCoverage/ }),
  );
  await waitFor(() =>
    expect(beginIdentityStepUp).toHaveBeenCalledWith(
      "wallet_coverage_record",
      expect.stringMatching(/^wallet:v1:[0-9a-f]{64}$/),
    ),
  );
  fireEvent.change(screen.getByLabelText(/六位验证码|risk\.code/), {
    target: { value: "123456" },
  });
  fireEvent.click(screen.getByRole("button", { name: /确认|risk\.confirm/ }));
  await waitFor(() =>
    expect(recordWalletAdminCoverageSnapshot).toHaveBeenCalledWith(
      "risk-reviewer",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      expect.objectContaining({
        available_cash_fen: "100",
        approved_required_fen: "120",
      }),
      "proof-1",
    ),
  );
});

it("binds case review to the current account, case, version and SMS proof", async () => {
  render(
    <WalletRiskView
      uid="risk-reviewer"
      canReview
      canRestrict={false}
      canReconcile={false}
      canCoverage={false}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "处理" }));
  fireEvent.change(screen.getByLabelText("处理理由"), {
    target: { value: "核对渠道证据" },
  });
  fireEvent.click(screen.getByRole("button", { name: "开始审核" }));
  await waitFor(() =>
    expect(beginIdentityStepUp).toHaveBeenCalledWith(
      "wallet_case_review",
      expect.stringMatching(/^wallet:v1:[0-9a-f]{64}$/),
    ),
  );
  fireEvent.change(screen.getByLabelText("六位验证码"), {
    target: { value: "123456" },
  });
  fireEvent.click(screen.getByRole("button", { name: "确认" }));
  await waitFor(() =>
    expect(reviewWalletAdminCase).toHaveBeenCalledWith(
      "risk-reviewer",
      "12345678-1234-4234-8234-123456789abc",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      "start_review",
      "1",
      "核对渠道证据",
      "proof-1",
    ),
  );
});

it("shows exact read-only case amounts", async () => {
  render(
    <WalletRiskView
      uid="risk-reviewer"
      canReview={false}
      canRestrict={false}
      canReconcile={false}
      canCoverage={false}
    />,
  );
  await waitFor(() =>
    expect(loadWalletAdminCases).toHaveBeenCalledWith("open", ""),
  );
  expect(screen.getByText("¥90071992547410.00")).toBeTruthy();
  expect(screen.getByText("渠道强退待核对")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /结案|resolve/i })).toBeNull();
  expect(await screen.findAllByText("¥10.00")).toHaveLength(2);
});

it("shows signed reconciliation totals without a write action", async () => {
  vi.mocked(loadWalletAdminReconciliations).mockResolvedValue([
    {
      runId: "32345678-1234-4234-8234-123456789abc",
      billDate: "2026-09-20",
      billType: "refund",
      state: "DIFFERENCES",
      grossFen: "-1000",
      feeFen: "-6",
      netFen: "-994",
      differenceCount: "1",
      createdAt: "2026-09-20T08:00:00Z",
      completedAt: "2026-09-20T08:01:00Z",
    },
  ]);
  render(
    <WalletRiskView
      uid="risk-reviewer"
      canReview={false}
      canRestrict={false}
      canReconcile={false}
      canCoverage={false}
    />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "渠道对账" }));
  expect(await screen.findByText("−¥9.94")).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: /处理差异|resolve/i }),
  ).toBeNull();
});

it("claims a difference with a versioned, step-up-bound command", async () => {
  const runId = "32345678-1234-4234-8234-123456789abc";
  const itemId = "92345678-1234-4234-8234-123456789abc";
  vi.mocked(loadWalletAdminReconciliations).mockResolvedValue([
    {
      runId,
      billDate: "2026-09-20",
      billType: "trade",
      state: "DIFFERENCES",
      grossFen: "1000",
      feeFen: "6",
      netFen: "994",
      differenceCount: "1",
      createdAt: "2026-09-20T08:00:00Z",
      completedAt: "2026-09-20T08:01:00Z",
    },
  ]);
  vi.mocked(loadWalletAdminReconciliationItems).mockResolvedValue([
    {
      itemId,
      differenceKey: "payment:x",
      code: "AMOUNT_MISMATCH",
      operationId: "",
      caseId: "",
      expectedFen: "1000",
      actualFen: "994",
      state: "OPEN",
      version: "1",
      assignedTo: "",
      resolution: "",
      evidenceReference: "",
      createdAt: "2026-09-20T08:00:00Z",
      updatedAt: "2026-09-20T08:00:00Z",
    },
  ]);
  render(
    <WalletRiskView
      uid="risk-reviewer"
      canReview={false}
      canRestrict={false}
      canReconcile
      canCoverage={false}
    />,
  );
  fireEvent.click(screen.getByRole("tab", { name: "渠道对账" }));
  fireEvent.click(await screen.findByRole("button", { name: "查看" }));
  fireEvent.change(await screen.findByPlaceholderText("处理理由"), {
    target: { value: "核对差异" },
  });
  fireEvent.click(screen.getByRole("button", { name: "领取" }));
  await waitFor(() =>
    expect(beginIdentityStepUp).toHaveBeenCalledWith(
      "wallet_reconciliation_assign",
      expect.stringMatching(/^wallet:v1:[0-9a-f]{64}$/),
    ),
  );
  fireEvent.change(screen.getByLabelText("六位验证码"), {
    target: { value: "123456" },
  });
  fireEvent.click(screen.getByRole("button", { name: "确认" }));
  await waitFor(() =>
    expect(assignWalletAdminReconciliation).toHaveBeenCalledWith(
      "risk-reviewer",
      itemId,
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      "1",
      "risk-reviewer",
      "核对差异",
      "proof-1",
    ),
  );
});

it("restricts only a selected source lot in integer Shangong units", async () => {
  vi.mocked(loadWalletAdminCases).mockResolvedValue({
    items: [
      {
        caseId: "12345678-1234-4234-8234-123456789abc",
        kind: "dispute",
        state: "UNDER_REVIEW",
        version: "2",
        subjectUid: "synthetic-user",
        paymentOperationId: "22345678-1234-4234-8234-123456789abc",
        adjustmentCount: "1",
        amountFen: "700",
        reviewDueAt: "2026-09-21T08:00:00Z",
        reason: "渠道争议",
        resolution: "",
        createdAt: "2026-09-20T08:00:00Z",
      },
    ],
    nextCursor: "",
  });
  vi.mocked(loadWalletAdminCaseSources).mockResolvedValue({
    sources: [
      {
        lotId: "42345678-1234-4234-8234-123456789abc",
        ownerUid: "author",
        unit: "SG_BOUND",
        kind: "tip",
        issued: "10",
        remaining: "7",
        reserved: "0",
        restricted: "0",
        available: "7",
        version: "2",
      },
    ],
    restrictions: [],
    appeals: [],
  });
  render(
    <WalletRiskView
      uid="risk-reviewer"
      canReview={false}
      canRestrict
      canReconcile={false}
      canCoverage={false}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "处理" }));
  fireEvent.change(screen.getByLabelText("处理理由"), {
    target: { value: "争议来源" },
  });
  fireEvent.change(await screen.findByLabelText("数量"), {
    target: { value: "7" },
  });
  expect(screen.getByText("SG_BOUND · 7")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "限制" }));
  await waitFor(() =>
    expect(beginIdentityStepUp).toHaveBeenCalledWith(
      "wallet_case_restrict",
      expect.stringMatching(/^wallet:v1:[0-9a-f]{64}$/),
    ),
  );
  fireEvent.change(screen.getByLabelText("六位验证码"), {
    target: { value: "123456" },
  });
  fireEvent.click(screen.getByRole("button", { name: "确认" }));
  await waitFor(() =>
    expect(restrictWalletAdminCase).toHaveBeenCalledWith(
      "risk-reviewer",
      "12345678-1234-4234-8234-123456789abc",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
      "42345678-1234-4234-8234-123456789abc",
      "7",
      "2",
      "争议来源",
      "proof-1",
    ),
  );
});
