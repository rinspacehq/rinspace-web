import { beforeEach, expect, test, vi } from "vitest";
import { requestJson, ServiceError } from "@/services/httpClient";
import { getCurrentAuthUser } from "@/services/phoneAuth";
import {
  beginMarkdownCreation,
  completeMarkdownCreation,
  markdownCreatedProject,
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
  vi.restoreAllMocks();
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "");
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

test("an explicit continuation resumes a retryable failed operation with the original key", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  cp.operation = {
    ...ready(),
    state: "reconciliation_required",
    retryable: true,
  };
  vi.mocked(requestJson)
    .mockResolvedValueOnce(cp.operation)
    .mockResolvedValueOnce(ready());
  expect(await run(cp)).toEqual({ owner: "a", repository: "content-42" });
  expect(requestJson).toHaveBeenNthCalledWith(
    1,
    "editor/v1/project-creations/operation-1",
    expect.objectContaining({ auth: "required" }),
  );
  expect(requestJson).toHaveBeenNthCalledWith(
    2,
    "editor/v1/project-creations",
    expect.objectContaining({
      method: "POST",
      body: expect.objectContaining({
        idempotencyKey: cp.key,
        title: intent.title,
        publicationStatus: "draft",
      }),
    }),
  );
  expect(
    readMarkdownCreation("author-1", "article")?.operation?.contentId,
  ).toBe("content-42");
});

test("an already repaired operation is observed without another creation POST", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  cp.operation = {
    ...ready(),
    state: "reconciliation_required",
    retryable: true,
  };
  vi.mocked(requestJson).mockResolvedValueOnce(ready());
  expect(await run(cp)).toEqual({ owner: "a", repository: "content-42" });
  expect(requestJson).toHaveBeenCalledTimes(1);
});

test("a non-retryable failed operation is retained without replaying creation", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  cp.operation = {
    ...ready(),
    state: "reconciliation_required",
    retryable: false,
  };
  vi.mocked(requestJson).mockResolvedValueOnce(cp.operation);
  await expect(run(cp)).rejects.toMatchObject({ issue: "projectNotReady" });
  expect(requestJson).toHaveBeenCalledTimes(1);
  expect(readMarkdownCreation("author-1", "article")?.key).toBe(cp.key);
});

test("a retry cannot replace the existing operation's content identity", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  cp.operation = {
    ...ready(),
    state: "reconciliation_required",
    retryable: true,
  };
  vi.mocked(requestJson)
    .mockResolvedValueOnce(cp.operation)
    .mockResolvedValueOnce({
      ...ready(),
      contentId: "other-content",
      openIntent: {
        mode: "managed",
        owner: "a",
        repository: "other-content",
        ref: "main",
      },
    });
  await expect(run(cp)).rejects.toMatchObject({ issue: "invalidProject" });
  expect(cp.operation.contentId).toBe("content-42");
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

const pendingKey = "rinspace-markdown-creation-v1:author-1:article";
function denyLocalWrites() {
  const original = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key,
    value,
  ) {
    if (this === localStorage)
      throw new DOMException("Full", "QuotaExceededError");
    original.call(this, key, value);
  });
}

test.each(["article", "book"] as const)(
  "a full localStorage still creates the %s with its original key",
  async (kind) => {
    denyLocalWrites();
    const cp = beginMarkdownCreation("author-1", { ...intent, kind });
    expect(readMarkdownCreation("author-1", kind)?.key).toBe(cp.key);
    vi.mocked(requestJson)
      .mockRejectedValueOnce(missing())
      .mockResolvedValueOnce({
        enabled: true,
        kinds: [kind],
        sourceFormats: ["markdown"],
      })
      .mockResolvedValueOnce(ready(kind));
    await run(cp);
    expect(requestJson).toHaveBeenLastCalledWith(
      "editor/v1/project-creations",
      expect.objectContaining({
        body: expect.objectContaining({ idempotencyKey: cp.key }),
      }),
    );
    completeMarkdownCreation(cp);
    expect(readMarkdownCreation("author-1", kind)).toBeNull();
  },
);

test("fallback progress wins over an older local copy and completion suppresses that copy", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  denyLocalWrites();
  vi.mocked(requestJson).mockResolvedValueOnce(ready());
  await run(cp);
  expect(readMarkdownCreation("author-1", "article")?.operation?.state).toBe(
    "ready",
  );
  const originalRemove = Storage.prototype.removeItem;
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (
    this: Storage,
    key,
  ) {
    if (this === localStorage)
      throw new DOMException("Denied", "SecurityError");
    originalRemove.call(this, key);
  });
  completeMarkdownCreation(cp);
  expect(localStorage.getItem(pendingKey)).not.toBeNull();
  expect(readMarkdownCreation("author-1", "article")).toBeNull();
  const next = beginMarkdownCreation("author-1", {
    ...intent,
    title: "Next work",
  });
  expect(next.key).not.toBe(cp.key);
  expect(readMarkdownCreation("author-1", "article")?.key).toBe(next.key);
});

