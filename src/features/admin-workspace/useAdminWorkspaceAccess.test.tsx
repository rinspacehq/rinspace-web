import { act, renderHook, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getCurrentUser } from "@/services/profile";
import { loadCurrentUserInfo } from "@/services/domains/identity";
import { loadAdminWorkspaceCapabilities } from "@/services/domains/operations";
import { loadWalletAdminCapabilities } from "@/services/domains/walletAdmin";
import { useAdminWorkspaceAccess } from "./useAdminWorkspaceAccess";

vi.mock("@/services/profile", () => ({
  getCurrentUser: vi.fn(),
  normalizePhone: vi.fn(),
  sha256Hex: vi.fn(),
}));
vi.mock("@/services/domains/identity", () => ({
  loadCurrentUserInfo: vi.fn(),
}));
vi.mock("@/services/domains/operations", () => ({
  loadAdminWorkspaceCapabilities: vi.fn(),
}));
vi.mock("@/services/domains/walletAdmin", () => ({
  loadWalletAdminCapabilities: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(loadCurrentUserInfo).mockResolvedValue({ role_id: 2 } as Awaited<
    ReturnType<typeof loadCurrentUserInfo>
  >);
  vi.mocked(loadAdminWorkspaceCapabilities).mockResolvedValue({
    views: { home: true, content: true, review: false, system: false },
    systemSections: {
      overview: false,
      events: false,
      publishing: false,
      consistency: false,
      records: false,
    },
    capabilities: {},
    features: {
      moderationCasesV2: false,
      reportFeedback: false,
      systemOperations: false,
      controlCommands: false,
    },
  });
  vi.mocked(loadWalletAdminCapabilities).mockRejectedValue(
    new Error("No wallet permissions"),
  );
});
afterEach(cleanup);

it("updates access after a normal login and logout without reloading the page", async () => {
  vi.mocked(getCurrentUser).mockResolvedValue(null);
  const { result } = renderHook(useAdminWorkspaceAccess);
  await waitFor(() => expect(result.current.kind).toBe("denied"));
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "synthetic-admin" });
  act(() => {
    window.dispatchEvent(new Event("rinspace-session-changed"));
  });
  await waitFor(() => expect(result.current.kind).toBe("ready"));
  if (result.current.kind === "ready")
    expect(result.current.access.allowedViews).toEqual(["home", "content"]);
  vi.mocked(getCurrentUser).mockResolvedValue(null);
  act(() => {
    window.dispatchEvent(new Event("rinspace-session-changed"));
  });
  await waitFor(() => expect(result.current.kind).toBe("denied"));
});

it("ignores an older permissions response after logout", async () => {
  let finish!: (
    value: Awaited<ReturnType<typeof loadAdminWorkspaceCapabilities>>,
  ) => void;
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "synthetic-admin" });
  const capabilities = await vi.mocked(loadAdminWorkspaceCapabilities)();
  vi.mocked(loadAdminWorkspaceCapabilities).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { result } = renderHook(useAdminWorkspaceAccess);
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  vi.mocked(getCurrentUser).mockResolvedValue(null);
  act(() => {
    window.dispatchEvent(new Event("rinspace-session-changed"));
  });
  await waitFor(() => expect(result.current.kind).toBe("denied"));
  await act(async () => {
    finish(capabilities);
  });
  expect(result.current.kind).toBe("denied");
});
