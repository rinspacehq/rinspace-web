import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ensureLocaleNamespaces, i18n } from "@/i18n";
import { createContent } from "@/services/domains/article";
import type { PostDetail } from "@/services/contracts";
import { openGiteaPath } from "@/utils/giteaPaths";
import { openOnlineEditorProject } from "@/utils/onlineEditor";

import { requestJson, ServiceError } from "@/services/httpClient";
import { getCurrentAuthUser } from "@/services/phoneAuth";
import { articleEditorPreferenceKey } from "./articleEditorPreference";
import PublishCreateDialog, {
  articleCreationPublishingState,
} from "./PublishCreateDialog";

vi.mock("@/services/httpClient", async () => ({
  ...await vi.importActual<typeof import("@/services/httpClient")>("@/services/httpClient"),
  requestJson: vi.fn(),
}));
vi.mock("@/services/phoneAuth", () => ({ getCurrentAuthUser: vi.fn() }));
vi.mock("./typstFeature", () => ({ typstCreationEnabled: true }));
vi.mock("@/components/TagPicker", () => ({
  default: () => <input aria-label="tag-picker" />,
}));
vi.mock("@/components/ImageCropDialog", () => ({ default: () => null }));
vi.mock("@/services/domains/article", () => ({
  createContent: vi.fn(),
  isContentModerationSubmission: (value: object) => "submissionId" in value,
}));
vi.mock("@/services/domains/publication", () => ({
  uploadAnswerFile: vi.fn(),
}));
vi.mock("@/services/profile", () => ({ uploadCoverFile: vi.fn() }));
vi.mock("@/utils/pdfToc", () => ({
  extractPDFTOC: vi.fn(),
  renderPDFCover: vi.fn(),
}));
vi.mock("@/utils/giteaPaths", () => ({ openGiteaPath: vi.fn() }));
vi.mock("@/utils/onlineEditor", () => ({ openOnlineEditorProject: vi.fn() }));

// Creation routing consumes only the returned stable ID, not a published reader payload.
const saved = {
  id: "622",
  title: "Test article",
  publicationPending: true,
} as PostDetail;

function dialog(mode: "blog" | "typst-blog" | "markdown-blog" | "markdown-book", onClose = vi.fn()) {
  return (
    <MemoryRouter>
      <PublishCreateDialog
        open
        mode={mode}
        user={{ id: "author-1" }}
        onClose={onClose}
      />
    </MemoryRouter>
  );
}

function create(view: ReturnType<typeof render>) {
  fireEvent.change(view.getByLabelText("Title"), {
    target: { value: "Test article" },
  });
  fireEvent.change(view.getByLabelText("Summary"), {
    target: { value: "A summary" },
  });
  fireEvent.click(view.getByRole("button", { name: "Create and edit" }));
}

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(requestJson).mockReset();
  vi.mocked(getCurrentAuthUser).mockResolvedValue({ id: "author-1" });
  vi.mocked(createContent).mockResolvedValue(saved);
  await ensureLocaleNamespaces("en", ["creation"]);
  await act(async () => {
    await i18n.changeLanguage("en");
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

test.each(["blog", "typst-blog"] as const)(
  "%s defaults to Online and opens the new exact project before publication activation",
  async (mode) => {
    const close = vi.fn();
    const view = render(dialog(mode, close));
    expect(
      (view.getByRole("combobox", { name: "Editor" }) as HTMLSelectElement)
        .value,
    ).toBe("online");
    create(view);
    await waitFor(() =>
      expect(openOnlineEditorProject).toHaveBeenCalledWith("a", "622"),
    );
    expect(openGiteaPath).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  },
);

test("keeps visibility and publication as independent article dimensions", () => {
  expect(articleCreationPublishingState("open", "published")).toEqual({
    status: "published",
    repositoryStatus: "published",
    sourceVisibility: "open",
  });
  expect(articleCreationPublishingState("private", "published")).toEqual({
    status: "private",
    repositoryStatus: "published",
    sourceVisibility: "private",
  });
  expect(articleCreationPublishingState("open", "draft")).toEqual({
    status: "draft",
    repositoryStatus: "draft",
    sourceVisibility: "open",
  });
  expect(articleCreationPublishingState("private", "draft")).toEqual({
    status: "draft",
    repositoryStatus: "draft",
    sourceVisibility: "private",
  });
});

test("renders public/private and published/draft selects on one publication row", () => {
  const view = render(dialog("blog"));
  const visibility = view.getByRole("combobox", {
    name: "Visibility",
  }) as HTMLSelectElement;
  const publication = view.getByRole("combobox", {
    name: "Publication status",
  }) as HTMLSelectElement;
  expect(visibility.value).toBe("open");
  expect(publication.value).toBe("published");
  expect(visibility.closest(".publish-dialog-publication-row")).toBe(
    publication.closest(".publish-dialog-publication-row"),
  );
});

test("submits the selected private draft state without conflating the fields", async () => {
  const view = render(dialog("blog"));
  fireEvent.change(view.getByRole("combobox", { name: "Visibility" }), {
    target: { value: "private" },
  });
  fireEvent.change(view.getByRole("combobox", { name: "Publication status" }), {
    target: { value: "draft" },
  });
  create(view);
  await waitFor(() =>
    expect(createContent).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "draft",
        repositoryStatus: "draft",
        sourceVisibility: "private",
      }),
    ),
  );
});

