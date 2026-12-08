import { beforeEach, expect, test, vi } from "vitest";
import { requestJson, ServiceError } from "@/services/httpClient";
import { getCurrentAuthUser } from "@/services/phoneAuth";
import {
  beginMarkdownCreation,
  completeMarkdownCreation,
  readMarkdownCreation,
  runMarkdownCreation,
  type MarkdownCreationIntent,
} from "./managedMarkdownCreation";

vi.mock("@/services/httpClient", async () => ({
  ...(await vi.importActual<typeof import("@/services/httpClient")>(
    "@/services/httpClient",
  )),
  requestJson: vi.fn(),
}));
vi.mock("@/services/phoneAuth", () => ({ getCurrentAuthUser: vi.fn() }));

const intent: MarkdownCreationIntent = {
  kind: "article",
  title: "A mathematical article",
  excerpt: "A summary",
  visibility: "private",
  publicationStatus: "draft",
  tagIds: ["tag-42"],
  coverRef: "",
  editorPreference: "online",
};
function ready(kind = "article") {
  return {
    operationId: "operation-1",
    contentId: "content-42",
    kind,
    sourceFormat: "markdown",
    state: "ready",
    retryable: false,
    openIntent: {
      mode: "managed",
      owner: kind === "article" ? "a" : "b",
      repository: "content-42",
      ref: "main",
    },
  };
}
const missing = () => new ServiceError("not_found", 404, null);
const detail = (head = "a".repeat(40), published = false) => ({
  project: {
    id: 103,
    access: "owner",
    management: {
      contentId: "content-42",
      sourceFormat: "markdown",
      publicationStatus: published ? "published" : "draft",
    },
  },
  remoteHead: head,
});
const run = (value: ReturnType<typeof beginMarkdownCreation>) =>
  runMarkdownCreation(value, new AbortController().signal, vi.fn());

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.mocked(getCurrentAuthUser).mockResolvedValue({ id: "author-1" });
});

test.each(["article", "book"] as const)(
  "creates a managed %s with stable IDs and opens the exact ready project",
  async (kind) => {
    const cp = beginMarkdownCreation("author-1", { ...intent, kind });
    vi.mocked(requestJson)
      .mockRejectedValueOnce(missing())
      .mockResolvedValueOnce({
        enabled: true,
        kinds: [kind],
        sourceFormats: ["markdown"],
      })
      .mockResolvedValueOnce(ready(kind));
    expect(await run(cp)).toEqual({
      owner: kind === "article" ? "a" : "b",
      repository: "content-42",
    });
    expect(requestJson).toHaveBeenLastCalledWith(
      "editor/v1/project-creations",
      expect.objectContaining({
        method: "POST",
        body: {
          kind,
          sourceFormat: "markdown",
          title: intent.title,
          excerpt: intent.excerpt,
          visibility: "private",
          publicationStatus: "draft",
          coverRef: "",
          tagIds: ["tag-42"],
          idempotencyKey: cp.key,
        },
      }),
    );
    expect(
      vi
        .mocked(requestJson)
        .mock.calls.some(([path]) => path.includes("project-management")),
    ).toBe(false);
  },
);

test("a lost creation response recovers the same key without creating a duplicate", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  vi.mocked(requestJson)
    .mockRejectedValueOnce(missing())
    .mockResolvedValueOnce({
      enabled: true,
      kinds: ["article"],
      sourceFormats: ["markdown"],
    })
    .mockRejectedValueOnce(new TypeError("Network interrupted"));
  await expect(run(cp)).rejects.toThrow("Network interrupted");
  const restored = readMarkdownCreation("author-1", "article")!;
  expect(restored.key).toBe(cp.key);
  vi.mocked(requestJson).mockResolvedValueOnce(ready());
  expect(await run(restored)).toEqual({ owner: "a", repository: "content-42" });
  expect(
    vi
      .mocked(requestJson)
      .mock.calls.filter(([path]) => path === "editor/v1/project-creations"),
  ).toHaveLength(1);
});

test("closing while source is preparing preserves the operation for continuation", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  const controller = new AbortController();
  vi.mocked(requestJson).mockResolvedValueOnce({
    ...ready(),
    state: "awaiting_source_activation",
    openIntent: undefined,
  });
  await expect(
    runMarkdownCreation(cp, controller.signal, () => controller.abort()),
  ).rejects.toThrow();
  const restored = readMarkdownCreation("author-1", "article")!;
  expect(restored.operation?.operationId).toBe("operation-1");
  expect(
    beginMarkdownCreation("author-1", { ...intent, title: "Another title" })
      .key,
  ).toBe(cp.key);
});

