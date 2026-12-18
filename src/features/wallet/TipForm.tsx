import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui';
import { useFeatureTranslation } from '@/i18n/useFeatureTranslation';
import { loadWalletPolicy, loadWalletSummary, previewWalletTip, createWalletTip, WalletCommandError } from './api';
import { readPendingTip, savePendingTip, clearPendingTip, type PendingTip } from './pendingTip';
import type { WalletPublicPolicy } from './publicPolicy';
import type { WalletTipPreview, WalletOperation } from './response';
import { GiftLabel, TipGifts, type TipGift } from './TipGifts';
import './tip.css';

export interface TipTarget { readonly contentType: 'blog' | 'book'; readonly postID: string; readonly authorUid?: string }
type TipMessage = 'previewUnavailable' | 'tipUnknown' | 'tipRejected' | 'errors:wallet.tipDenied'
  | 'errors:wallet.tipLimit' | 'errors:wallet.tipUnavailable' | 'errors:authentication.required' | 'errors:generic';

function previewFailure(error: unknown): TipMessage {
  if (!(error instanceof WalletCommandError)) return 'errors:generic';
  switch (error.code) {
    case 'PERMISSION_DENIED': return 'errors:wallet.tipDenied';
    case 'UNAUTHENTICATED': return 'errors:authentication.required';
    case 'DAILY_LIMIT': return 'errors:wallet.tipLimit';
    case 'RECIPIENT_RESTRICTED':
    case 'CONTENT_UNAVAILABLE': return 'errors:wallet.tipUnavailable';
    case 'CONFIRMATION_STALE': return 'previewUnavailable';
    default: return 'errors:generic';
  }
}

type PolicyState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: WalletPublicPolicy };
// Authentication/CSRF denial can happen BEFORE a previously committed command
// is looked up. It must not permit abandoning an unresolved original request.
const definiteRejections = new Set(['CONFIRMATION_STALE', 'INSUFFICIENT_AVAILABLE', 'DAILY_LIMIT', 'BALANCE_LIMIT', 'INVALID_AMOUNT', 'RATE_LIMITED', 'CONTENT_UNAVAILABLE', 'RECIPIENT_RESTRICTED']);

