import { requestJson, ServiceError } from "@/services/httpClient";
import { getCurrentAuthUser } from "@/services/phoneAuth";

export type WritingFormat = "markdown" | "latex" | "typst";

export type MarkdownCreationIntent = {
  // An explicit format marks a direct, private draft. Preserve legacy form checkpoints.
  sourceFormat?: WritingFormat;
  kind: "article" | "book";
  title: string;
  excerpt: string;
  visibility: "open" | "private";
  publicationStatus: "published" | "draft";
  coverRef: string;
  tagIds: string[];
  editorPreference: "online" | "git";
};

type Operation = {
  operationId: string;
  contentId: string;
  kind: string;
  sourceFormat: string;
  state: string;
  retryable: boolean;
  openIntent?: { mode: string; owner: string; repository: string; ref: string };
};

export type MarkdownCreationCheckpoint = {
  version: 1;
  actorId: string;
  key: string;
  intent: MarkdownCreationIntent;
  operation?: Operation;
  publicationHead?: string;
  revision?: number;
};

export type MarkdownCreationProgress = "preparing" | "publishing";
export type MarkdownCreationIssue =
  | "unavailable"
  | "accountChanged"
  | "storage"
  | "projectNotReady"
  | "invalidProject"
  | "publishFailed";
export class MarkdownCreationError extends Error {
  constructor(readonly issue: MarkdownCreationIssue) {
    super(issue);
  }
}

const root = "editor/v1";
const storageKey = (
  actorId: string,
  kind: MarkdownCreationIntent["kind"],
  format?: WritingFormat,
) =>
  format
    ? `rinspace-writing-v1:${encodeURIComponent(actorId)}:${kind}:${format}`
    : `rinspace-markdown-creation-v1:${encodeURIComponent(actorId)}:${kind}`;

const historyNamespace = "__rinspaceMarkdownCreationV1";
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type ProgressStorage = {
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
};

// A browser may reject one storage area independently of the others. History
// is a last resort for reloading this tab; keep Router's state and URL intact.
const progressStores: ProgressStorage[] = [
  {
    read: (key) => localStorage.getItem(key),
    write: (key, value) => localStorage.setItem(key, value),
    remove: (key) => localStorage.removeItem(key),
  },
  {
    read: (key) => sessionStorage.getItem(key),
    write: (key, value) => sessionStorage.setItem(key, value),
    remove: (key) => sessionStorage.removeItem(key),
  },
  {
    read: (key) => {
      const state: unknown = history.state;
      if (!isRecord(state) || !isRecord(state[historyNamespace])) return null;
      const value = state[historyNamespace][key];
      return typeof value === "string" ? value : null;
    },
    write: (key, value) => {
      const state: unknown = history.state;
      if (state !== null && !isRecord(state))
        throw new Error("Unsupported history state");
      const fields = isRecord(state) ? state : {};
      const records = isRecord(fields[historyNamespace])
        ? fields[historyNamespace]
        : {};
      history.replaceState(
        { ...fields, [historyNamespace]: { ...records, [key]: value } },
        "",
      );
    },
    remove: (key) => {
      const state: unknown = history.state;
      if (!isRecord(state) || !isRecord(state[historyNamespace])) return;
      const records = { ...state[historyNamespace] };
      delete records[key];
      const fields = { ...state };
      if (Object.keys(records).length) fields[historyNamespace] = records;
      else delete fields[historyNamespace];
      history.replaceState(fields, "");
    },
  },
];

function readRecords(
  actorId: string,
  kind: MarkdownCreationIntent["kind"],
  key: string,
) {
  const records: MarkdownCreationCheckpoint[] = [];
  let corrupt = false;
  for (const store of progressStores) {
    let raw: string | null;
    try {
      raw = store.read(key);
    } catch {
      // Access restrictions are not evidence that a pending request is corrupt.
      continue;
    }
    if (!raw) continue;
    try {
      records.push(decodeCheckpoint(raw, actorId, kind));
    } catch {
      corrupt = true;
    }
  }
  return { records, corrupt };
}

