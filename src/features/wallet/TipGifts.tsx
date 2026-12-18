import { publicEnv } from '@/app/config/env';
import { useTheme } from '@/app/providers/ThemeProvider';
import { useFeatureTranslation } from '@/i18n/useFeatureTranslation';

const gifts = [
  { name: 'cloud', image: 'cloud', quantity: '1' },
  { name: 'pillow', image: 'pillow', quantity: '5' },
  { name: 'lantern', image: 'wish-lantern', quantity: '10' },
  { name: 'snow', image: 'snow-globe', quantity: '20' },
  { name: 'crystal', image: 'crystal', quantity: '50' },
  { name: 'music', image: 'music-box', quantity: '100' },
] as const;

export type TipGift = typeof gifts[number];

export function giftByName(name?: string) {
  return gifts.find(gift => gift.name === name);
}

export function GiftLabel({ gift }: { gift: TipGift }) {
  const { resolved } = useTheme();
  const { t } = useFeatureTranslation('wallet');
  return <>
    <img src={`${publicEnv.publicBasePath || ''}/assets/rin-gifts/${resolved}/${gift.image}.svg`}
      width={52} height={52} alt="" />
    <span>{t(`gifts.${gift.name}`)}</span>
  </>;
}

export function TipGifts({ limit, selected, select }: {
  limit?: string;
  selected?: TipGift | null;
  select?: (gift: TipGift) => void;
}) {
  const { t } = useFeatureTranslation('wallet');
  const maximum = BigInt(limit ?? '0');
  return <div className="wallet-tip-gifts">
    {gifts.map(gift => (
      <button key={gift.name} type="button" className="wallet-tip-gift"
        aria-pressed={gift === selected}
        disabled={!select || BigInt(gift.quantity) > maximum}
        onClick={() => select?.(gift)}>
        <GiftLabel gift={gift} />
        <span className="wallet-tip-price"><b>{gift.quantity}</b> {t('ordinary')}</span>
      </button>
    ))}
  </div>;
}
