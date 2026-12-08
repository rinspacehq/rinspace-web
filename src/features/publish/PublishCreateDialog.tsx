import {
  AnimateButton,
  Dialog,
  DialogBody,
  DialogClose,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  Icon,
  Select,
} from "components/ui";
import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";

import ImageCropDialog from "@/components/ImageCropDialog";
import TagPicker from "@/components/TagPicker";
import { formatNumber } from "@/i18n/format";
import { resolveLocale } from "@/i18n/resolveLocale";
import { useFeatureTranslation } from "@/i18n/useFeatureTranslation";
import {
  createContent,
  isContentModerationSubmission,
} from "@/services/domains/article";
import { uploadAnswerFile } from "@/services/domains/publication";
import { messageFromError } from "@/services/errors";
import type { BookTOCItem } from "@/services/feed";
import { getCurrentAuthUser, type RinspaceUser } from "@/services/phoneAuth";
import { uploadCoverFile } from "@/services/profile";
import { openGiteaPath } from "@/utils/giteaPaths";
import { openOnlineEditorProject } from "@/utils/onlineEditor";
import { bookWorkspacePath, contentPath } from "@/utils/routes";
import { extractPDFTOC, renderPDFCover } from "@/utils/pdfToc";

import { latexArticleInitialSource } from "./latexArticleTemplate";
import { typstCreationEnabled } from "./typstFeature";
import {
  beginMarkdownCreation,
  completeMarkdownCreation,
  MarkdownCreationError,
  markdownCreatedProject,
  readMarkdownCreation,
  runMarkdownCreation,
  type MarkdownCreationCheckpoint,
} from "./managedMarkdownCreation";
import {
  readArticleEditorPreference,
  writeArticleEditorPreference,
} from "./articleEditorPreference";

import "./publish-dialog.css";

export type PublishDialogMode =
  | "blog"
  | "typst-blog"
  | "markdown-blog"
  | "latex-book"
  | "typst-book"
  | "markdown-book"
  | "pdf-book";

type PublishCreateDialogProps = {
  open: boolean;
  mode: PublishDialogMode;
  user: RinspaceUser | null;
  onClose(): void;
};

type PendingCoverCrop = {
  imageUrl: string;
  fileName: string;
};

type ArticleVisibility = "open" | "private";
type ArticlePublicationState = "published" | "draft";

export function articleCreationPublishingState(
  visibility: ArticleVisibility,
  publicationState: ArticlePublicationState,
) {
  return {
    status:
      publicationState === "draft"
        ? ("draft" as const)
        : visibility === "open"
          ? ("published" as const)
          : ("private" as const),
    repositoryStatus: publicationState,
    sourceVisibility: visibility,
  };
}

const DIALOG_META: Record<
  PublishDialogMode,
  {
    aspect: number;
    outputWidth: number;
    outputHeight: number;
    ratioLabel: string;
  }
> = {
  blog: {
    aspect: 16 / 9,
    outputWidth: 1600,
    outputHeight: 900,
    ratioLabel: "16:9",
  },
  "typst-blog": {
    aspect: 16 / 9,
    outputWidth: 1600,
    outputHeight: 900,
    ratioLabel: "16:9",
  },
  "markdown-blog": {
    aspect: 16 / 9,
    outputWidth: 1600,
    outputHeight: 900,
    ratioLabel: "16:9",
  },
  "latex-book": {
    aspect: 2 / 3,
    outputWidth: 900,
    outputHeight: 1350,
    ratioLabel: "2:3",
  },
  "typst-book": {
    aspect: 2 / 3,
    outputWidth: 900,
    outputHeight: 1350,
    ratioLabel: "2:3",
  },
  "markdown-book": {
    aspect: 2 / 3,
    outputWidth: 900,
    outputHeight: 1350,
    ratioLabel: "2:3",
  },
  "pdf-book": {
    aspect: 2 / 3,
    outputWidth: 900,
    outputHeight: 1350,
    ratioLabel: "2:3",
  },
};

const MODE_TRANSLATION_KEYS: Record<
  PublishDialogMode,
  | "blog"
  | "typstBlog"
  | "markdownBlog"
  | "latexBook"
  | "typstBook"
  | "markdownBook"
  | "pdfBook"