function decodeCheckpoint(
  raw: string,
  actorId: string,
  kind: MarkdownCreationIntent["kind"],
) {
  const value = JSON.parse(raw) as MarkdownCreationCheckpoint;
  if (
    value?.version !== 1 ||
    value.actorId !== actorId ||
    value.intent?.kind !== kind ||
    typeof value.key !== "string" ||
    typeof value.intent.title !== "string" ||
    typeof value.intent.excerpt !== "string" ||
    typeof value.intent.coverRef !== "string" ||
    !["open", "private"].includes(value.intent.visibility) ||
    !["draft", "published"].includes(value.intent.publicationStatus) ||
    !["online", "git"].includes(value.intent.editorPreference) ||
    !Array.isArray(value.intent.tagIds) ||
    !value.intent.tagIds.every((id) => typeof id === "string") ||
    (value.revision !== undefined &&
      (!Number.isSafeInteger(value.revision) || value.revision < 0))
  )
    throw new MarkdownCreationError("storage");
  return value;
}

export function readMarkdownCreation(
  actorId: string,
  kind: MarkdownCreationIntent["kind"],
  format?: WritingFormat,
): MarkdownCreationCheckpoint | null {
  const key = storageKey(actorId, kind, format);
  const pending = readRecords(actorId, kind, key);
  const latest = pending.records.sort(
    (a, b) => (b.revision ?? 0) - (a.revision ?? 0),
  )[0];
  if (!latest) {
    if (pending.corrupt) throw new MarkdownCreationError("storage");
    return null;
  }
  if (
    latest.intent.sourceFormat !== format ||
    (format &&
      (latest.intent.publicationStatus !== "draft" ||
        latest.intent.visibility !== "private" ||
        latest.intent.editorPreference !== "online"))
  )
    throw new MarkdownCreationError("storage");
  const completed = readRecords(actorId, kind, `${key}:completed`);
  if (
    completed.records.some(
      (record) =>
        record.key === latest.key &&
        (record.revision ?? 0) >= (latest.revision ?? 0),
    )
  ) {
    // Do not mistake an unrelated corrupt pending copy for an empty form.
    if (pending.corrupt) throw new MarkdownCreationError("storage");
    return null;
  }
  return latest;
}

function writeCheckpoint(
  checkpoint: MarkdownCreationCheckpoint,
  key: string,
  required: boolean,
) {
  const previous = readRecords(checkpoint.actorId, checkpoint.intent.kind, key);
  checkpoint.revision =
    Math.max(
      Date.now(),
      checkpoint.revision ?? 0,
      ...previous.records.map((record) => record.revision ?? 0),
    ) + 1;
  const raw = JSON.stringify(checkpoint);
  for (const store of progressStores) {
    try {
      store.write(key, raw);
      if (store.read(key) === raw) return;
    } catch {
      // Try the next independent store with the same intent and idempotency key.
    }
  }
  if (required) throw new MarkdownCreationError("storage");
}

function save(checkpoint: MarkdownCreationCheckpoint) {
  writeCheckpoint(
    checkpoint,
    storageKey(
      checkpoint.actorId,
      checkpoint.intent.kind,
      checkpoint.intent.sourceFormat,
    ),
    true,
  );
}

export function beginMarkdownCreation(
  actorId: string,
  intent: MarkdownCreationIntent,
): MarkdownCreationCheckpoint {
  const existing = readMarkdownCreation(
    actorId,
    intent.kind,
    intent.sourceFormat,
  );
  if (existing) return existing;
  const checkpoint: MarkdownCreationCheckpoint = {
    version: 1,
    actorId,
    key: crypto.randomUUID(),
    intent,
  };
  save(checkpoint);
  return checkpoint;
}

