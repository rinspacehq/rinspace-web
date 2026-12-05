import { useEffect, useId, useState } from "react";
import { Input, Select } from "components/ui";
import { useFeatureTranslation } from "@/i18n/useFeatureTranslation";
import { agentQuotaFields, type AgentQuotaFieldName } from "./agentPolicyForm";

export function AgentQuotaField({
  field,
  label,
  value,
  onChange,
  error,
  resetKey,
}: {
  field: AgentQuotaFieldName;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  resetKey: string;
}) {
  const { t } = useFeatureTranslation("admin");
  const id = useId();
  const [custom, setCustom] = useState(false);
  useEffect(() => setCustom(false), [resetKey]);
  const rule = agentQuotaFields[field];
  const useCustom =
    custom || !rule.options.some((option) => String(option) === value);
  const describedBy = error ? `${id}-error` : undefined;
  return (
    <div className="admin-agent-field" data-policy-field={field}>
      <label htmlFor={id}>{label}</label>
      <Select
        id={id}
        value={useCustom ? "custom" : value}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        onChange={(event) => {
          const selected = event.currentTarget.value;
          setCustom(selected === "custom");
          if (selected !== "custom") onChange(selected);
        }}
      >
        {rule.options.map((option) => (
          <option key={option} value={option}>
            {option.toLocaleString()}
          </option>
        ))}
        <option value="custom">{t("agent.custom")}</option>
      </Select>
      {useCustom ? (
        <label>
          {t("agent.customValue", { label })}
          <Input
            inputMode="numeric"
            value={value}
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        </label>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="admin-refunds-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