> = {
  blog: "blog",
  "typst-blog": "typstBlog",
  "markdown-blog": "markdownBlog",
  "latex-book": "latexBook",
  "typst-book": "typstBook",
  "markdown-book": "markdownBook",
  "pdf-book": "pdfBook",
};

const MANAGED_CREATION_ISSUE_KEYS = {
  unavailable: "tagCreation.status.progressUnavailable",
  projectNotReady: "tagCreation.status.progressUnavailable",
  invalidProject: "tagCreation.status.progressUnavailable",
  accountChanged: "publishDialog.create.managed.errors.accountChanged",
  storage: "publishDialog.create.managed.errors.storage",
  publishFailed: "publishDialog.create.managed.errors.publishFailed",
} as const;

function latexArticleInitialBody() {
  return [
    "[[RIN_WRITER]]",
    '<h2 id="introduction">Introduction</h2>',
    "<p>Start writing the article here.</p>",
    "[[/RIN_WRITER]]",
    "",
    "[[RIN_SOURCE]]",
    latexArticleInitialSource,
    "[[/RIN_SOURCE]]",
  ].join("\n");
}

export default function PublishCreateDialog({
  open,
  mode,
  user,
  onClose,
}: PublishCreateDialogProps) {
  const navigate = useNavigate();
  const { t, i18n } = useFeatureTranslation("creation");
  const currentTranslation = useRef(t);
  currentTranslation.current = t;
  const locale = resolveLocale(i18n.resolvedLanguage || i18n.language, []);
  const meta = DIALOG_META[mode];
  const modeTranslationKey = MODE_TRANSLATION_KEYS[mode];
  const isBook =
    mode !== "blog" && mode !== "typst-blog" && mode !== "markdown-blog";
  const isMarkdown = mode === "markdown-blog" || mode === "markdown-book";
  const isPdf = mode === "pdf-book";

  const [title, setTitle] = useState("");
  const [editorPreference, setEditorPreference] = useState(
    readArticleEditorPreference,
  );
  const [excerpt, setExcerpt] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [coverUrl, setCoverUrl] = useState("");
  const [visibility, setVisibility] = useState<ArticleVisibility>("open");
  const [publicationState, setPublicationState] =
    useState<ArticlePublicationState>("published");
  const [pendingCoverCrop, setPendingCoverCrop] =
    useState<PendingCoverCrop | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pdfUrl, setPdfUrl] = useState("");
  const [pdfFilename, setPdfFilename] = useState("");
  const [pdfToc, setPdfToc] = useState<BookTOCItem[]>([]);
  const [pdfUploading, setPdfUploading] = useState(false);
  const [pdfTocStatus, setPdfTocStatus] = useState("");
  const [pdfCoverStatus, setPdfCoverStatus] = useState("");
  const [checkpoint, setCheckpoint] =
    useState<MarkdownCreationCheckpoint | null>(null);
  const [checkpointError, setCheckpointError] = useState(false);
  const creationController = useRef<AbortController | null>(null);

  useEffect(() => () => creationController.current?.abort(), []);

  useEffect(() => {
    creationController.current?.abort();
    creationController.current = null;
    if (!open) return;
    setTitle("");
    setEditorPreference((current) => readArticleEditorPreference(current));
    setExcerpt("");
    setTags([]);
    setCoverUrl("");
    setVisibility("open");
    setPublicationState("published");
    setPendingCoverCrop(null);
    setCoverUploading(false);
    setCreating(false);
    setError("");
    setNotice("");
    setPdfUrl("");
    setPdfFilename("");
    setPdfToc([]);
    setPdfUploading(false);
    setPdfTocStatus("");
    setPdfCoverStatus("");
    setCheckpoint(null);
    setCheckpointError(false);
    if (isMarkdown && user?.id) {
      try {
        const pending = readMarkdownCreation(
          user.id,
          isBook ? "book" : "article",
        );
        setCheckpoint(pending);
        if (pending) {
          const { intent } = pending;
          setTitle(intent.title);
          setExcerpt(intent.excerpt);
          setTags(intent.tagIds);
          setCoverUrl(intent.coverRef);
          setVisibility(intent.visibility);
          setPublicationState(intent.publicationStatus);
          setEditorPreference(intent.editorPreference);
        }
      } catch {
        setCheckpointError(true);
        setError(
          currentTranslation.current(
            "publishDialog.create.managed.errors.storage",
          ),
        );
      }
    }
  }, [open, mode, user?.id, isMarkdown, isBook]);

  const busy = creating || coverUploading || pdfUploading;
  const fieldsLocked = creating || Boolean(checkpoint) || checkpointError;
  const closeBlocked =
    coverUploading || pdfUploading || (creating && !isMarkdown);

  const closeDialog = () => {
    if (closeBlocked) return;
    creationController.current?.abort();
    if (pendingCoverCrop) {
      URL.revokeObjectURL(pendingCoverCrop.imageUrl);
      setPendingCoverCrop(null);
    }
    onClose();
  };

  const openMarkdownProject = (pending: MarkdownCreationCheckpoint) => {
    const project = markdownCreatedProject(pending);
    completeMarkdownCreation(pending);
    onClose();
    if (
      pending.intent.kind === "article" &&
      pending.intent.editorPreference === "git"
    ) {
      openGiteaPath(project.owner, project.repository);
    } else {
      openOnlineEditorProject(
        project.owner,
        project.repository,
        pending.intent.kind === "article",
      );
    }
  };

  const openCreatedDraft = async () => {
    if (!checkpoint || creating) return;
    try {
      const actor = await getCurrentAuthUser();
      if (actor?.id !== checkpoint.actorId)
        throw new MarkdownCreationError("accountChanged");
      openMarkdownProject(checkpoint);
    } catch (openError) {
      setError(
        openError instanceof MarkdownCreationError
          ? t(MANAGED_CREATION_ISSUE_KEYS[openError.issue])
          : messageFromError(openError, "creation.contentCreateFailed"),
      );
    }
  };

  const changeCover = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError(t("publishDialog.cover.imageOnly"));
      return;
    }
    if (pendingCoverCrop) {
      URL.revokeObjectURL(pendingCoverCrop.imageUrl);
    }
    setError("");
    setNotice("");
    setPendingCoverCrop({
      imageUrl: URL.createObjectURL(file),
      fileName: file.name || `${mode}-cover.jpg`,
    });
  };

  const closeCoverCrop = () => {
    if (coverUploading) return;
    if (pendingCoverCrop) {
      URL.revokeObjectURL(pendingCoverCrop.imageUrl);
      setPendingCoverCrop(null);
    }
  };

  const uploadCroppedCover = async (file: File) => {
    if (!pendingCoverCrop) return;
    if (!user) {
      setError(t("publishPage.validation.signInToUploadCover"));
      setNotice("");
      return;
    }
    setCoverUploading(true);
    setError("");
    setNotice(t("publishDialog.cover.uploading"));
    try {
      const uploaded = await uploadCoverFile(user, file);
      setCoverUrl(uploaded.fileID);
      setNotice(t("publishDialog.cover.uploaded"));
      URL.revokeObjectURL(pendingCoverCrop.imageUrl);
      setPendingCoverCrop(null);
    } catch (uploadError) {
      setError(messageFromError(uploadError, "creation.coverUploadFailed"));
      setNotice("");
    } finally {
      setCoverUploading(false);
    }
  };

  const uploadPDF = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setError(t("publishDialog.pdf.fileOnly"));
      return;
    }
    if (file.size > 80 * 1024 * 1024) {
      setError(t("publishDialog.pdf.tooLarge"));
      return;
    }
    setPdfUploading(true);
    setError("");
    setPdfTocStatus(t("publishDialog.pdf.extractingToc"));
    setPdfCoverStatus(
      coverUrl.trim()
        ? t("publishDialog.pdf.keepingCover")
        : t("publishDialog.pdf.generatingCover"),
    );
    setPdfToc([]);
    try {
      try {
        const toc = await extractPDFTOC(file);
        setPdfToc(toc);
        setPdfTocStatus(
          toc.length
            ? t("publishDialog.pdf.tocExtracted", {
                count: toc.length,
                displayCount: formatNumber(locale, toc.length),
              })
            : t("publishDialog.pdf.tocUnavailable"),
        );
      } catch {
        setPdfToc([]);
        setPdfTocStatus(t("publishDialog.pdf.tocUnavailable"));
      }
      if (!coverUrl.trim()) {
        try {
          const coverFile = await renderPDFCover(file);
          const cover = await uploadAnswerFile("post", coverFile);
          setCoverUrl(cover);
          setPdfCoverStatus(t("publishDialog.pdf.coverGenerated"));
        } catch {
          setPdfCoverStatus(t("publishDialog.pdf.coverUnavailable"));
        }
      }
      const url = await uploadAnswerFile("post_attachment", file);
      setPdfUrl(url);
      setPdfFilename(file.name);
    } catch (uploadError) {
      setError(messageFromError(uploadError, "creation.pdfUploadFailed"));
      setPdfTocStatus("");
      setPdfCoverStatus("");
    } finally {
      setPdfUploading(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || creating) return;
    if (
      (mode === "typst-blog" || mode === "typst-book") &&
      !typstCreationEnabled
    )
      return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError(t("publishDialog.create.titleRequired"));
      return;
    }
    if (!isBook && !excerpt.trim()) {
      setError(t("publishDialog.create.excerptRequired"));
      return;
    }
    if (isPdf && !pdfUrl) {
      setError(t("publishDialog.create.pdfRequired"));
      return;
    }
    setCreating(true);
    setError("");
    setNotice(t(`publishDialog.create.creating.${modeTranslationKey}`));
    try {
      if (isMarkdown) {
        if (!user.id || creationController.current || checkpointError) return;
        const controller = new AbortController();
        creationController.current = controller;
        try {
          const pending =
            checkpoint ||
            beginMarkdownCreation(user.id, {
              kind: isBook ? "book" : "article",
              title: trimmedTitle,
              excerpt: excerpt.trim(),
              visibility,
              publicationStatus: publicationState,
              coverRef: coverUrl,
              tagIds: tags.slice(0, 6),
              editorPreference: isBook ? "online" : editorPreference,
            });
          setCheckpoint(pending);
          await runMarkdownCreation(pending, controller.signal, (stage) => {
            if (!controller.signal.aborted)
              setNotice(
                t(
                  stage === "preparing"
                    ? "publishDialog.create.creatingAction"
                    : "publishPage.actions.publishing",
                ),
              );
          });
          if (!controller.signal.aborted) openMarkdownProject(pending);
        } catch (createError) {
          if (controller.signal.aborted) return;
          setCheckpoint(
            readMarkdownCreation(user.id, isBook ? "book" : "article"),
          );
          setError(
            createError instanceof MarkdownCreationError
              ? t(MANAGED_CREATION_ISSUE_KEYS[createError.issue])
              : messageFromError(createError, "creation.contentCreateFailed"),
          );
          setNotice("");
        } finally {
          if (creationController.current === controller)
            creationController.current = null;
          if (!controller.signal.aborted) setCreating(false);
        }
        return;
      }
      if (mode === "blog" || mode === "typst-blog") {
        const saved = await createContent({
          type: "blog",
          ...articleCreationPublishingState(visibility, publicationState),
          title: trimmedTitle,
          excerpt: excerpt.trim(),
          tags: tags.slice(0, 6),
          coverUrl,
          editor: mode === "typst-blog" ? "typst" : "rin",
          body: mode === "typst-blog" ? "" : latexArticleInitialBody(),
        });
        if (isContentModerationSubmission(saved)) {
          setNotice(
            t(
              `publishDialog.create.moderation.${saved.state === "rejected" ? "rejected" : saved.state === "published" ? "published" : "pending"}`,
            ),
          );
          setCreating(false);
          return;
        }
        setCreating(false);
        onClose();
        if (editorPreference === "online") {
          openOnlineEditorProject("a", saved.id);
        } else {
          openGiteaPath("a", saved.id);
        }
        return;
      }
      const saved = await createContent({
        type: "book",
        title: trimmedTitle,
        body: "",
        excerpt: excerpt.trim(),
        tags: tags.slice(0, 6),
        coverUrl,
        book: {
          kind: mode === "typst-book" ? "typst" : "original",
          bookTitle: trimmedTitle,
          authors: [],
          pdfUrl: pdfUrl || undefined,
          pdfFilename: pdfFilename || undefined,
          toc: pdfToc,
        },
      });
      if (isContentModerationSubmission(saved)) {
        setNotice(
          t(
            `publishDialog.create.moderation.${saved.state === "rejected" ? "rejected" : saved.state === "published" ? "published" : "pending"}`,
          ),
        );
        setCreating(false);
        return;
      }
      setCreating(false);
      onClose();
      navigate(
        isPdf
          ? contentPath("book", saved.id, saved.title)
          : bookWorkspacePath(saved.id),
      );
    } catch (submitError) {
      setError(messageFromError(submitError, "creation.contentCreateFailed"));
      setNotice("");
      setCreating(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeDialog();
      }}
    >
      <DialogPortal>
        <DialogOverlay className="rin-ui-overlay" />
        <DialogBody
          className="auth-dialog latex-blog-dialog publish-create-dialog"
          aria-describedby={undefined}
        >
          <div className="auth-dialog-head">
            <DialogTitle className="auth-dialog-title">
              {t(`publishDialog.create.titles.${modeTranslationKey}`)}
            </DialogTitle>
            <DialogClose asChild>
              <AnimateButton
                unstyled
                type="button"
                aria-label={t("publishDialog.create.close")}
                disabled={closeBlocked}
              >
                <Icon name="x-lg" />
              </AnimateButton>
            </DialogClose>
          </div>
          <form
            className="auth-dialog-form latex-blog-dialog-form"
            onSubmit={submit}
          >
            <label>
              <span>{t("publishDialog.fields.title")}</span>
              <input
                type="text"
                value={title}
                maxLength={120}
                disabled={fieldsLocked}
                onChange={(event) => setTitle(event.currentTarget.value)}
              />
            </label>
            <label>
              <span>{t("publishDialog.fields.excerpt")}</span>
              <textarea
                value={excerpt}
                maxLength={240}
                rows={3}
                disabled={fieldsLocked}
                onChange={(event) => setExcerpt(event.currentTarget.value)}
              />
            </label>
            <div className="latex-blog-field">
              <span>{t("publishDialog.fields.tags")}</span>
              <TagPicker
                value={tags}
                valueMode={isMarkdown ? "id" : "slug"}
                disabled={fieldsLocked}
                max={6}
                placeholder={t("publishDialog.fields.tagPlaceholder")}
                createMode="add"
                onChange={setTags}
              />
            </div>
            {!isBook ? (
              <div
                className="publish-dialog-publication-row"
                role="group"
                aria-label={t("publishDialog.create.publishingOptions")}
              >
                <label>
                  <span>{t("publishDialog.create.visibility")}</span>
                  <Select
                    className="publish-dialog-publication-select"
                    value={visibility}
                    disabled={fieldsLocked}
                    aria-label={t("publishDialog.create.visibility")}
                    onChange={(event) =>
                      setVisibility(
                        event.currentTarget.value === "private"
                          ? "private"
                          : "open",
                      )
                    }
                  >
                    <option value="open">
                      {t("publishDialog.create.public")}
                    </option>
                    <option value="private">
                      {t("publishDialog.create.private")}
                    </option>
                  </Select>
                </label>
                <label>
                  <span>{t("publishDialog.create.publicationState")}</span>
                  <Select
                    className="publish-dialog-publication-select"
                    value={publicationState}
                    disabled={fieldsLocked}
                    aria-label={t("publishDialog.create.publicationState")}
                    onChange={(event) =>
                      setPublicationState(
                        event.currentTarget.value === "draft"
                          ? "draft"
                          : "published",
                      )
                    }
                  >
                    <option value="published">
                      {t("publishDialog.create.published")}
                    </option>
                    <option value="draft">
                      {t("publishDialog.create.draft")}
                    </option>
                  </Select>
                </label>
              </div>
            ) : null}
            <div className="latex-blog-cover-row">
              <div
                className={`latex-blog-cover-preview ${isBook ? "publish-dialog-book-cover" : ""}`}
              >
                {coverUrl ? (
                  <img src={coverUrl} alt="" />
                ) : (
                  <span>{meta.ratioLabel}</span>
                )}
              </div>
              <label className="latex-blog-cover-upload">
                <Icon name="image" />
                <span>
                  {coverUrl
                    ? t("publishDialog.cover.replace")
                    : t("publishDialog.cover.upload")}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={busy || fieldsLocked}
                  onChange={changeCover}
                />
              </label>
              {coverUrl ? (
                <AnimateButton
                  unstyled
                  type="button"
                  className="latex-blog-cover-remove"
                  disabled={busy || fieldsLocked}
                  onClick={() => setCoverUrl("")}
                >
                  {t("publishDialog.cover.remove")}
                </AnimateButton>
              ) : null}
            </div>
            {isPdf ? (
              <div className="publish-dialog-pdf-row">
                <label className="latex-blog-cover-upload">
                  <Icon name="filetype-pdf" />
                  <span>
                    {pdfUrl
                      ? t("publishDialog.pdf.replace")
                      : t("publishDialog.pdf.upload")}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    disabled={busy || fieldsLocked}
                    onChange={uploadPDF}
                  />
                </label>
                {pdfFilename ? (
                  <span className="publish-dialog-pdf-name">{pdfFilename}</span>
                ) : null}
                {pdfTocStatus ? (
                  <span className="publish-dialog-pdf-status">
                    {pdfTocStatus}
                  </span>
                ) : null}
                {pdfCoverStatus ? (
                  <span className="publish-dialog-pdf-status">
                    {pdfCoverStatus}
                  </span>
                ) : null}
              </div>
            ) : null}
            {error ? (
              <p className="auth-dialog-error" role="alert">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p
                className="auth-dialog-status"
                role="status"
                aria-live="polite"
              >
                {notice}
              </p>
            ) : null}
            <div className="auth-dialog-actions">
              {!isBook ? (
                <label className="publish-dialog-editor-choice">
                  <span>{t("publishDialog.create.editor")}</span>
                  <Select
                    value={editorPreference}
                    disabled={busy}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      if (value !== "online" && value !== "git") return;
                      setEditorPreference(value);
                      writeArticleEditorPreference(value);
                    }}
                  >
                    <option value="online">
                      {t("publishDialog.create.online")}
                    </option>
                    <option value="git">Git</option>
                  </Select>
                </label>
              ) : null}
              <div className="publish-dialog-footer-actions">
                {isMarkdown &&
                checkpoint?.operation?.state === "ready" &&
                !creating ? (
                  <AnimateButton
                    unstyled
                    type="button"
                    className="auth-dialog-link"
                    onClick={() => void openCreatedDraft()}
                  >
                    {t("publishDialog.create.managed.openDraft")}
                  </AnimateButton>
                ) : null}
                <AnimateButton
                  unstyled
                  type="button"
                  className="auth-dialog-link"
                  disabled={closeBlocked}
                  onClick={closeDialog}
                >
                  {t("common:actions.cancel")}
                </AnimateButton>
                <AnimateButton
                  unstyled
                  type="submit"
                  disabled={busy || checkpointError}
                >
                  {creating
                    ? t("publishDialog.create.creatingAction")
                    : checkpoint
                      ? t("publishDialog.create.managed.continueAction")
                      : t("publishDialog.create.createAction")}
                </AnimateButton>
              </div>
            </div>
          </form>
        </DialogBody>
      </DialogPortal>
      {pendingCoverCrop ? (
        <ImageCropDialog
          open
          imageUrl={pendingCoverCrop.imageUrl}
          title={t(
            isBook
              ? "publishDialog.cover.cropBook"
              : "publishDialog.cover.cropBlog",
          )}
          aspect={meta.aspect}
          cropShape="rect"
          outputWidth={meta.outputWidth}
          outputHeight={meta.outputHeight}
          outputFileName={pendingCoverCrop.fileName}
          busy={coverUploading}
          error={error}
          onCancel={closeCoverCrop}
          onConfirm={uploadCroppedCover}
        />
      ) : null}
    </Dialog>
  );
}