test.each(["blog", "typst-blog"] as const)(
  "%s can choose Git without changing its creation payload",
  async (mode) => {
    const view = render(dialog(mode));
    fireEvent.change(view.getByRole("combobox", { name: "Editor" }), {
      target: { value: "git" },
    });
    create(view);
    await waitFor(() => expect(openGiteaPath).toHaveBeenCalledWith("a", "622"));
    expect(openOnlineEditorProject).not.toHaveBeenCalled();
    expect(createContent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "blog",
        editor: mode === "blog" ? "rin" : "typst",
      }),
    );
  },
);

test("shares and remembers the last choice across article formats and dialog remounts", () => {
  const first = render(dialog("blog"));
  fireEvent.change(first.getByRole("combobox", { name: "Editor" }), {
    target: { value: "git" },
  });
  first.unmount();
  const second = render(dialog("typst-blog"));
  expect(
    (second.getByRole("combobox", { name: "Editor" }) as HTMLSelectElement)
      .value,
  ).toBe("git");
  fireEvent.change(second.getByRole("combobox", { name: "Editor" }), {
    target: { value: "online" },
  });
  second.unmount();
  const third = render(dialog("blog"));
  expect(
    (third.getByRole("combobox", { name: "Editor" }) as HTMLSelectElement)
      .value,
  ).toBe("online");
});

test("does not add the article preference selector to book creation", () => {
  const view = render(
    <MemoryRouter>
      <PublishCreateDialog
        open
        mode="latex-book"
        user={{ id: "author-1" }}
        onClose={vi.fn()}
      />
    </MemoryRouter>,
  );
  expect(view.queryByRole("combobox", { name: "Editor" })).toBeNull();
});

test("moderation never opens an editor or repository", async () => {
  vi.mocked(createContent).mockResolvedValue({
    submissionId: "review-1",
    state: "manual_review_pending",
    message: "",
  });
  const view = render(dialog("blog"));
  create(view);
  await waitFor(() =>
    expect(view.getByRole("status").textContent).toBe(
      "Content submitted for review.",
    ),
  );
  expect(openOnlineEditorProject).not.toHaveBeenCalled();
  expect(openGiteaPath).not.toHaveBeenCalled();
});

test("failed creation keeps the dialog and preference without navigating", async () => {
  vi.mocked(createContent).mockRejectedValue(new Error("Unavailable"));
  const close = vi.fn(),
    view = render(dialog("blog", close));
  fireEvent.change(view.getByRole("combobox", { name: "Editor" }), {
    target: { value: "git" },
  });
  create(view);
  await view.findByRole("alert");
  expect(close).not.toHaveBeenCalled();
  expect(openOnlineEditorProject).not.toHaveBeenCalled();
  expect(openGiteaPath).not.toHaveBeenCalled();
  expect(localStorage.getItem(articleEditorPreferenceKey)).toBe("git");
});

test("disables changing the destination while creation is in progress", async () => {
  let complete: ((value: PostDetail) => void) | undefined;
  vi.mocked(createContent).mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const view = render(dialog("blog"));
  create(view);
  expect(
    (view.getByRole("combobox", { name: "Editor" }) as HTMLSelectElement)
      .disabled,
  ).toBe(true);
  await act(async () => {
    complete?.(saved);
  });
});

