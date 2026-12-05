import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { ToastProvider } from "components/ui";
import { ensureLocaleNamespaces } from "@/i18n";
import * as api from "@/services/domains/walletAdmin";
import { ModelPricingView } from "./ModelPricingView";

vi.mock("@/services/domains/walletAdmin", async (original) => ({
  ...(await original<typeof import("@/services/domains/walletAdmin")>()),
  loadWalletAdminPolicy: vi.fn(),
  loadWalletAdminAIPrice: vi.fn(),
  loadWalletAdminDeepSeekPrice: vi.fn(),
  loadWalletAdminAgentPolicy: vi.fn(),
  loadWalletAdminReaderTestMode: vi.fn(),
  loadWalletAdminAgentUsage: vi.fn(),
  updateWalletAdminAgentPolicy: vi.fn(),
  updateWalletAdminPolicy: vi.fn(),
  updateWalletAdminAIPrice: vi.fn(),
}));

const agent: api.WalletAdminAgentPolicy = {
  version: "3",
  enabled: true,
  model: "deepseek-flash",
  providerPriceVersion: "reviewed-v3",
  providerInputCnyMicrosPerMillion: "2000000",
  providerCachedInputCnyMicrosPerMillion: "40000",
  providerOutputCnyMicrosPerMillion: "8000000",
  inputSgPerMillion: "3000000",
  cachedInputSgPerMillion: "60000",
  outputSgPerMillion: "12000000",
  sgRateScale: "100000",
  maxIterations: 24,
  maxOutputTokens: 4096,
  taskBudgetSg: "50",
  dailyCallsLimit: 200,
  dailyTokensLimit: "2000000",
  dailySgLimit: "100",
  sgCnyMicrosPerUnit: "100000",
  createdBy: "synthetic-admin",
  reason: "Synthetic fixture",
  createdAt: "2026-01-01T00:00:00Z",
};

const officialPeak: api.WalletAdminDeepSeekPrice = {
  currency: "CNY",
  priceUnit: "yuan_per_million_tokens",
  stale: false,
  status: "unchanged",
  latestPrices: {
    input_cache_hit_peak: "0.04",
    input_cache_miss_peak: "2",
    output_peak: "8",
    input_cache_hit_off_peak: "0.02",
    input_cache_miss_off_peak: "1",
    output_off_peak: "4",
  },
  previousPrices: null,
  checkedAt: agent.createdAt,
  lastAttemptAt: agent.createdAt,
  changedAt: null,
  errorCode: null,
};

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  await ensureLocaleNamespaces("zh-CN", ["admin"]);
  vi.mocked(api.loadWalletAdminAgentPolicy).mockResolvedValue(agent);
  vi.mocked(api.loadWalletAdminAgentUsage).mockResolvedValue([]);
  vi.mocked(api.loadWalletAdminAIPrice).mockResolvedValue({
    version: "1",
    enabled: true,
    priceSg: "0",
    singleLimitSg: "0",
    dailyLimitSg: "0",
    dailyCallsLimit: 100,
    createdBy: "synthetic-admin",
    reason: "Fixture",
    createdAt: agent.createdAt,
  });
  vi.mocked(api.loadWalletAdminDeepSeekPrice).mockResolvedValue(officialPeak);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(section = "agent") {
  return render(
    <MemoryRouter
      initialEntries={[`/admin?view=pricing&pricingSection=${section}`]}
    >
      <ToastProvider>
        <ModelPricingView uid="synthetic-admin" canConfigure />
      </ToastProvider>
    </MemoryRouter>,
  );
}