test("article, book and account checkpoints do not overwrite each other", () => {
  const article = beginMarkdownCreation("author-1", intent);
  const book = beginMarkdownCreation("author-1", { ...intent, kind: "book" });
  const other = beginMarkdownCreation("author-2", intent);
  expect(new Set([article.key, book.key, other.key]).size).toBe(3);
  expect(readMarkdownCreation("author-1", "article")?.key).toBe(article.key);
  completeMarkdownCreation(article);
  expect(readMarkdownCreation("author-1", "article")).toBeNull();
  expect(readMarkdownCreation("author-1", "book")?.key).toBe(book.key);
});

test("switching account prevents any creation or publication request", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  vi.mocked(getCurrentAuthUser).mockResolvedValue({ id: "author-2" });
  await expect(run(cp)).rejects.toMatchObject({ issue: "accountChanged" });
  expect(requestJson).not.toHaveBeenCalled();
});

test("a rejected tag leaves the original form editable, without losing an accepted operation", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  vi.mocked(requestJson)
    .mockRejectedValueOnce(missing())
    .mockResolvedValueOnce({
      enabled: true,
      kinds: ["article"],
      sourceFormats: ["markdown"],
    })
    .mockRejectedValueOnce(new ServiceError("tag_not_bindable", 409, null));
  await expect(run(cp)).rejects.toThrow("tag_not_bindable");
  expect(readMarkdownCreation("author-1", "article")).toBeNull();
});

test("a failed publication retries management on the created numeric repository, never creation", async () => {
  const cp = beginMarkdownCreation("author-1", {
    ...intent,
    publicationStatus: "published",
  });
  vi.mocked(requestJson)
    .mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(detail())
    .mockRejectedValueOnce(new ServiceError("Unavailable", 503, null));
  await expect(run(cp)).rejects.toMatchObject({ issue: "publishFailed" });
  const restored = readMarkdownCreation("author-1", "article")!;
  vi.mocked(requestJson)
    .mockResolvedValueOnce(detail())
    .mockResolvedValueOnce({ publicationPending: true });
  await run(restored);
  expect(requestJson).toHaveBeenLastCalledWith(
    "editor/v1/project-management/103",
    expect.objectContaining({
      method: "PUT",
      body: expect.objectContaining({
        publicationStatus: "published",
        sourceCommit: "a".repeat(40),
        sourceVisibility: "private",
      }),
    }),
  );
  expect(
    vi
      .mocked(requestJson)
      .mock.calls.some(([path]) => path === "editor/v1/project-creations"),
  ).toBe(false);
});

test("a lost successful publication is read back before any retry", async () => {
  const cp = beginMarkdownCreation("author-1", {
    ...intent,
    publicationStatus: "published",
  });
  vi.mocked(requestJson)
    .mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(detail())
    .mockRejectedValueOnce(new TypeError("lost"));
  await expect(run(cp)).rejects.toMatchObject({ issue: "publishFailed" });
  vi.mocked(requestJson).mockResolvedValueOnce(detail("b".repeat(40), true));
  await run(readMarkdownCreation("author-1", "article")!);
  expect(
    vi
      .mocked(requestJson)
      .mock.calls.filter(([, options]) => options?.method === "PUT"),
  ).toHaveLength(1);
});

test("a changed source after failed publication is preserved for the editor instead of silently published", async () => {
  const cp = beginMarkdownCreation("author-1", {
    ...intent,
    publicationStatus: "published",
  });
  vi.mocked(requestJson)
    .mockResolvedValueOnce(ready())
    .mockResolvedValueOnce(detail())
    .mockRejectedValueOnce(new TypeError("lost"));
  await expect(run(cp)).rejects.toMatchObject({ issue: "publishFailed" });
  vi.mocked(requestJson).mockResolvedValueOnce(detail("b".repeat(40)));
  await expect(
    run(readMarkdownCreation("author-1", "article")!),
  ).rejects.toMatchObject({ issue: "publishFailed" });
  expect(
    vi
      .mocked(requestJson)
      .mock.calls.filter(([, options]) => options?.method === "PUT"),
  ).toHaveLength(1);
});

test("a ready response with a different open coordinate is rejected", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  vi.mocked(requestJson).mockResolvedValueOnce({
    ...ready(),
    openIntent: { ...ready().openIntent, repository: "different" },
  });
  await expect(run(cp)).rejects.toMatchObject({ issue: "invalidProject" });
});