function mockManagedCreation(kind: "article" | "book") {
  vi.mocked(requestJson).mockRejectedValueOnce(new ServiceError("not_found", 404, null))
    .mockResolvedValueOnce({ enabled: true, kinds: [kind], sourceFormats: ["markdown"] })
    .mockResolvedValueOnce({ operationId: "op-622", contentId: "622", kind, sourceFormat: "markdown", state: "ready",
      openIntent: { mode: "managed", owner: kind === "article" ? "a" : "b", repository: "622", ref: "main" } })
    .mockResolvedValueOnce({ project: { id: 103, access: "owner", management: { contentId: "622", sourceFormat: "markdown", publicationStatus: "draft" } }, remoteHead: "a".repeat(40) })
    .mockResolvedValueOnce({ publicationPending: true });
}

test.each(["markdown-blog", "markdown-book"] as const)("%s reuses the main-site popup and opens the created TeXlyre project", async mode => {
  const kind = mode === "markdown-blog" ? "article" : "book";
  mockManagedCreation(kind);
  const close = vi.fn();
  const view = render(dialog(mode, close));
  expect(view.getByRole("heading", { name: kind === "article" ? "Create Markdown article" : "Create Markdown book" })).toBeTruthy();
  expect(view.getByText(kind === "article" ? "16:9" : "2:3")).toBeTruthy();
  expect(Boolean(view.queryByRole("combobox", { name: "Editor" }))).toBe(kind === "article");
  create(view);
  await waitFor(() => expect(openOnlineEditorProject).toHaveBeenCalledWith(kind === "article" ? "a" : "b", "622", kind === "article"));
  expect(createContent).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
  expect(vi.mocked(requestJson).mock.calls.some(([, options]) => options?.method === "PUT")).toBe(true);
});

test("Markdown article Git preference opens the same newly-created repository", async () => {
  mockManagedCreation("article");
  const view = render(dialog("markdown-blog"));
  fireEvent.change(view.getByRole("combobox", { name: "Editor" }), { target: { value: "git" } });
  create(view);
  await waitFor(() => expect(openGiteaPath).toHaveBeenCalledWith("a", "622"));
  expect(openOnlineEditorProject).not.toHaveBeenCalled();
});

test("cancelling an untouched Markdown form does not create or recover a project", () => {
  const close = vi.fn();
  const view = render(dialog("markdown-book", close));
  fireEvent.click(view.getByRole("button", { name: "Cancel" }));
  expect(close).toHaveBeenCalledOnce();
  expect(requestJson).not.toHaveBeenCalled();
  expect(createContent).not.toHaveBeenCalled();
});

test("Markdown article requires a summary, while the book allows an empty one", async () => {
  const view = render(dialog("markdown-blog"));
  fireEvent.change(view.getByLabelText("Title"), { target: { value: "Title only" } });
  fireEvent.click(view.getByRole("button", { name: "Create and edit" }));
  expect(view.getByRole("alert").textContent).toContain("summary");
  expect(requestJson).not.toHaveBeenCalled();
  view.unmount();
  mockManagedCreation("book");
  const book = render(dialog("markdown-book"));
  fireEvent.change(book.getByLabelText("Title"), { target: { value: "Title only" } });
  fireEvent.click(book.getByRole("button", { name: "Create and edit" }));
  await waitFor(() => expect(openOnlineEditorProject).toHaveBeenCalledWith("b", "622", false));
});

test("a failed publication keeps the same project and offers opening its draft", async () => {
  mockManagedCreation("article");
  // The final publishing request is rejected, after the actual project is ready.
  vi.mocked(requestJson).mockReset();
  vi.mocked(requestJson).mockResolvedValueOnce({ operationId: "op-622", contentId: "622", kind: "article", sourceFormat: "markdown", state: "ready",
    openIntent: { mode: "managed", owner: "a", repository: "622", ref: "main" } })
    .mockResolvedValueOnce({ project: { id: 103, access: "owner", management: { contentId: "622", sourceFormat: "markdown", publicationStatus: "draft" } }, remoteHead: "a".repeat(40) })
    .mockRejectedValueOnce(new ServiceError("Unavailable", 503, null));
  const view = render(dialog("markdown-blog"));
  create(view);
  await waitFor(() => expect(view.getByRole("alert").textContent).toContain("publication is unfinished"));
  expect(openOnlineEditorProject).not.toHaveBeenCalled();
  expect((view.getByLabelText("Title") as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Open draft" }));
  await waitFor(() => expect(openOnlineEditorProject).toHaveBeenCalledWith("a", "622", true));
});