it("switches peak multipliers only within 1.0–1.9 and saves the exact new rates", async () => {
  vi.mocked(api.updateWalletAdminAgentPolicy).mockResolvedValue({
    ...agent,
    version: "4",
    inputSgPerMillion: "2400000",
    cachedInputSgPerMillion: "48000",
    outputSgPerMillion: "9600000",
  });
  open();
  const selector = await screen.findByLabelText("官方高峰价倍率");
  await waitFor(() =>
    expect((selector as HTMLSelectElement).disabled).toBe(false),
  );
  expect(
    Array.from((selector as HTMLSelectElement).options)
      .filter((option) => !option.disabled)
      .map((option) => option.text),
  ).toEqual([
    "1.0×",
    "1.1×",
    "1.2×",
    "1.3×",
    "1.4×",
    "1.5×",
    "1.6×",
    "1.7×",
    "1.8×",
    "1.9×",
  ]);
  fireEvent.change(selector, { target: { value: "12" } });
  expect(screen.getByLabelText("单价（元／百万 token）").textContent).toContain(
    "¥2.4",
  );
  expect(screen.getByLabelText("单价（元／百万 token）").textContent).toContain(
    "¥0.048",
  );
  expect(screen.getByText("已生效：1.5×")).toBeTruthy();
  expect(api.updateWalletAdminAgentPolicy).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(api.updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
      "synthetic-admin",
      expect.any(String),
      expect.objectContaining({
        inputSgPerMillion: "2400000",
        cachedInputSgPerMillion: "48000",
        outputSgPerMillion: "9600000",
        maxIterations: 24,
        taskBudgetSg: "50",
        reason: "按官方高峰价 × 1.2 调整定价",
      }),
    ),
  );
  expect(await screen.findByText("已生效：1.2×")).toBeTruthy();
});

