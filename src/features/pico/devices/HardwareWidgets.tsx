import React, { useEffect, useState } from 'react';
import { Bluetooth, HardDrive } from 'lucide-react';
import { tr } from '../../../lib/i18n';
import { resolveItemTag } from '../../../components/ui/ItemTag';
import { calculateCodesAndPrices } from '../../../lib/utils';
import { DEFAULT_EXCHANGE_RATE } from '../../../lib/consts';

function useClock12() {
  const fmt = () => {
    const d = new Date();
    const h = d.getHours();
    const h12 = h % 12 || 12;
    const m = String(d.getMinutes()).padStart(2, '0');
    return { time: `${h12}:${m}`, mer: h >= 12 ? 'PM' : 'AM' };
  };
  const [clock, setClock] = useState(fmt);
  useEffect(() => {
    const id = setInterval(() => setClock(fmt()), 30_000);
    return () => clearInterval(id);
  }, []);
  return clock;
}

export interface HwStatusBarProps {
  compact?: boolean;
  batteryPct?: number | null;
  charging?: boolean;
  rssi?: number | null;
  bleState?: number | null;
  sdPresent?: boolean | null;
  online?: boolean;
  extraRight?: React.ReactNode;
}

/** Authentic CoreS3 / StickS3 top status strip: 12h clock, SD, BLE, 4-bar Wi-Fi, battery cell. */
export const HwStatusBar: React.FC<HwStatusBarProps> = ({
  compact = false,
  batteryPct,
  charging = false,
  rssi,
  bleState,
  sdPresent,
  online = false,
  extraRight,
}) => {
  const { time, mer } = useClock12();
  const hasBat = typeof batteryPct === 'number' && batteryPct >= 0 && batteryPct <= 100;
  const batColor = !hasBat ? '#64748B' : charging ? '#22C55E' : batteryPct >= 35 ? '#22C55E' : batteryPct >= 15 ? '#F59E0B' : '#EF4444';
  const wifiBars = rssi == null ? (online ? 3 : 0) : rssi > -55 ? 4 : rssi > -65 ? 3 : rssi > -75 ? 2 : 1;
  const bleColor = bleState === 4 ? '#3B82F6' : bleState === 2 || bleState === 3 ? '#F59E0B' : '#64748B';

  return (
    <div className={`hw-statusbar${compact ? ' hw-statusbar--compact' : ''}`}>
      <span className="inline-flex items-baseline gap-1">
        <span>{time}</span>
        <span style={{ color: '#9CA3AF', fontSize: compact ? 8.5 : 9.5 }}>{mer}</span>
      </span>
      <span className="hw-statusbar__right">
        {extraRight}
        {sdPresent != null && (
          <HardDrive size={compact ? 10 : 12} color={sdPresent ? '#22C55E' : '#64748B'} aria-label={tr('SD Card')} />
        )}
        {bleState != null && bleState > 0 && (
          <Bluetooth size={compact ? 10 : 12} color={bleColor} aria-label={tr('BLE Scanner')} />
        )}
        <svg width={compact ? 12 : 14} height={compact ? 10 : 11} viewBox="0 0 16 12" aria-label="Wi-Fi">
          {[1, 2, 3, 4].map(i => (
            <rect
              key={i}
              x={(i - 1) * 4 + 1}
              y={12 - i * 2.7}
              width="2.6"
              height={i * 2.7}
              rx="0.6"
              fill={i <= wifiBars ? '#22C55E' : '#4B5563'}
            />
          ))}
        </svg>
        <span className="inline-flex items-center gap-1" style={{ color: batColor }}>
          <svg width={compact ? 16 : 19} height={compact ? 9 : 11} viewBox="0 0 22 12" aria-hidden="true">
            <rect x="0.7" y="0.7" width="18.2" height="10.6" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <rect x="19.8" y="3.6" width="1.8" height="4.8" rx="0.7" fill="currentColor" />
            {hasBat && (
              <rect
                x="2.4"
                y="2.4"
                width={Math.max(1.5, (batteryPct / 100) * 14.8)}
                height="7.2"
                rx="1"
                fill="currentColor"
              />
            )}
          </svg>
          <span>{hasBat ? `${charging ? '+' : ''}${Math.round(batteryPct)}%` : '--'}</span>
        </span>
      </span>
    </div>
  );
};

const STATUS_DOT: Record<string, string> = {
  ready: '#16A34A',
  listo: '#16A34A',
  packed: '#0284C7',
  empacado: '#0284C7',
  printed: '#7C3AED',
  impreso: '#7C3AED',
  sold: '#E11D48',
  vendido: '#E11D48',
};

