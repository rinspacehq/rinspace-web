import { StrictMode } from "react";
import { cleanup, fireEvent, render, waitFor, screen } from "@testing-library/react";
import { beforeEach, afterEach, expect, test, vi } from "vitest";
import { requestJson, ServiceError } from "@/services/httpClient";
import { getCurrentAuthUser } from "@/services/phoneAuth";
import { navigateToOnlineEditorPath } from "@/utils/onlineEditor";
import DirectWriting from "./DirectWriting";

vi.mock("@/services/httpClient", async () => ({
  ...(await vi.importActual<typeof import("@/services/httpClient")>(
    "@/services/httpClient",
  )),
  requestJson: vi.fn(),
}));
vi.mock("@/services/phoneAuth", () => ({ getCurrentAuthUser: vi.fn() }));
vi.mock("@/utils/onlineEditor", async () => ({
  ...(await vi.importActual<typeof import("@/utils/onlineEditor")>(
    "@/utils/onlineEditor",
  )),
  navigateToOnlineEditorPath: vi.fn(),
}));
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "");
  vi.mocked(getCurrentAuthUser).mockResolvedValue({ id: "writer" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function currentIllustration() {
  return screen.getByRole("status").querySelector("img")?.getAttribute("src");
}

test.each([
  ["blog", "article", "latex"],
  ["latex-book", "book", "latex"],
  ["typst-blog", "article", "typst"],
  ["typst-book", "book", "typst"],
  ["markdown-blog", "article", "markdown"],
  ["markdown-book", "book", "markdown"],
] as const)(
  "starts %s in the online editor without publication",
  async (mode, kind, sourceFormat) => {
    const owner = kind === "article" ? "a" : "b";
    vi.mocked(requestJson)
      .mockRejectedValueOnce(new ServiceError("not_found", 404, null))
      .mockResolvedValueOnce({
        enabled: true,
        kinds: [kind],
        sourceFormats: [sourceFormat],
      })
      .mockResolvedValueOnce({
        operationId: "op-3",
        contentId: "123",
        kind,
        sourceFormat,
        state: "ready",
        retryable: false,
        openIntent: { mode: "managed", owner, repository: "123", ref: "main" },
      });
    render(
      <StrictMode>
        <DirectWriting mode={mode} actor="writer" onClose={vi.fn()} />
      </StrictMode>,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    const wish = screen.getByRole("status");
    expect(currentIllustration()).toMatch(/assets\/rin-praying\/a1\.webp$/);
    expect(wish.textContent).toMatch(/少女祈祷中|Rin is praying|prayer/);
    expect(wish.textContent).toContain("Now Loading");
    await waitFor(() =>
      expect(navigateToOnlineEditorPath).toHaveBeenCalledTimes(1),
    );
    const path = new URL(
      vi.mocked(navigateToOnlineEditorPath).mock.calls[0][0],
      "https://example.test",
    );
    expect(path.pathname).toBe("/editor/");
    expect(path.searchParams.get("owner")).toBe(owner);
    expect(path.searchParams.get("repository")).toBe("123");
    expect(path.searchParams.get("file")).toBe(
      mode === "markdown-book" ? "/chapters/chapter-01.md" : null,
    );
    const writes = vi
      .mocked(requestJson)
      .mock.calls.filter(
        ([, params]) => params?.method === "POST" || params?.method === "PUT",
      );
    expect(writes.map(([url]) => url)).toEqual([
      "editor/v1/project-creations/recover",
      "editor/v1/project-creations",
    ]);
    expect(writes[1][1]).toMatchObject({
      method: "POST",
      body: {
        kind,
        sourceFormat,
        title: "",
        visibility: "private",
        publicationStatus: "draft",
      },
    });
  },
);

test("rotates the three Rin illustrations once per opening, even in Strict Mode", () => {
  vi.mocked(getCurrentAuthUser).mockImplementation(() => new Promise(() => {}));
  for (const [mode, name] of [
    ["blog", "a1"],
    ["markdown-book", "a2"],
    ["typst-blog", "a3"],
    ["latex-book", "a1"],
  ] as const) {
    const scene = () => (
      <StrictMode>
        <DirectWriting mode={mode} actor="writer" onClose={vi.fn()} />
      </StrictMode>
    );
    const view = render(scene());
    expect(screen.getByRole("status").querySelectorAll("img")).toHaveLength(1);
    const src = currentIllustration();
    expect(src?.endsWith(`/assets/rin-praying/${name}.webp`)).toBe(true);
    view.rerender(scene());
    expect(currentIllustration()).toBe(src);
    view.unmount();
  }
});

test("a blocked illustration preference never prevents draft creation", async () => {
  vi.stubGlobal("localStorage", {
    getItem: () => { throw new DOMException("Blocked", "SecurityError"); },
    setItem: () => { throw new DOMException("Blocked", "SecurityError"); },
  });
  vi.mocked(getCurrentAuthUser).mockImplementation(() => new Promise(() => {}));
  render(<DirectWriting mode="markdown-blog" actor="writer" onClose={vi.fn()} />);
  expect(currentIllustration()).toMatch(/assets\/rin-praying\/a1\.webp$/);
  await waitFor(() => expect(getCurrentAuthUser).toHaveBeenCalled());
  expect(screen.queryByRole("alert")).toBeNull();
});

test("restores the creation controls on failure and resumes the scene on retry", async () => {
  vi.mocked(getCurrentAuthUser)
    .mockResolvedValueOnce({ id: "other-author" })
    .mockImplementationOnce(() => new Promise(() => {}));
  render(<DirectWriting mode="markdown-book" actor="writer" onClose={vi.fn()} />);
  const original = currentIllustration();
  await screen.findByRole("alert");
  expect(screen.queryByRole("status")).toBeNull();
  expect(navigateToOnlineEditorPath).not.toHaveBeenCalled();
  const retry = screen.getAllByRole("button").find((button) => button.textContent);
  expect(retry).toBeDefined();
  fireEvent.click(retry!);
  await screen.findByRole("status");
  expect(currentIllustration()).toBe(original);
  expect(screen.queryByRole("alert")).toBeNull();
});
