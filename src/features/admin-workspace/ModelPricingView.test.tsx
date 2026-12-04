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

beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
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
  vi.mocked(api.loadWalletAdminDeepSeekPrice).mockRejectedValue(
    new Error("Unavailable fixture"),
  );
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
