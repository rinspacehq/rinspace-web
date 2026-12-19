import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Link } from 'react-router-dom';
import AvatarImage from '@/components/AvatarImage';
import { AnimateHoverCard, AnimateHoverCardContent, AnimateHoverCardTrigger } from '@/components/ui';
import { GiftLabel, giftByName } from '@/features/wallet/TipGifts';
import { useFeatureTranslation } from '@/i18n/useFeatureTranslation';
import { loadWorkParticipants, type InteractionKind, type WorkParticipant } from '@/services/domains/workParticipants';
import { profilePath } from '@/utils/routes';
import './participants.css';

type Props = { postID: string; kind: InteractionKind };

// A single reader can leave more than one comment on a work.
function rowKey(person: WorkParticipant) {
  return person.commentId ?? person.handle;
}

function ParticipantList({ postID, kind }: Props) {
  const { t } = useFeatureTranslation('common');
  const [people, setPeople] = useState<WorkParticipant[]>([]);
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<'loading' | 'failed' | 'more' | 'done'>('loading');
  useEffect(() => {
    const request = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => request.abort(), 8000);
    setStatus('loading');
    void loadWorkParticipants(postID, kind, offset, request.signal).then(page => {
      if (!active) return;
      setPeople(previous => {
        const rows = new Map(previous.map(person => [rowKey(person), person]));
        for (const person of page.items) rows.set(rowKey(person), person);
        return Array.from(rows.values());
      });
      setStatus(page.hasMore ? 'more' : 'done');
    }).catch(() => { if (active) setStatus('failed'); }).finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); request.abort(); };
  }, [postID, kind, offset, retry]);

  return <>
    <h3>{t(`participants.${kind}`)}</h3>
    <div className="work-people-scroll">
      {people.map(person => (
        <div className="work-person" key={rowKey(person)}>
          <Link to={profilePath(person.handle)} title={`@${person.handle}`}>
            <span className="work-person-avatar"><AvatarImage src={person.avatar} fallback={Array.from(person.name)[0]} /></span>
            <span className="work-person-label">
              <span>{person.name}</span>
              {person.name !== person.handle && <small>@{person.handle}</small>}
            </span>
          </Link>
          {kind === 'rating' && <span className="work-person-score">
            <span aria-hidden="true">★</span> {t('participants.points', { score: person.score })}
          </span>}
          {kind === 'comment' && <p className="work-person-comment" dir="auto">{person.excerpt}</p>}
          {kind === 'tip' && <div className="work-person-gifts">
            {person.gifts?.map(entry => {
              const gift = giftByName(entry.gift);
              return gift && <span key={gift.name}><GiftLabel gift={gift} /><b>×{entry.count}</b></span>;
            })}
          </div>}
        </div>
      ))}
      {status === 'done' && !people.length && <p>{t('participants.empty')}</p>}
      {status === 'loading' && <p role="status">{t('loading')}</p>}
      {status === 'failed' && <button type="button" onClick={() => setRetry(n => n + 1)}>{t('participants.retry')}</button>}
      {status === 'more' && <button type="button" onClick={() => setOffset(n => n + 12)}>{t('participants.more')}</button>}
    </div>
  </>;
}

export default function WorkParticipants({ postID, kind, children, disabled = false }: Props & { children: ReactElement | null; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const hold = useRef<number | undefined>(undefined);
  const held = useRef(false);
  // Restoring focus from the tip dialog must not reopen the preview.
  const ignoreFocus = useRef(false);
  const start = useRef({ x: 0, y: 0 });
  const cancelHold = () => window.clearTimeout(hold.current);
  useEffect(() => () => window.clearTimeout(hold.current), []);
  useEffect(() => {
    setOpen(false);
    if (disabled) ignoreFocus.current = true;
  }, [postID, kind, disabled]);
  if (!children) return null;
  return <AnimateHoverCard open={open && !disabled} openDelay={220} closeDelay={145} onOpenChange={next => { if (!next || (!disabled && !ignoreFocus.current)) setOpen(next); }}>
    <AnimateHoverCardTrigger asChild
      onPointerEnter={() => { if (!disabled) ignoreFocus.current = false; }}
      onBlur={() => { if (!disabled) ignoreFocus.current = false; }}
      onPointerDown={event => {
        ignoreFocus.current = true;
        cancelHold();
        held.current = false;
        if (event.pointerType !== 'touch') return;
        start.current = { x: event.clientX, y: event.clientY };
        hold.current = window.setTimeout(() => { held.current = true; setOpen(true); }, 450);
      }}
      onPointerMove={event => {
        if (Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancelHold();
      }}
      onPointerCancel={cancelHold} onPointerUp={cancelHold}
      onContextMenu={event => { if (held.current) event.preventDefault(); }}
      onClickCapture={event => {
        cancelHold();
        if (held.current && event.detail !== 0) {
          event.preventDefault(); event.stopPropagation(); held.current = false;
        } else {
          ignoreFocus.current = true;
          setOpen(false);
        }
      }}
    >{children}</AnimateHoverCardTrigger>
    <AnimateHoverCardContent className={`work-people work-people-${kind}`} side="bottom" align="center"
      onClick={event => event.stopPropagation()}
      sideOffset={7} collisionPadding={12} hideWhenDetached>
      <ParticipantList key={`${postID}:${kind}`} postID={postID} kind={kind} />
    </AnimateHoverCardContent>
  </AnimateHoverCard>;
}