it("keeps the last selected multiplier through save and allows returning to the stored one", async () => {
  vi.mocked(api.updateWalletAdminAgentPolicy).mockResolvedValue({
    ...agent,
    version: "4",
    inputSgPerMillion: "2200000",
    cachedInputSgPerMillion: "44000",
    outputSgPerMillion: "8800000",
  });
  open();
  const selector = await screen.findByLabelText("官方高峰价倍率");
  await waitFor(() =>
    expect((selector as HTMLSelectElement).disabled).toBe(false),
  );
  fireEvent.change(selector, { target: { value: "10" } });
  fireEvent.change(selector, { target: { value: "19" } });
  fireEvent.change(selector, { target: { value: "11" } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(api.updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
      "synthetic-admin",
      expect.any(String),
      expect.objectContaining({
        inputSgPerMillion: "2200000",
        cachedInputSgPerMillion: "44000",
        outputSgPerMillion: "8800000",
        reason: "按官方高峰价 × 1.1 调整定价",
      }),
    ),
  );
  fireEvent.change(selector, { target: { value: "18" } });
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(
    (screen.getByLabelText("官方高峰价倍率") as HTMLSelectElement).value,
  ).toBe("11");
});

it("does not apply a stale or unavailable official price snapshot", async () => {
  vi.mocked(api.loadWalletAdminDeepSeekPrice).mockResolvedValue({
    ...officialPeak,
    stale: true,
  });
  open();
  const selector = await screen.findByLabelText("官方高峰价倍率");
  expect(
    await screen.findByText("官方价格暂不可用，现有费率不变。"),
  ).toBeTruthy();
  expect((selector as HTMLSelectElement).disabled).toBe(true);
  expect(
    (
      screen.getByLabelText(
        "用户输入价（人民币元／百万 token）",
      ) as HTMLInputElement
    ).value,
  ).toBe("3");
  expect(api.updateWalletAdminAgentPolicy).not.toHaveBeenCalled();
});

it("loads only the selected task, saves without a mandatory note, and preserves exact prices", async () => {
  vi.mocked(api.updateWalletAdminAgentPolicy).mockResolvedValue({
    ...agent,
    version: "4",
    maxIterations: 96,
  });
  open();
  const iterations = await screen.findByLabelText("单任务最大迭代");
  expect(api.loadWalletAdminPolicy).not.toHaveBeenCalled();
  expect(api.loadWalletAdminReaderTestMode).not.toHaveBeenCalled();
  expect(api.loadWalletAdminAgentUsage).not.toHaveBeenCalled();
  expect(
    (screen.getByRole("button", { name: "保存" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.change(iterations, { target: { value: "96" } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(api.updateWalletAdminAgentPolicy).toHaveBeenCalledOnce(),
  );
  const input = vi.mocked(api.updateWalletAdminAgentPolicy).mock.calls[0][2];
  expect(input).toMatchObject({
    expectedVersion: "3",
    maxIterations: 96,
    enabled: true,
    inputSgPerMillion: agent.inputSgPerMillion,
    cachedInputSgPerMillion: agent.cachedInputSgPerMillion,
    outputSgPerMillion: agent.outputSgPerMillion,
    sgRateScale: agent.sgRateScale,
    providerPriceVersion: agent.providerPriceVersion,
    reason: "调整琳 Agent 设置",
  });
  await waitFor(() =>
    expect(
      document.querySelector(".admin-settings-feedback")?.textContent,
    ).toMatch(/^已保存/),
  );
});

it("offers bounded quota presets and preserves a loaded custom output limit", async () => {
  vi.mocked(api.loadWalletAdminAgentPolicy).mockResolvedValue({
    ...agent,
    maxOutputTokens: 214096,
  });
  vi.mocked(api.updateWalletAdminAgentPolicy).mockResolvedValue({
    ...agent,
    version: "4",
    maxIterations: 96,
    maxOutputTokens: 214096,
  });
  open();
  const iterations = await screen.findByRole("combobox", {
    name: "单任务最大迭代",
  });
  expect(
    Array.from((iterations as HTMLSelectElement).options).map(
      (option) => option.value,
    ),
  ).toEqual(["24", "48", "64", "96", "128", "custom"]);
  expect(
    (
      screen.getByLabelText(
        "单回合最大输出 token（最高 393216）（自定义）",
      ) as HTMLInputElement
    ).value,
  ).toBe("214096");
  fireEvent.change(iterations, { target: { value: "96" } });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(api.updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
      "synthetic-admin",
      expect.any(String),
      expect.objectContaining({ maxIterations: 96, maxOutputTokens: 214096 }),
    ),
  );
});

it("explains an unsupported custom iteration count at the field before a request and resets on cancel", async () => {
  open();
  fireEvent.change(await screen.findByLabelText("单任务最大迭代"), {
    target: { value: "custom" },
  });
  const custom = screen.getByLabelText("单任务最大迭代（自定义）");
  fireEvent.change(custom, { target: { value: "256" } });
  expect(await screen.findByText("请输入 1–128 的整数。")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  expect(api.updateWalletAdminAgentPolicy).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(custom);
  expect((custom as HTMLInputElement).value).toBe("256");
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(
    (screen.getByLabelText("单任务最大迭代") as HTMLSelectElement).value,
  ).toBe("24");
  expect(screen.queryByLabelText("单任务最大迭代（自定义）")).toBeNull();
  expect(screen.queryByText("请输入 1–128 的整数。")).toBeNull();
});

it("keeps a task budget draft until its daily budget is corrected", async () => {
  vi.mocked(api.updateWalletAdminAgentPolicy).mockResolvedValue({
    ...agent,
    version: "4",
    taskBudgetSg: "500",
    dailySgLimit: "1000",
  });
  open();
  fireEvent.change(await screen.findByLabelText("单任务善功预算"), {
    target: { value: "500" },
  });
  expect(
    await screen.findByText("单日善功上限不能低于单任务预算。"),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  expect(api.updateWalletAdminAgentPolicy).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("单日善功上限"), {
    target: { value: "1000" },
  });
  expect(screen.queryByText("单日善功上限不能低于单任务预算。")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(api.updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
      "synthetic-admin",
      expect.any(String),
      expect.objectContaining({ taskBudgetSg: "500", dailySgLimit: "1000" }),
    ),
  );
});

it("accepts and normalizes a valid custom number without changing the other quotas", async () => {
  vi.mocked(api.updateWalletAdminAgentPolicy).mockResolvedValue({
    ...agent,
    version: "4",
    maxIterations: 25,
  });
  open();
  fireEvent.change(await screen.findByLabelText("单任务最大迭代"), {
    target: { value: "custom" },
  });
  fireEvent.change(screen.getByLabelText("单任务最大迭代（自定义）"), {
    target: { value: " 025 " },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(api.updateWalletAdminAgentPolicy).toHaveBeenCalledWith(
      "synthetic-admin",
      expect.any(String),
      expect.objectContaining({
        maxIterations: 25,
        dailyCallsLimit: 200,
        taskBudgetSg: "50",
        dailySgLimit: "100",
      }),
    ),
  );
});

it("rejects a daily token cap below the selected output limit", async () => {
  open();
  fireEvent.change(await screen.findByLabelText("单日 token 上限"), {
    target: { value: "custom" },
  });
  fireEvent.change(screen.getByLabelText("单日 token 上限（自定义）"), {
    target: { value: "1024" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  expect(
    await screen.findByText("单日 token 上限不能低于单回合输出上限。"),
  ).toBeTruthy();
  expect(api.updateWalletAdminAgentPolicy).not.toHaveBeenCalled();
});

it("explains a cached price above the input price and opens the affected price section", async () => {
  open();
  fireEvent.change(
    await screen.findByLabelText("用户缓存输入价（人民币元／百万 token）"),
    { target: { value: "5" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  expect(await screen.findByText("缓存输入价不能高于输入价。")).toBeTruthy();
  expect(api.updateWalletAdminAgentPolicy).not.toHaveBeenCalled();
  const input = screen.getByLabelText("用户缓存输入价（人民币元／百万 token）");
  expect(document.activeElement).toBe(input);
  expect(input.closest("details")?.open).toBe(true);
});

it("keeps a failed draft and reuses its command key when retrying an unconfirmed save", async () => {
  vi.mocked(api.updateWalletAdminAgentPolicy).mockRejectedValue(
    new Error("Network interrupted"),
  );
  open();
  fireEvent.change(await screen.findByLabelText("单任务最大迭代"), {
    target: { value: "96" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
  expect(
    (screen.getByLabelText("单任务最大迭代") as HTMLInputElement).value,
  ).toBe("96");
  expect(api.loadWalletAdminAgentPolicy).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(api.updateWalletAdminAgentPolicy).toHaveBeenCalledTimes(2),
  );
  const calls = vi.mocked(api.updateWalletAdminAgentPolicy).mock.calls;
  expect(calls[0][1]).toBe(calls[1][1]);
});

it("protects a changed form when switching sections and allows cancelling it", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  open();
  fireEvent.change(await screen.findByLabelText("单任务最大迭代"), {
    target: { value: "96" },
  });
  fireEvent.click(screen.getByRole("button", { name: "琳对话" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(api.loadWalletAdminAIPrice).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(
    (screen.getByLabelText("单任务最大迭代") as HTMLInputElement).value,
  ).toBe("24");
  fireEvent.click(screen.getByRole("button", { name: "琳对话" }));
  await waitFor(() =>
    expect(api.loadWalletAdminAIPrice).toHaveBeenCalledOnce(),
  );
});

it("does not replace a draft on version conflict", async () => {
  vi.mocked(api.updateWalletAdminAgentPolicy).mockRejectedValue(
    new api.WalletAdminError("VERSION_CONFLICT"),
  );
  open();
  fireEvent.change(await screen.findByLabelText("单任务最大迭代"), {
    target: { value: "96" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "修改已保留",
  );
  expect(
    (screen.getByLabelText("单任务最大迭代") as HTMLInputElement).value,
  ).toBe("96");
  expect(api.loadWalletAdminAgentPolicy).toHaveBeenCalledOnce();
});
