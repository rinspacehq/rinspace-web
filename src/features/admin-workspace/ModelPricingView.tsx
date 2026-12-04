import { useFeatureTranslation } from "@/i18n/useFeatureTranslation";
import { useSearchParams } from "react-router-dom";
import { Button } from "components/ui";

import { WalletPolicyPanel, RinAIPricePanel } from "./WalletPolicyPanel";
import { RinAgentAdminPanel } from "./RinAgentAdminPanel";

const sections = ["agent", "chat", "reader", "recharge", "usage"] as const;

export function ModelPricingView({
  uid,
  canConfigure,
}: {
  uid: string;
  canConfigure: boolean;
}) {
  const { t } = useFeatureTranslation("admin");
  const [params, setParams] = useSearchParams();
  const section =
    sections.find((value) => value === params.get("pricingSection")) || "agent";
  return (
    <main className="admin-refunds-view admin-model-pricing-view">
      <header className="admin-refunds-heading">
        <div>
          <h1>{t("pricing.title")}</h1>
          <p>{t("pricing.description")}</p>
        </div>
      </header>
      <nav
        className="admin-pricing-navigation"
        aria-label={t("pricing.sectionsLabel")}
      >
        {sections.map((value) => (
          <Button
            key={value}
            variant={section === value ? "secondary" : "ghost"}
            aria-current={section === value ? "page" : undefined}
            onClick={() =>
              setParams((current) => {
                const next = new URLSearchParams(current);
                next.set("pricingSection", value);
                return next;
              })
            }
          >
            {t(`pricing.sections.${value}`)}
          </Button>
        ))}
      </nav>
      {section === "recharge" ? (
        <WalletPolicyPanel key={uid} uid={uid} canConfigure={canConfigure} />
      ) : section === "chat" ? (
        <RinAIPricePanel key={uid} uid={uid} canConfigure={canConfigure} />
      ) : (
        <RinAgentAdminPanel
          key={`${uid}:${section}`}
          uid={uid}
          canConfigure={canConfigure}
          section={section}
        />
      )}
    </main>
  );
}
