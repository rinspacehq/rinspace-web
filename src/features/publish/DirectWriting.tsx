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

type Mode = Exclude<PublishDialogMode, "pdf-book">;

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
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState<
    "accountChanged" | "storage" | "unavailable" | null
  >(null);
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
        <DialogOverlay className="rin-ui-overlay" />
        <DialogBody
          className="auth-dialog publish-create-dialog"
          aria-describedby={undefined}
        >
          <div className="auth-dialog-head">
            <DialogTitle className="auth-dialog-title">
              {error
                ? t("publishDialog.create.managed.continueAction")
                : t("publishDialog.create.creatingAction")}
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