export interface HwLightStoneCardProps {
  tagId: string;
  item?: any;
  source?: 'robot' | 'stick' | '';
  onSd?: boolean;
  onOpen?: () => void;
  compact?: boolean;
}

/** Authentic Light Stone item card matching CoreS3 display_ui.c and StickS3 card_view.c. */
export const HwLightStoneCard: React.FC<HwLightStoneCardProps> = ({
  tagId,
  item,
  source,
  onSd,
  onOpen,
  compact = false,
}) => {
  const data = item?.data ?? item ?? {};
  const prefix = /^[A-Z]+/.exec(tagId.trim().toUpperCase())?.[0] ?? '';
  const tag = resolveItemTag(data?.vendor_id ? data : { item_id: `${prefix}-0`, book_barcode: tagId });
  const title = data?.shortDescription || data?.short_description || data?.shape || data?.title || tagId;
  const dims = [data?.widthCm ?? data?.width_cm, data?.heightCm ?? data?.height_cm, data?.lengthCm ?? data?.length_cm]
    .filter((v: any) => Number(v) > 0)
    .join('×');
  const weight = Number(data?.weightKg ?? data?.weight_kg) || 0;
  const status = String(data?.status ?? '');
  const dot = STATUS_DOT[status.toLowerCase()] ?? '#64748B';
  const codes = item ? calculateCodesAndPrices(data, DEFAULT_EXCHANGE_RATE, String(data?.workbook || '')) : null;
  const retailWhole = codes && Number(codes.bookRetail) > 0 ? Math.round(Number(codes.bookRetail)) : 0;

  const content = (
    <>
      <span className="hw-lightcard__rail" style={{ backgroundColor: tag.color }} aria-hidden="true" />
      <div className="hw-lightcard__head">
        <span className="hw-lightcard__title">{title}</span>
        <span className="hw-lightcard__vendor" style={{ backgroundColor: tag.color, color: tag.ink }}>
          {prefix || 'ON'}
        </span>
      </div>
      <div className="hw-lightcard__stage">
        <div className="hw-lightcard__meta" style={{ color: '#11161F', fontWeight: 700, fontFamily: 'var(--ui-font-mono)' }}>
          {tagId}
        </div>
        <div className="hw-lightcard__meta">
          {[dims ? `${dims} cm` : '', weight ? `${weight} kg` : '', data?.color || ''].filter(Boolean).join(' · ') ||
            (source === 'stick' ? tr('On stick') : source === 'robot' ? tr('On robot') : tr('Scanned'))}
        </div>
        {!compact && status && (
          <div className="inline-flex items-center gap-1.5 hw-lightcard__meta" style={{ color: '#11161F' }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: dot, display: 'inline-block' }} />
            <span>{status}</span>
          </div>
        )}
      </div>
      <div className="hw-lightcard__dock">
        <span className="hw-lightcard__meta" style={{ fontFamily: 'var(--ui-font-mono)' }}>
          {onSd ? tr('on SD') : source === 'stick' ? 'StickS3' : source === 'robot' ? 'Chan' : 'Onyx'}
        </span>
        <span className="hw-lightcard__retail">{retailWhole > 0 ? String(retailWhole) : '--'}</span>
      </div>
    </>
  );

  if (onOpen) {
    return (
      <button type="button" className="hw-lightcard" onClick={onOpen} aria-label={`${tr('Open item')} ${tagId}`}>
        {content}
      </button>
    );
  }
  return <div className="hw-lightcard">{content}</div>;
};

export interface HwBubbleProps {
  title: string;
  subtitle?: string;
  badgeColor?: string;
  badgeInk?: string;
  icon: React.ReactNode;
  action?: React.ReactNode;
}

/** Authentic hardware notification bubble (#2A3340 slate pill with circular rimmed badge). */
export const HwBubble: React.FC<HwBubbleProps> = ({
  title,
  subtitle,
  badgeColor = '#18798C',
  badgeInk = '#FFFFFF',
  icon,
  action,
}) => (
  <div className="hw-bubble">
    <span className="hw-bubble__badge" style={{ backgroundColor: badgeColor, color: badgeInk }}>
      {icon}
    </span>
    <div className="hw-bubble__body">
      <div className="hw-bubble__title">{title}</div>
      {subtitle && <div className="hw-bubble__sub">{subtitle}</div>}
    </div>
    {action}
  </div>
);

export interface HwFaceSvgProps {
  expression?: string;
  stone?: 'miel' | 'aqua' | 'talan';
  size?: 'chan' | 'stick';
}