export function completeMarkdownCreation(
  checkpoint: MarkdownCreationCheckpoint,
) {
  const key = storageKey(
    checkpoint.actorId,
    checkpoint.intent.kind,
    checkpoint.intent.sourceFormat,
  );
  checkpoint.revision = Math.max(
    checkpoint.revision ?? 0,
    ...readRecords(checkpoint.actorId, checkpoint.intent.kind, key).records.map(
      (record) => record.revision ?? 0,
    ),
  );
  // Free the pending slot first. Optional completion history must never prevent
  // entering a project the server has already created.
  for (const store of progressStores) {
    try {
      const raw = store.read(key);
      if (raw && (JSON.parse(raw) as { key?: unknown }).key === checkpoint.key)
        store.remove(key);
    } catch {
      // A completed marker in another store still suppresses a stale pending copy.
    }
  }
  writeCheckpoint(checkpoint, `${key}:completed`, false);
}

async function checkActor(
  checkpoint: MarkdownCreationCheckpoint,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const user = await getCurrentAuthUser();
  signal.throwIfAborted();
  if (user?.id !== checkpoint.actorId)
    throw new MarkdownCreationError("accountChanged");
}

function validateOperation(
  checkpoint: MarkdownCreationCheckpoint,
  operation: Operation,
) {
  const owner = checkpoint.intent.kind === "article" ? "a" : "b";
  if (
    !operation?.operationId ||
    !operation.contentId ||
    operation.kind !== checkpoint.intent.kind ||
    operation.sourceFormat !== (checkpoint.intent.sourceFormat ?? "markdown") ||
    (checkpoint.operation &&
      (checkpoint.operation.operationId !== operation.operationId ||
        checkpoint.operation.contentId !== operation.contentId)) ||
    (operation.state === "ready" &&
      (operation.openIntent?.mode !== "managed" ||
        operation.openIntent.owner !== owner ||
        operation.openIntent.repository !== operation.contentId ||
        operation.openIntent.ref !== "main"))
  )
    throw new MarkdownCreationError("invalidProject");
}

function rememberOperation(
  checkpoint: MarkdownCreationCheckpoint,
  operation: Operation,
) {
  validateOperation(checkpoint, operation);
  checkpoint.operation = operation;
  save(checkpoint);
}

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, 1500);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

export function markdownCreatedProject(checkpoint: MarkdownCreationCheckpoint) {
  const operation = checkpoint.operation;
  if (!operation || operation.state !== "ready")
    throw new MarkdownCreationError("projectNotReady");
  validateOperation(checkpoint, operation);
  return {
    owner:
      checkpoint.intent.kind === "article" ? ("a" as const) : ("b" as const),
    repository: operation.contentId,
  };
}

function creationBody(checkpoint: MarkdownCreationCheckpoint) {
  const { intent } = checkpoint;
  return {
    kind: intent.kind,
    sourceFormat: intent.sourceFormat ?? "markdown",
    title: intent.title,
    excerpt: intent.excerpt,
    visibility: intent.visibility,
    publicationStatus: "draft",
    coverRef: intent.coverRef,
    tagIds: intent.tagIds,
    idempotencyKey: checkpoint.key,
  };
}

