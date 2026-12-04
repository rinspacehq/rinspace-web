import {
  AnimateFilter,
  AnimateShieldCheck,
  AnimateTerminal,
  Badge,
  Button,
  Surface,
} from "components/ui";

import type { AdminWorkspaceAccess } from "./access";
import { adminViewLabel } from "./labels";
import type { AdminView } from "./queryState";
import { useFeatureTranslation } from "@/i18n/useFeatureTranslation";

export function AdminHomeView({
  access,
  onViewChange,
}: {
  access: AdminWorkspaceAccess;
  onViewChange(view: AdminView): void;
}) {
  const { t } = useFeatureTranslation("admin");
  return (
    <section
      className="admin-workspace-view admin-home-view"
      aria-label={t("home.title")}
    >
      <header className="admin-refunds-heading">
        <h1>{t("home.title")}</h1>
      </header>
      <div className="admin-home-list">
        {access.allowedViews
          .filter((view) => view !== "home")
          .map((view) => (
            <Surface className="admin-home-row" key={view}>
              {view === "content" ? (
                <AnimateFilter size={20} aria-hidden="true" />
              ) : view === "review" ? (
                <AnimateShieldCheck size={20} aria-hidden="true" />
              ) : (
                <AnimateTerminal size={20} aria-hidden="true" />
              )}
              <strong>{adminViewLabel(t, view)}</strong>
              <Badge tone="success">{t("shared.available")}</Badge>
              <Button onClick={() => onViewChange(view)} variant="ghost">
                {t("shared.open")}
              </Button>
            </Surface>
          ))}
      </div>
    </section>
  );
}
