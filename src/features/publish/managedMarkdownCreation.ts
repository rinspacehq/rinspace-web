import { requestJson, ServiceError } from "@/services/httpClient";
import { getCurrentAuthUser } from "@/services/phoneAuth";

export type MarkdownCreationIntent = {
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
const storageKey = (actorId: string, kind: MarkdownCreationIntent["kind"]) =>
  `rinspace-markdown-creation-v1:${encodeURIComponent(actorId)}:${kind}`;

export function readMarkdownCreation(
  actorId: string,
  kind: MarkdownCreationIntent["kind"],
): MarkdownCreationCheckpoint | null {
  try {
    const raw = localStorage.getItem(storageKey(actorId, kind));
    if (!raw) return null;
    const value = JSON.parse(raw) as MarkdownCreationCheckpoint;
    if (
      value.version !== 1 ||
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
      !value.intent.tagIds.every((id) => typeof id === "string")
    )
      throw new Error("Invalid creation checkpoint");
    return value;
  } catch {
    // Never replace an unreadable pending request with another creation.
    throw new MarkdownCreationError("storage");
  }
}

function save(checkpoint: MarkdownCreationCheckpoint) {
  try {
    localStorage.setItem(
      storageKey(checkpoint.actorId, checkpoint.intent.kind),
      JSON.stringify(checkpoint),
    );
  } catch {
    throw new MarkdownCreationError("storage");
  }
}

export function beginMarkdownCreation(
  actorId: string,
  intent: MarkdownCreationIntent,
): MarkdownCreationCheckpoint {
  const existing = readMarkdownCreation(actorId, intent.kind);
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
  try {
    // Retain the last completed project for recovery, without resuming it as a new work.
    localStorage.setItem(
      `${storageKey(checkpoint.actorId, checkpoint.intent.kind)}:completed`,
      JSON.stringify(checkpoint),
    );
    localStorage.removeItem(
      storageKey(checkpoint.actorId, checkpoint.intent.kind),
    );
  } catch {
    throw new MarkdownCreationError("storage");
  }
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
    operation.sourceFormat !== "markdown" ||
    (checkpoint.operation &&
      checkpoint.operation.operationId !== operation.operationId) ||
    (operation.state === "ready" &&
      (operation.openIntent?.mode !== "managed" ||
        operation.openIntent.owner !== owner ||
        operation.openIntent.repository !== operation.contentId ||
        operation.openIntent.ref !== "main"))
  )
    throw new MarkdownCreationError("invalidProject");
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

export async function runMarkdownCreation(
  checkpoint: MarkdownCreationCheckpoint,
  signal: AbortSignal,
  progress: (value: MarkdownCreationProgress) => void,
) {
  await checkActor(checkpoint, signal);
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
      validateOperation(checkpoint, recovered);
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
        !capability.sourceFormats.includes("markdown")
      )
        throw new MarkdownCreationError("unavailable");
      await checkActor(checkpoint, signal);
      const { intent } = checkpoint;
      try {
        const operation = await requestJson<Operation>(
          `${root}/project-creations`,
          {
            method: "POST",
            auth: "required",
            signal,
            body: {
              kind: intent.kind,
              sourceFormat: "markdown",
              title: intent.title,
              excerpt: intent.excerpt,
              visibility: intent.visibility,
              publicationStatus: "draft",
              coverRef: intent.coverRef,
              tagIds: intent.tagIds,
              idempotencyKey: checkpoint.key,
            },
          },
        );
        validateOperation(checkpoint, operation);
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
          localStorage.removeItem(
            storageKey(checkpoint.actorId, checkpoint.intent.kind),
          );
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
    validateOperation(checkpoint, updated);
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
        detail.project.management.sourceFormat !== "markdown" ||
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