export async function runMarkdownCreation(
  checkpoint: MarkdownCreationCheckpoint,
  signal: AbortSignal,
  progress: (value: MarkdownCreationProgress) => void,
) {
  await checkActor(checkpoint, signal);
  if (
    checkpoint.operation &&
    ["reconciliation_required", "retryable_failure"].includes(
      checkpoint.operation.state,
    )
  ) {
    // A new user-initiated continuation first observes any server-side repair.
    // Only an explicitly retryable operation may replay its SAME frozen intent.
    const observed = await requestJson<Operation>(
      `${root}/project-creations/${encodeURIComponent(checkpoint.operation.operationId)}`,
      { auth: "required", signal },
    );
    rememberOperation(checkpoint, observed);
    if (
      observed.retryable &&
      ["reconciliation_required", "retryable_failure"].includes(observed.state)
    ) {
      await checkActor(checkpoint, signal);
      const resumed = await requestJson<Operation>(
        `${root}/project-creations`,
        {
          method: "POST",
          auth: "required",
          signal,
          body: creationBody(checkpoint),
        },
      );
      rememberOperation(checkpoint, resumed);
    }
  }
  if (!checkpoint.operation) {
    // Recover first, including after an interrupted POST. A 404 permits the SAME key to be submitted.
    try {
      const recovered = await requestJson<Operation>(
        `${root}/project-creations/recover`,
        {
          method: "POST",
          auth: "required",
          signal,
          body: { idempotencyKey: checkpoint.key },
        },
      );
      rememberOperation(checkpoint, recovered);
    } catch (error) {
      if (!(error instanceof ServiceError) || error.status !== 404) throw error;
      const capability = await requestJson<{
        enabled: boolean;
        kinds: string[];
        sourceFormats: string[];
      }>(`${root}/project-creations/capability`, { auth: "required", signal });
      if (
        !capability.enabled ||
        !capability.kinds.includes(checkpoint.intent.kind) ||
        !capability.sourceFormats.includes(
          checkpoint.intent.sourceFormat ?? "markdown",
        )
      )
        throw new MarkdownCreationError("unavailable");
      await checkActor(checkpoint, signal);
      try {
        const operation = await requestJson<Operation>(
          `${root}/project-creations`,
          {
            method: "POST",
            auth: "required",
            signal,
            body: creationBody(checkpoint),
          },
        );
        rememberOperation(checkpoint, operation);
      } catch (createError) {
        // Only definitive validation rejections unlock the form. Unknown outcomes retain the key.
        if (
          createError instanceof ServiceError &&
          (createError.status === 400 ||
            createError.status === 422 ||
            (createError.status === 409 &&
              ["tag_not_bindable", "reserved_general_tag_unavailable"].includes(
                createError.message,
              )))
        )
          completeMarkdownCreation(checkpoint);
        throw createError;
      }
    }
  }
  progress("preparing");
  while (checkpoint.operation?.state !== "ready") {
    const operation = checkpoint.operation;
    if (
      !operation ||
      operation.state === "reconciliation_required" ||
      (operation.state === "retryable_failure" && !operation.retryable)
    )
      throw new MarkdownCreationError("projectNotReady");
    await pause(signal);
    await checkActor(checkpoint, signal);
    const updated = await requestJson<Operation>(
      `${root}/project-creations/${encodeURIComponent(operation.operationId)}`,
      { auth: "required", signal },
    );
    rememberOperation(checkpoint, updated);
  }
  const project = markdownCreatedProject(checkpoint);
  if (checkpoint.intent.publicationStatus === "published") {
    progress("publishing");
    try {
      await checkActor(checkpoint, signal);
      const detail = await requestJson<{
        project: {
          id: number;
          access: string;
          management: {
            contentId: string;
            sourceFormat: string;
            publicationStatus: string;
          };
        };
        remoteHead: string;
      }>(
        `${root}/projects/${project.owner}/${encodeURIComponent(project.repository)}`,
        { auth: "required", signal, query: { ref: "main" } },
      );
      if (
        detail.project.access !== "owner" ||
        detail.project.management.contentId !== project.repository ||
        detail.project.management.sourceFormat !==
          (checkpoint.intent.sourceFormat ?? "markdown") ||
        !Number.isSafeInteger(detail.project.id) ||
        !/^[a-f0-9]{40}$/.test(detail.remoteHead)
      )
        throw new MarkdownCreationError("invalidProject");
      // Re-read before retrying a lost publishing response. Do not replay an already accepted change.
      if (detail.project.management.publicationStatus !== "published") {
        if (
          checkpoint.publicationHead &&
          checkpoint.publicationHead !== detail.remoteHead
        )
          throw new MarkdownCreationError("publishFailed");
        checkpoint.publicationHead = detail.remoteHead;
        save(checkpoint);
        await checkActor(checkpoint, signal);
        const { intent } = checkpoint;
        await requestJson(`${root}/project-management/${detail.project.id}`, {
          method: "PUT",
          auth: "required",
          signal,
          body: {
            title: intent.title,
            excerpt: intent.excerpt,
            sourceVisibility: intent.visibility,
            publicationStatus: "published",
            coverRef: intent.coverRef,
            tagIds: intent.tagIds,
            sourceCommit: detail.remoteHead,
          },
        });
      }
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof MarkdownCreationError) throw error;
      throw new MarkdownCreationError("publishFailed");
    }
  }
  await checkActor(checkpoint, signal);
  return project;
}