/** Gloss Face SVG over a Living Onyx stone backdrop matching CoreS3 / StickS3 expression set. */
export const HwFaceSvg: React.FC<HwFaceSvgProps> = ({
  expression = 'neutral',
  stone = 'aqua',
  size = 'chan',
}) => {
  const e = (expression || 'neutral').toLowerCase();
  const eyeColor = '#0B0D10';
  const irisMap: Record<string, string> = {
    listening: '#22D3EE',
    thinking: '#F59E0B',
    angry: '#EF4444',
    error: '#EF4444',
    love: '#F43F5E',
    eureka: '#FDE047',
    starry: '#FDE047',
    sleepy: '#64748B',
    drowsy: '#64748B',
  };
  const iris = irisMap[e] ?? '#7A5236';

  const drawEye = (cx: number, isRight: boolean) => {
    if (e === 'happy' || e === 'laugh' || e === 'love' || e === 'bliss' || e === 'giggle' || e === 'smile') {
      return <path d={`M ${cx - 20} 108 Q ${cx} 78 ${cx + 20} 108`} stroke={eyeColor} strokeWidth="9" strokeLinecap="round" fill="none" />;
    }
    if (e === 'winking' && isRight) {
      return <path d={`M ${cx - 19} 104 Q ${cx} 86 ${cx + 19} 104`} stroke={eyeColor} strokeWidth="8.5" strokeLinecap="round" fill="none" />;
    }
    if (e === 'sleepy' || e === 'drowsy' || e === 'yawn') {
      return <path d={`M ${cx - 19} 106 L ${cx + 19} 106`} stroke={eyeColor} strokeWidth="8" strokeLinecap="round" />;
    }
    if (e === 'dizzy') {
      return (
        <g stroke={eyeColor} strokeWidth="8" strokeLinecap="round">
          <line x1={cx - 14} y1={90} x2={cx + 14} y2={118} />
          <line x1={cx + 14} y1={90} x2={cx - 14} y2={118} />
        </g>
      );
    }
    const r = e === 'surprised' || e === 'gasp' || e === 'wow' || e === 'scared' || e === 'eureka' ? 21 : 17;
    return (
      <g>
        <circle cx={cx} cy={104} r={r} fill={eyeColor} />
        <path d={`M ${cx - r * 0.55} ${104 + r * 0.35} A ${r * 0.72} ${r * 0.72} 0 0 0 ${cx + r * 0.55} ${104 + r * 0.35}`} fill="none" stroke={iris} strokeWidth="4" strokeLinecap="round" />
        <circle cx={cx - r * 0.3} cy={104 - r * 0.32} r={r * 0.25} fill="#FFFFFF" />
        <circle cx={cx + r * 0.32} cy={104 + r * 0.2} r={r * 0.12} fill="#FFFFFF" opacity="0.8" />
      </g>
    );
  };

  let mouth = <path d="M 138 158 Q 160 164 182 158" stroke={eyeColor} strokeWidth="7.5" strokeLinecap="round" fill="none" />;
  if (e === 'happy' || e === 'laugh' || e === 'love' || e === 'eureka' || e === 'smile' || e === 'giggle' || e === 'winking') {
    mouth = <path d="M 132 148 Q 160 178 188 148" stroke={eyeColor} strokeWidth="8" strokeLinecap="round" fill="none" />;
  } else if (e === 'sad' || e === 'scared' || e === 'error') {
    mouth = <path d="M 136 174 Q 160 152 184 174" stroke={eyeColor} strokeWidth="7.5" strokeLinecap="round" fill="none" />;
  } else if (e === 'angry') {
    mouth = <path d="M 134 168 L 186 160" stroke={eyeColor} strokeWidth="8" strokeLinecap="round" />;
  } else if (e === 'surprised' || e === 'gasp' || e === 'wow' || e === 'yawn') {
    mouth = <ellipse cx={160} cy={162} rx={12} ry={15} fill={eyeColor} />;
  } else if (e === 'speaking') {
    mouth = <ellipse cx={160} cy={160} rx={18} ry={10} fill={eyeColor} />;
  } else if (e === 'curious' || e === 'doubt' || e === 'thinking') {
    mouth = <path d="M 142 162 Q 160 154 178 164" stroke={eyeColor} strokeWidth="7.5" strokeLinecap="round" fill="none" />;
  }

  return (
    <div className={`hw-stone hw-stone--${stone}`} aria-label={tr(expression || 'neutral')}>
      <svg viewBox={size === 'stick' ? '40 48 240 135' : '0 0 320 240'} className="w-full h-full">
        {e === 'angry' && (
          <g stroke={eyeColor} strokeWidth="7" strokeLinecap="round">
            <line x1="78" y1="76" x2="122" y2="92" />
            <line x1="242" y1="76" x2="198" y2="92" />
          </g>
        )}
        {drawEye(104, false)}
        {drawEye(216, true)}
        {mouth}
      </svg>
    </div>
  );
};