// Callers key by UID and content identity. No target means recovery only.
export default function TipForm({ uid, target, onCompleted }: { uid: string; target?: TipTarget; onCompleted?: (gift: TipGift | null) => void }) {
  const { t } = useFeatureTranslation('wallet');
  const [policy, setPolicy] = useState<PolicyState>({ status: 'loading' });
  const [revision, setRevision] = useState(0);
  const [gift, setGift] = useState<TipGift | null>(null);
  const [available, setAvailable] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [shortfall, setShortfall] = useState(false);
  const [preview, setPreview] = useState<WalletTipPreview | null>(null);
  const [pending, setPending] = useState<PendingTip | null>(null);
  const [result, setResult] = useState<WalletOperation | null>(null);
  const [message, setMessage] = useState<TipMessage | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const active = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const ownWork = target?.authorUid === uid;
  const contentType = target?.contentType, postID = target?.postID;
  useEffect(() => {
    active.current = true;
    try { setPending(readPendingTip(uid)); } catch { setStorageFailed(true); }
    return () => { active.current = false; controller.current?.abort(); };
  }, [uid]);
  useEffect(() => {
    if (!postID || ownWork) return;
    let alive = true;
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 15000);
    setPolicy({ status: 'loading' });
    setAvailable(null);
    // A failed balance read must not turn an unknown balance into zero.
    void loadWalletSummary(request.signal).then(summary => {
      if (alive) setAvailable(summary.ordinary.available);
    }).catch(() => undefined);
    void loadWalletPolicy(request.signal).then(value => { if (alive) setPolicy({ status: 'ready', value }); })
      .catch(() => { if (alive) setPolicy({ status: 'error' }); });
    return () => { alive = false; clearTimeout(timeout); request.abort(); };
  }, [uid, postID, contentType, ownWork, revision]);

  async function showPreview(choice: TipGift) {
    if (ownWork || lock.current || pending || storageFailed || !target || policy.status !== 'ready' || !policy.value.tip.enabled) return;
    if (BigInt(choice.quantity) > BigInt(policy.value.tip.single_limit ?? '0')) return;
    if (choice === gift && (checking || (preview && Date.parse(preview.expires_at) > Date.now()))) return;
    controller.current?.abort();
    setGift(choice);
    setShortfall(false);
    setMessage(null);
    setPreview(null);
    const request = new AbortController();
    controller.current = request;
    if (available !== null && BigInt(choice.quantity) > BigInt(available)) {
      setChecking(false);
      return;
    }
    setChecking(true);
    const timeout = window.setTimeout(() => request.abort(), 15000);
    try {
      const value = await previewWalletTip(uid, crypto.randomUUID(), target.contentType, target.postID, choice.quantity, request.signal);
      // A slow preview for a previous choice must never arm the current button.
      if (active.current && controller.current === request) setPreview(value);
    } catch (error) {
      if (active.current && controller.current === request) {
        if (error instanceof WalletCommandError && error.code === 'INSUFFICIENT_AVAILABLE') setShortfall(true);
        else setMessage(previewFailure(error));
      }
    } finally {
      clearTimeout(timeout);
      if (active.current && controller.current === request) setChecking(false);
    }
  }

  async function submit(original?: PendingTip) {
    if (lock.current || storageFailed) return;
    if (!original && (pending || checking || !preview || gift?.quantity !== preview.quantity)) return;
    if (!original && preview && Date.parse(preview.expires_at) <= Date.now()) { setPreview(null); setMessage('previewUnavailable'); return; }
    let identity: PendingTip;
    try {
      if (original) identity = original;
      else if (preview) identity = { key: crypto.randomUUID(), preview: preview.preview_id };
      else return;
      savePendingTip(uid, identity); // Persist before the money POST.
    } catch { setStorageFailed(true); return; }
    setPending(identity); setMessage(null); lock.current = true; setBusy(true);
    const request = new AbortController(); controller.current = request;
    const timeout = window.setTimeout(() => request.abort(), 15000);
    try {
      const value = await createWalletTip(uid, identity.key, identity.preview, request.signal);
      if (!active.current) return;
      clearPendingTip(uid, identity);
      setResult(value); setPending(null); setPreview(null);
      onCompleted?.(gift);
    } catch (error: unknown) {
      if (active.current) setMessage(error instanceof WalletCommandError && definiteRejections.has(error.code) ? 'tipRejected' : 'tipUnknown');
    } finally { clearTimeout(timeout); lock.current = false; if (active.current) setBusy(false); }
  }
  function resetRejected() {
    if (message !== 'tipRejected' || !pending || busy) return;
    try { clearPendingTip(uid, pending); setPending(null); setGift(null); setShortfall(false); setPreview(null); setMessage(null); setRevision(v => v + 1); }
    catch { setStorageFailed(true); }
  }
  if (!target && !pending && !result && !storageFailed) return null;
  const selection = gift && <div className="wallet-tip-selection">
    <GiftLabel gift={gift} />
    <strong>{gift.quantity} {t('ordinary')}</strong>
  </div>;

  function renderContent() {
    if (storageFailed) return <p role="alert">{t('conversionStorageError')}</p>;
    if (result) return <section role="status">
      <h2>{t('tipCompleted')}</h2>
      {selection}
      <code>{result.operation_id}</code>
      <Link to="/wallet?view=statements">{t('views.statements')}</Link>
    </section>;
    if (pending && !(busy && preview)) return <section>
      <h2>{t('tipPending')}</h2>
      <p>{t('tipPendingHelp')}</p>
      <code>{pending.key}</code>
      <Button disabled={busy} onClick={() => void submit(pending)}>
        {t(busy ? 'conversionSubmitting' : 'conversionRetryOriginal')}
      </Button>
      {message === 'tipRejected' && <Button disabled={busy} onClick={resetRejected}>{t('conversionNewPreview')}</Button>}
    </section>;
    if (!target) return null;
    if (ownWork) return <p role="status">{t('errors:wallet.selfTip')}</p>;
    if (policy.status === 'loading') return <><TipGifts /><p role="status">{t('loading')}</p></>;
    if (policy.status === 'error') return <section role="alert">
      <p>{t('unavailable')}</p>
      <Button onClick={() => setRevision(v => v + 1)}>{t('retry')}</Button>
    </section>;
    if (!policy.value.tip.enabled) return <p>{t('notOpen')}</p>;
    const insufficient = shortfall || (gift && available !== null && BigInt(gift.quantity) > BigInt(available));
    return <>
      <TipGifts limit={policy.value.tip.single_limit} selected={gift} select={busy ? undefined : showPreview} />
      <div className="wallet-tip-context" role="status">
        {insufficient ? t('tipShort') : preview ? <>
          <span title={preview.recipient.display_name}>{t('tipRecipient', { name: preview.recipient.display_name })}</span>
          <span title={preview.content.title}>{preview.content.title}</span>
        </> : t('tipRule')}
      </div>
      <div className="wallet-tip-actions">
        <span>{t('tipAvailable')} <b>{available ?? '—'}</b> {t('ordinary')}</span>
        {insufficient && policy.value.recharge.enabled
          ? <Link className="wallet-tip-top-up" to="/wallet?view=recharge">{t('views.recharge')}</Link>
          : <Button className="wallet-tip-send" disabled={busy || checking || !preview || !!insufficient}
              onClick={() => void submit()}>
              {busy ? t('conversionSubmitting') : t('tipSend')}
              {!busy && gift && ` · ${gift.quantity} ${t('ordinary')}`}
            </Button>}
      </div>
    </>;
  }

  return <section className="wallet-tip-form" aria-busy={busy || checking}>
    {message && <p role="alert">{t(message)}</p>}
    {renderContent()}
  </section>;
}
