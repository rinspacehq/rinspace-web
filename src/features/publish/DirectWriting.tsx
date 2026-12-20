import { useEffect, useState } from "react";
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogBody,
  DialogTitle,
  DialogClose,
  AnimateButton,
  Icon,
} from "components/ui";
import { publicAsset } from "@/app/config/env";
import { useFeatureTranslation } from "@/i18n/useFeatureTranslation";
import {
  onlineEditorProjectPath,
  navigateToOnlineEditorPath,
} from "@/utils/onlineEditor";
import type { PublishDialogMode } from "./PublishCreateDialog";
import {
  beginMarkdownCreation,
  completeMarkdownCreation,
  runMarkdownCreation,
  MarkdownCreationError,
} from "./managedMarkdownCreation";

import "./publish-dialog.css";

type Mode = Exclude<PublishDialogMode, "pdf-book">;

const illustrations = ["a1", "a2", "a3"];
const lastIllustrationKey = "rinspace:writing:last-illustration";

function nextIllustration() {
  try {
    const last = localStorage.getItem(lastIllustrationKey) ?? "";
    return illustrations[(illustrations.indexOf(last) + 1) % illustrations.length];
  } catch {
    return illustrations[0];
  }
}

export function startWriting(actor: string, mode: Mode) {
  const kind = mode.endsWith("-book") ? "book" : "article";
  const sourceFormat = mode.startsWith("typst-")
    ? "typst"
    : mode.startsWith("markdown-")
      ? "markdown"
      : "latex";
  return beginMarkdownCreation(actor, {
    kind,
    sourceFormat,
    title: "",
    excerpt: "",
    visibility: "private",
    publicationStatus: "draft",
    coverRef: "",
    tagIds: [],
    editorPreference: "online",
  });
}

export default function DirectWriting({
  actor,
  mode,
  onClose,
}: {
  actor: string;
  mode: Mode;
  onClose(): void;
}) {
  const { t } = useFeatureTranslation("creation");
  const [illustration] = useState(nextIllustration);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState<
    "accountChanged" | "storage" | "unavailable" | null
  >(null);

  // Remember the displayed choice, so retries and Strict Mode never advance it twice.
  useEffect(() => {
    try {
      localStorage.setItem(lastIllustrationKey, illustration);
    } catch {
      // An optional visual preference must never block writing.
    }
  }, [illustration]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(null);
    void (async () => {
      const pending = startWriting(actor, mode);
      const project = await runMarkdownCreation(pending, signal, () => {});
      signal.throwIfAborted();
      const url = onlineEditorProjectPath(
        project.owner,
        project.repository,
        mode === "markdown-blog",
      );
      const target =
        mode === "markdown-book"
          ? url + "&file=%2Fchapters%2Fchapter-01.md"
          : url;
      navigateToOnlineEditorPath(target);
      completeMarkdownCreation(pending);
    })().catch((cause) => {
      if (!signal.aborted)
        setError(
          cause instanceof MarkdownCreationError &&
            (cause.issue === "accountChanged" || cause.issue === "storage")
            ? cause.issue
            : "unavailable",
        );
    });
    return () => controller.abort();
  }, [actor, mode, retry]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay
          className={error ? "rin-ui-overlay" : "rin-ui-overlay writing-night"}
        />
        <DialogBody
          className={
            error ? "auth-dialog publish-create-dialog" : "writing-pending"
          }
          onOpenAutoFocus={(event) => {
            if (!error && event.target instanceof HTMLElement) {
              event.preventDefault();
              event.target.focus({ preventScroll: true });
            }
          }}
          preserveLayoutDuringMotion
          aria-describedby={undefined}
        >
          <div className={error ? "auth-dialog-head" : "writing-scene"}>
            <DialogTitle
              className={error ? "auth-dialog-title" : "writing-title"}
              aria-label={error ? undefined : t("publishDialog.create.creatingAction")}
            >
              {error ? (
                t("publishDialog.create.managed.continueAction")
              ) : (
                <span className="writing-wish" role="status">
                  <img
                    src={publicAsset(`/assets/rin-praying/${illustration}.webp`)}
                    alt=""
                    width={168}
                    height={168}
                  />
                  <span className="writing-caption">
                    {t("publishDialog.create.prayer")}
                    <span aria-hidden="true" lang="en">
                      Now Loading…
                    </span>
                  </span>
                  <span className="writing-petals" aria-hidden="true">
                    <i /><i /><i /><i /><i /><i />
                  </span>
                </span>
              )}
            </DialogTitle>
            <DialogClose asChild>
              <AnimateButton
                unstyled
                type="button"
                aria-label={t("publishDialog.create.close")}
              >
                <Icon name="x-lg" />
              </AnimateButton>
            </DialogClose>
          </div>
          {error && (
            <>
              <p className="auth-dialog-error" role="alert">
                {error === "unavailable"
                  ? t("tagCreation.status.progressUnavailable")
                  : t(`publishDialog.create.managed.errors.${error}`)}
              </p>
              <AnimateButton
                type="button"
                onClick={() => setRetry((n) => n + 1)}
              >
                {t("publishDialog.create.managed.continueAction")}
              </AnimateButton>
            </>
          )}
        </DialogBody>
      </DialogPortal>
    </Dialog>
  );
}
