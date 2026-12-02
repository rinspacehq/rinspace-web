import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/compat";
import { useFeatureTranslation } from "@/i18n/useFeatureTranslation";
import {
  getPasswordSettingsStatus, IdentityHttpError, isPasswordLoginAvailable,
  saveLoginPassword, startPasswordSettingsChallenge,
  type PasswordSettingsChallenge, type PasswordSettingsStatus,
} from "@/services/phoneAuth";
import LoginPasswordField from "./LoginPasswordField";

export default function LoginPasswordSettings() {
  const { t } = useFeatureTranslation("settings");
  const location = useLocation();
  const section = useRef<HTMLElement>(null);
  const running = useRef(false);
  const [available, setAvailable] = useState(false);
  const [status, setStatus] = useState<PasswordSettingsStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"send" | "save" | null>(null);
  const [challenge, setChallenge] = useState<PasswordSettingsChallenge | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const [clock, setClock] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const resendIn = Math.max(0, Math.ceil((resendAt - clock) / 1000));
  const returnPath: unknown = location.state?.passwordReturn;
  const safeReturn = typeof returnPath === "string" && returnPath.startsWith("/") &&
    !returnPath.startsWith("//") && !/[\\\r\n]/.test(returnPath) ? returnPath : "";

  const reload = useCallback(async (cancelled: () => boolean = () => false) => {
    try {
      const enabled = await isPasswordLoginAvailable();
      if (cancelled() || !enabled) return;
      setAvailable(true);
      setLoadFailed(false);
      const next = await getPasswordSettingsStatus();
      if (!cancelled()) setStatus(next);
    } catch {
      if (!cancelled()) setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void reload(() => cancelled);
    return () => { cancelled = true; };
  }, [reload]);

  useEffect(() => {
    if (location.hash !== "#login-password" || !status?.phone) return;
    setOpen(true);
    section.current?.focus();
  }, [location.hash, status?.phone]);

  useEffect(() => {
    if (!open || !resendAt) return;
    const tick = () => setClock(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [open, resendAt]);

  const clearForm = () => {
    setOpen(false);
    setPassword("");
    setCode("");
    setChallenge(null);
    setError("");
  };

  const startCountdown = (seconds: number) => {
    const now = Date.now();
    setClock(now);
    setResendAt(now + seconds * 1000);
  };

  const send = async () => {
    if (running.current || Date.now() < resendAt) return;
    running.current = true;
    setBusy("send");
    setError("");
    setNotice("");
    try {
      const next = await startPasswordSettingsChallenge();
      setChallenge(next);
      setCode("");
      startCountdown(next.retryAfter);
      setNotice(t("password.sent"));
    } catch (failure) {
      if (failure instanceof IdentityHttpError && failure.code === "rate_limited") {
        startCountdown(failure.payload?.retryAfter || 60);
        setError(t("password.limited"));
      } else {
        setError(t("password.sendFailed"));
      }
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (running.current) return;
    setError("");
    setNotice("");
    if (!challenge) {
      setError(t("password.sendFirst"));
      return;
    }
    if (Date.now() >= Date.parse(challenge.expiresAt)) {
      setChallenge(null);
      setError(t("password.expired"));
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setError(t("password.invalidCode"));
      return;
    }
    const length = Array.from(password).length;
    if (length < 8 || length > 64) {
      setError(t("password.policy"));
      return;
    }
    const saved = () => {
      setStatus((previous) => ({ ...previous, enabled: true }));
      clearForm();
      setNotice(t(status?.enabled ? "password.updated" : "password.saved"));
    };
    running.current = true;
    setBusy("save");
    try {
      await saveLoginPassword(challenge.id, code, password);
      saved();
    } catch (failure) {
      const reason = failure instanceof IdentityHttpError ? failure.code : "";
      if (reason === "password.code_invalid") {
        setError(t("password.invalidCode"));
        return;
      }
      if (reason === "password.code_expired") {
        setChallenge(null);
        setError(t("password.expired"));
        return;
      }
      const outcome = await getPasswordSettingsStatus(challenge.id).catch(() => null);
      if (outcome?.change === "completed") {
        saved();
        return;
      }
      if (outcome?.change === "failed") {
        setChallenge(null);
        setCode("");
      }
      setError(t(reason === "password.policy" ? "password.policyRejected"
        : outcome?.change === "verifying" || outcome?.change === "saving" ? "password.pending"
        : outcome?.change === "failed" ? "password.sendAgain"
        : "password.saveFailed"));
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  if (!available) return null;
  return (
    <section className="panel settings-form login-password-settings" id="login-password" ref={section} tabIndex={-1}
      aria-labelledby="login-password-heading">
      <div className="login-password-settings-row">
        <div>
          <h2 id="login-password-heading">{t("password.heading")}</h2>
          {status && <p>{t(status.enabled ? "password.enabled" : "password.disabled")}</p>}
        </div>
        {!open && status?.phone && (
          <Button type="button" variant="outline-secondary" onClick={() => { setOpen(true); setNotice(""); }}>
            {t(status.enabled ? "password.change" : "password.set")}
          </Button>
        )}
        {loadFailed && (
          <Button type="button" variant="outline-secondary" onClick={() => void reload()}>{t("password.retry")}</Button>
        )}
      </div>
      {loadFailed && <p role="alert">{t("password.loadFailed")}</p>}
      {status && !status.phone && <p>{t("password.noPhone")}</p>}
      {open && status?.phone && (
        <form className="login-password-settings-form" onSubmit={(event) => void save(event)}>
          <p id="login-password-phone">{t("password.phone", { phone: status.phone })}</p>
          <div className="login-password-settings-code">
            <label htmlFor="login-password-code">{t("password.code")}</label>
            <input type="text" inputMode="numeric" autoComplete="one-time-code" id="login-password-code"
              aria-describedby="login-password-phone" value={code} disabled={busy !== null}
              onChange={(event) => setCode(event.currentTarget.value.replace(/\s/g, ""))} />
            <Button type="button" variant="outline-secondary" disabled={busy !== null || resendIn > 0} onClick={() => void send()}>
              {busy === "send" ? t("password.sending") : resendIn > 0 ? t("password.resendIn", { seconds: resendIn }) : t("password.send")}
            </Button>
          </div>
          <LoginPasswordField id="login-password-new" label={t("password.new")} value={password} onChange={setPassword}
            showLabel={t("password.show")} hideLabel={t("password.hide")} autoComplete="new-password"
            describedBy="login-password-rules" disabled={busy !== null} />
          <p id="login-password-rules">{t("password.rules")}</p>
          {error && <p className="login-password-settings-error" role="alert">{error}</p>}
          <div className="login-password-settings-actions">
            <Button type="submit" className="primary-button" disabled={busy !== null}>
              {t(busy === "save" ? "password.saving" : "password.save")}
            </Button>
            <Button type="button" variant="outline-secondary" disabled={busy !== null}
              onClick={() => { clearForm(); setNotice(""); }}>{t("password.cancel")}</Button>
          </div>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
      {safeReturn && !open && <Link to={safeReturn}>{t("password.return")}</Link>}
    </section>
  );
}
