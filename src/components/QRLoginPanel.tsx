import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { QRCodeCanvas } from "qrcode.react";
import {
  cancelQRLogin,
  completeQRLogin,
  createQRLogin,
  getQRLoginStatus,
  IdentityHttpError,
} from "@/services/phoneAuth";
import type { QRLoginChallenge } from "@/services/phoneAuth";

type State = "loading" | "waiting" | "connecting" | "finishing" | "expired" | "failed" | "limited";

export default function QRLoginPanel({ showHeading, onComplete }: { showHeading: boolean; onComplete: () => Promise<void> }) {
  const { t } = useTranslation("auth");
  const latestComplete = useRef(onComplete);
  const [revision, refresh] = useState(0);
  const [challenge, setChallenge] = useState<QRLoginChallenge>();
  const [state, setState] = useState<State>("loading");

  useEffect(() => { latestComplete.current = onComplete; }, [onComplete]);

  useEffect(() => {
    const controller = new AbortController();
    let current: QRLoginChallenge | undefined;
    let timer = 0;
    let redeemed = false;

    function later() {
      timer = window.setTimeout(() => void poll(), 2_000);
    }

    async function poll() {
      if (!current || controller.signal.aborted) return;
      if (Date.now() >= Date.parse(current.expiresAt)) {
        setState("expired");
        return;
      }
      try {
        const status = await getQRLoginStatus(current, controller.signal);
        if (controller.signal.aborted) return;
        if (status === "approved") {
          setState("finishing");
          const user = await completeQRLogin(current, controller.signal);
          if (controller.signal.aborted) return;
          if (!user) throw new Error("QR login session was not restored");
          redeemed = true;
          await latestComplete.current();
          return;
        }
        setState("waiting");
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof IdentityHttpError && (error.status === 410 || error.status === 403)) {
          setState("expired");
          return;
        }
        setState("connecting");
      }
      later();
    }

    setState("loading");
    setChallenge(undefined);
    void createQRLogin(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      current = result;
      setChallenge(result);
      setState("waiting");
      later();
    }).catch(error => {
      if (!controller.signal.aborted) setState(error instanceof IdentityHttpError && error.status === 429 ? "limited" : "failed");
    });

    return () => {
      controller.abort();
      window.clearTimeout(timer);
      if (current && !redeemed) void cancelQRLogin(current).catch(() => undefined);
    };
  }, [revision]);

  const ready = challenge && (state === "waiting" || state === "connecting" || state === "finishing");
  return (
    <div className="rin-auth-qr">
      {showHeading && <h3>{t("qr.method")}</h3>}
      {ready && <>
        <QRCodeCanvas
          value={`https://rinspace.com/#app-login=${challenge.code}`}
          size={176} level="M" marginSize={4} title={t("qr.image")}
          role="img" aria-label={t("qr.image")}
        />
        <p className="rin-auth-qr__match">{t("qr.match", { code: challenge.pairingCode })}</p>
      </>}
      {state !== "waiting" && (
        <p className="auth-dialog-status rin-auth-dialog__status" role="status">{t(`qr.${state}`)}</p>
      )}
      {(state === "expired" || state === "failed" || state === "limited") && (
        <div className="auth-dialog-actions rin-auth-dialog__actions">
          <button type="button" onClick={() => refresh(value => value + 1)}>{t("qr.generate")}</button>
        </div>
      )}
    </div>
  );
}