test("a blocked localStorage read uses the existing session copy instead of losing its key", () => {
  denyLocalWrites();
  const cp = beginMarkdownCreation("author-1", intent);
  const original = Storage.prototype.getItem;
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
    this: Storage,
    key,
  ) {
    if (this === localStorage)
      throw new DOMException("Denied", "SecurityError");
    return original.call(this, key);
  });
  expect(readMarkdownCreation("author-1", "article")?.key).toBe(cp.key);
});

test("history fallback keeps Router state and resumes the same request when Web Storage is blocked", () => {
  const routerState = { idx: 4, key: "route-key", usr: { from: "/creator" } };
  history.replaceState(routerState, "");
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Denied", "SecurityError");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Denied", "SecurityError");
  });
  const url = location.href;
  const cp = beginMarkdownCreation("author-1", intent);
  expect(history.state).toMatchObject(routerState);
  expect(location.href).toBe(url);
  expect(readMarkdownCreation("author-1", "article")?.key).toBe(cp.key);
  completeMarkdownCreation(cp);
  expect(readMarkdownCreation("author-1", "article")).toBeNull();
  expect(history.state).toMatchObject(routerState);
});

test("no creation is sent when all progress stores reject the initial request", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  vi.spyOn(history, "replaceState").mockImplementation(() => {
    throw new DOMException("Denied", "SecurityError");
  });
  expect(() => beginMarkdownCreation("author-1", intent)).toThrow();
  expect(requestJson).not.toHaveBeenCalled();
  expect(readMarkdownCreation("author-1", "article")).toBeNull();
});

test("optional completion history failure never prevents opening a known ready project", async () => {
  const cp = beginMarkdownCreation("author-1", intent);
  vi.mocked(requestJson).mockResolvedValueOnce(ready());
  await run(cp);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  vi.spyOn(history, "replaceState").mockImplementation(() => {
    throw new DOMException("Denied", "SecurityError");
  });
  expect(markdownCreatedProject(cp)).toEqual({
    owner: "a",
    repository: "content-42",
  });
  expect(() => completeMarkdownCreation(cp)).not.toThrow();
  expect(readMarkdownCreation("author-1", "article")).toBeNull();
});

test("a corrupt local copy cannot replace a valid fallback with a different creation", () => {
  const spy = denyLocalWrites();
  const cp = beginMarkdownCreation("author-1", intent);
  spy.mockRestore();
  localStorage.setItem(pendingKey, "{broken");
  expect(
    beginMarkdownCreation("author-1", { ...intent, title: "Changed form" }).key,
  ).toBe(cp.key);
  expect(requestJson).not.toHaveBeenCalled();
});

test("an unrecoverable corrupt pending record is preserved rather than silently creating again", () => {
  localStorage.setItem(pendingKey, "{broken");
  expect(() => beginMarkdownCreation("author-1", intent)).toThrow();
  expect(localStorage.getItem(pendingKey)).toBe("{broken");
  expect(requestJson).not.toHaveBeenCalled();
});

test("legacy progress without a revision remains recoverable", () => {
  const cp = beginMarkdownCreation("author-1", intent);
  const legacy = { ...cp };
  delete legacy.revision;
  localStorage.setItem(pendingKey, JSON.stringify(legacy));
  expect(readMarkdownCreation("author-1", "article")?.key).toBe(cp.key);
});

test.each(["markdown", "latex", "typst"] as const)(
  "direct %s drafts recover per format and never issue publication",
  async (sourceFormat) => {
    for (const kind of ["article", "book"] as const) {
      const full = beginMarkdownCreation("author-1", {
        ...intent,
        kind,
        publicationStatus: "published",
      });
      const direct = beginMarkdownCreation("author-1", {
        ...intent,
        kind,
        sourceFormat,
        title: "",
        excerpt: "",
        tagIds: [],
      });
      expect(direct.key).not.toBe(full.key);
      expect(readMarkdownCreation("author-1", kind, sourceFormat)?.key).toBe(
        direct.key,
      );
      vi.mocked(requestJson)
        .mockRejectedValueOnce(missing())
        .mockResolvedValueOnce({
          enabled: true,
          kinds: [kind],
          sourceFormats: [sourceFormat],
        })
        .mockResolvedValueOnce({ ...ready(kind), sourceFormat });
      await run(direct);
      expect(requestJson).toHaveBeenLastCalledWith(
        "editor/v1/project-creations",
        expect.objectContaining({
          method: "POST",
          body: expect.objectContaining({
            title: "",
            sourceFormat,
            visibility: "private",
            publicationStatus: "draft",
            idempotencyKey: direct.key,
          }),
        }),
      );
      completeMarkdownCreation(direct);
      expect(readMarkdownCreation("author-1", kind, sourceFormat)).toBeNull();
      expect(readMarkdownCreation("author-1", kind)?.key).toBe(full.key);
    }
  },
);
