import { useEffect, useRef } from "react";
import { Button, useNoticeToasts } from "components/ui";
import { useFeatureTranslation } from "@/i18n/useFeatureTranslation";

// Keep the same command identity when retrying an unchanged, unconfirmed save.
export function useSettingsCommandKey() {
  const command = useRef({ fingerprint: "", key: "" });
  return (input: unknown) => {
    const fingerprint = JSON.stringify(input);
    if (command.current.fingerprint !== fingerprint) {
      command.current = { fingerprint, key: crypto.randomUUID() };
    }
    return command.current.key;
  };
}

export function useAdminSettingsGuard(dirty: boolean) {
  const { t } = useFeatureTranslation("admin");
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const navigate = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const navigation = target?.closest(
        "a[href], .admin-workspace-sidebar button, .admin-pricing-navigation button, .admin-content-management [role=tab]",
      );
      if (
        !navigation ||
        navigation.getAttribute("aria-current") === "page" ||
        navigation.getAttribute("data-state") === "active"
      )
        return;
      if (!window.confirm(t("settings.leaveConfirm"))) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty, t]);
}

export function AdminSettingsActions({
  dirty,
  busy,
  error,
  success,
  onDiscard,
  onReload,
}: {
  dirty: boolean;
  busy: boolean;
  error?: string;
  success?: string;
  onDiscard(): void;
  onReload?(): void;
}) {
  const { t } = useFeatureTranslation("admin");
  useNoticeToasts({ settingsError: error, settingsSuccess: success });
  return (
    <div className="admin-settings-actions">
      <div className="admin-settings-feedback">
        {error ? (
          <p role="alert" className="admin-refunds-error">
            {error}
          </p>
        ) : (
          <p role="status">
            {busy
              ? t("shared.saving")
              : dirty
                ? t("settings.unsaved")
                : success || t("settings.upToDate")}
          </p>
        )}
      </div>
      <div className="admin-settings-buttons">
        {error && onReload ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              if (!dirty || window.confirm(t("settings.leaveConfirm")))
                onReload();
            }}
          >
            {t("shared.refresh")}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !dirty}
          onClick={onDiscard}
        >
          {t("shared.cancel")}
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !dirty}>
          {t(busy ? "shared.saving" : "shared.save")}
        </Button>
      </div>
    </div>
  );
}
