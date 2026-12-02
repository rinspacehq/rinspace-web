import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import "./LoginPasswordField.css";

type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  showLabel: string;
  hideLabel: string;
  autoComplete: "current-password" | "new-password";
  disabled?: boolean;
  describedBy?: string;
};

export default function LoginPasswordField({
  id, value, onChange, label, showLabel, hideLabel, autoComplete, disabled, describedBy,
}: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="login-password-field">
      <label htmlFor={id}>{label}</label>
      <div className="login-password-input">
        <input
          id={id}
          name="password"
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          disabled={disabled}
          aria-describedby={describedBy}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
        <button
          type="button"
          className="login-password-visibility"
          aria-label={visible ? hideLabel : showLabel}
          disabled={disabled}
          onClick={() => setVisible((value) => !value)}
        >
          {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      </div>
    </div>
  );
}
