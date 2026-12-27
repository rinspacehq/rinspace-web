import { useEffect, useState } from 'react';
import { Button, Modal } from '@/components/ui/compat';
import { useFeatureTranslation } from '@/i18n/useFeatureTranslation';
import {
  issueTemporaryPassword,
  revokeTemporaryPassword,
  type TemporaryPassword,
} from '@/services/phoneAuth';
import './TemporaryPasswordDialog.css';

type Props = { targetUid: string; name: string; onClose(): void };

export default function TemporaryPasswordDialog({ targetUid, name, onClose }: Props) {
  const { t, i18n } = useFeatureTranslation('admin');
  const [issued, setIssued] = useState<TemporaryPassword | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [revoked, setRevoked] = useState(false);

  useEffect(() => {
    if (!issued) return;
    const timer = window.setTimeout(
      () => {
        setIssued(null);
        setCopied(false);
        setError(t('temporaryPassword.expired'));
      },
      Math.max(0, Date.parse(issued.expiresAt) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [issued, t]);

  async function issue() {
    if (busy || issued || revoked) return;
    setBusy(true);
    setError('');
    try {
      setIssued(await issueTemporaryPassword(targetUid));
    } catch {
      setError(t('temporaryPassword.failed'));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await revokeTemporaryPassword(targetUid);
      setIssued(null);
      setRevoked(true);
    } catch {
      setError(t('temporaryPassword.failed'));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!issued || Date.parse(issued.expiresAt) <= Date.now()) return;
    try {
      await navigator.clipboard.writeText(issued.password);
      setCopied(true);
      setError('');
    } catch {
      setError(t('temporaryPassword.copyFailed'));
    }
  }

  return (
    <Modal
      show
      centered
      className="admin-temporary-password"
      onHide={() => {
        if (!busy) onClose();
      }}
      backdrop={busy ? 'static' : true}
      keyboard={!busy}
    >
      <Modal.Header closeButton={!busy}>
        <Modal.Title>{t('temporaryPassword.title')}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Modal.Description>{t('temporaryPassword.target', { name, uid: targetUid })}</Modal.Description>
        {revoked ? (
          <p role="status">{t('temporaryPassword.revoked')}</p>
        ) : issued ? (
          <>
            <p>
              {t('temporaryPassword.how', {
                time: new Date(issued.expiresAt).toLocaleString(i18n.language),
              })}
            </p>
            <code dir="ltr">{issued.password}</code>
          </>
        ) : (
          <p>{t('temporaryPassword.verify')}</p>
        )}
        {error && (
          <p role="alert" className="auth-dialog-error">
            {error}
          </p>
        )}
      </Modal.Body>
      <Modal.Footer>
        {!revoked && (
          <Button type="button" disabled={busy} onClick={() => void revoke()}>
            {t('temporaryPassword.revoke')}
          </Button>
        )}
        {revoked && (
          <Button type="button" onClick={onClose}>
            {t('temporaryPassword.close')}
          </Button>
        )}
        {issued ? (
          <Button type="button" variant="primary" disabled={busy} onClick={() => void copy()}>
            {copied ? t('temporaryPassword.copied') : t('temporaryPassword.copy')}
          </Button>
        ) : (
          !revoked && (
            <Button type="button" variant="primary" disabled={busy} onClick={() => void issue()}>
              {busy ? t('temporaryPassword.busy') : t('temporaryPassword.issue')}
            </Button>
          )
        )}
      </Modal.Footer>
    </Modal>
  );
}
