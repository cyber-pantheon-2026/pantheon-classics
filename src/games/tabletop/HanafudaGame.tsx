import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps, LocalizedText } from '../../types/classics';

type CardKind = 'bright' | 'animal' | 'ribbon' | 'chaff';
type RibbonColor = 'red_poetry' | 'blue' | 'plain';

interface HanafudaCard {
  id: string;
  month: number; // 1..12
  kind: CardKind;
  ribbonColor?: RibbonColor;
  special?: 'crane' | 'curtain' | 'moon' | 'rainman' | 'phoenix' | 'sake' | 'boar' | 'deer' | 'butterfly';
  name: LocalizedText;
}

interface MonthMeta {
  month: number;
  flower: LocalizedText;
  skyTop: string;
  skyBottom: string;
  accent: string;
  foliage: string;
}

const MONTH_META: Record<number, MonthMeta> = {
  1: { month: 1, flower: { 'zh-TW': '松', en: 'Pine', ja: '松' }, skyTop: '#1c1830', skyBottom: '#2d3b2d', accent: '#ef4444', foliage: '#166534' },
  2: { month: 2, flower: { 'zh-TW': '梅', en: 'Plum', ja: '梅' }, skyTop: '#2a1830', skyBottom: '#432036', accent: '#f43f5e', foliage: '#881337' },
  3: { month: 3, flower: { 'zh-TW': '櫻', en: 'Cherry', ja: '桜' }, skyTop: '#3b1c36', skyBottom: '#6d294f', accent: '#fbcfe8', foliage: '#db2777' },
  4: { month: 4, flower: { 'zh-TW': '藤', en: 'Wisteria', ja: '藤' }, skyTop: '#1f163b', skyBottom: '#3c2564', accent: '#c084fc', foliage: '#6b21a8' },
  5: { month: 5, flower: { 'zh-TW': '菖蒲', en: 'Iris', ja: '菖蒲' }, skyTop: '#10243d', skyBottom: '#1c425f', accent: '#818cf8', foliage: '#15803d' },
  6: { month: 6, flower: { 'zh-TW': '牡丹', en: 'Peony', ja: '牡丹' }, skyTop: '#2d142c', skyBottom: '#511839', accent: '#fb7185', foliage: '#15803d' },
  7: { month: 7, flower: { 'zh-TW': '萩', en: 'Clover', ja: '萩' }, skyTop: '#2a1816', skyBottom: '#4a231c', accent: '#f97316', foliage: '#9a3412' },
  8: { month: 8, flower: { 'zh-TW': '芒', en: 'Susuki', ja: '芒' }, skyTop: '#1e1028', skyBottom: '#3e1a28', accent: '#fef08a', foliage: '#1f2937' },
  9: { month: 9, flower: { 'zh-TW': '菊', en: 'Mum', ja: '菊' }, skyTop: '#261a10', skyBottom: '#483016', accent: '#fbbf24', foliage: '#b45309' },
  10: { month: 10, flower: { 'zh-TW': '紅葉', en: 'Maple', ja: '紅葉' }, skyTop: '#2d1212', skyBottom: '#5c1c14', accent: '#ef4444', foliage: '#dc2626' },
  11: { month: 11, flower: { 'zh-TW': '柳', en: 'Willow', ja: '柳' }, skyTop: '#0f172a', skyBottom: '#1e293b', accent: '#38bdf8', foliage: '#065f46' },
  12: { month: 12, flower: { 'zh-TW': '桐', en: 'Paulownia', ja: '桐' }, skyTop: '#24180d', skyBottom: '#422c14', accent: '#fde047', foliage: '#14532d' },
};

function buildHanafudaDeck(): HanafudaCard[] {
  const mk = (
    id: string,
    month: number,
    kind: CardKind,
    name: LocalizedText,
    extra?: Partial<HanafudaCard>,
  ): HanafudaCard => ({ id, month, kind, name, ...extra });

  return [
    // 1. Pine (松)
    mk('1-bright', 1, 'bright', { 'zh-TW': '松上鶴', en: 'Pine & Crane', ja: '松に鶴' }, { special: 'crane' }),
    mk('1-ribbon', 1, 'ribbon', { 'zh-TW': '松赤短', en: 'Pine Poetry Ribbon', ja: '松に赤短' }, { ribbonColor: 'red_poetry' }),
    mk('1-chaff1', 1, 'chaff', { 'zh-TW': '松粕一', en: 'Pine Chaff', ja: '松のカス' }),
    mk('1-chaff2', 1, 'chaff', { 'zh-TW': '松粕二', en: 'Pine Chaff', ja: '松のカス' }),
    // 2. Plum (梅)
    mk('2-animal', 2, 'animal', { 'zh-TW': '梅上鴬', en: 'Plum & Warbler', ja: '梅に鴬' }),
    mk('2-ribbon', 2, 'ribbon', { 'zh-TW': '梅赤短', en: 'Plum Poetry Ribbon', ja: '梅に赤短' }, { ribbonColor: 'red_poetry' }),
    mk('2-chaff1', 2, 'chaff', { 'zh-TW': '梅粕一', en: 'Plum Chaff', ja: '梅のカス' }),
    mk('2-chaff2', 2, 'chaff', { 'zh-TW': '梅粕二', en: 'Plum Chaff', ja: '梅のカス' }),
    // 3. Cherry (櫻)
    mk('3-bright', 3, 'bright', { 'zh-TW': '櫻花幕', en: 'Cherry Curtain', ja: '桜に幕' }, { special: 'curtain' }),
    mk('3-ribbon', 3, 'ribbon', { 'zh-TW': '櫻赤短', en: 'Cherry Poetry Ribbon', ja: '桜に赤短' }, { ribbonColor: 'red_poetry' }),
    mk('3-chaff1', 3, 'chaff', { 'zh-TW': '櫻粕一', en: 'Cherry Chaff', ja: '桜のカス' }),
    mk('3-chaff2', 3, 'chaff', { 'zh-TW': '櫻粕二', en: 'Cherry Chaff', ja: '桜のカス' }),
    // 4. Wisteria (藤)
    mk('4-animal', 4, 'animal', { 'zh-TW': '藤杜鵑', en: 'Wisteria Cuckoo', ja: '藤に不如帰' }),
    mk('4-ribbon', 4, 'ribbon', { 'zh-TW': '藤短冊', en: 'Wisteria Ribbon', ja: '藤に短冊' }, { ribbonColor: 'plain' }),
    mk('4-chaff1', 4, 'chaff', { 'zh-TW': '藤粕一', en: 'Wisteria Chaff', ja: '藤のカス' }),
    mk('4-chaff2', 4, 'chaff', { 'zh-TW': '藤粕二', en: 'Wisteria Chaff', ja: '藤のカス' }),
    // 5. Iris (菖蒲)
    mk('5-animal', 5, 'animal', { 'zh-TW': '菖蒲八橋', en: 'Iris & Bridge', ja: '菖蒲に八橋' }),
    mk('5-ribbon', 5, 'ribbon', { 'zh-TW': '菖蒲短冊', en: 'Iris Ribbon', ja: '菖蒲に短冊' }, { ribbonColor: 'plain' }),
    mk('5-chaff1', 5, 'chaff', { 'zh-TW': '菖蒲粕一', en: 'Iris Chaff', ja: '菖蒲のカス' }),
    mk('5-chaff2', 5, 'chaff', { 'zh-TW': '菖蒲粕二', en: 'Iris Chaff', ja: '菖蒲のカス' }),
    // 6. Peony (牡丹)
    mk('6-animal', 6, 'animal', { 'zh-TW': '牡丹蝴蝶', en: 'Peony & Butterfly', ja: '牡丹に蝶' }, { special: 'butterfly' }),
    mk('6-ribbon', 6, 'ribbon', { 'zh-TW': '牡丹青短', en: 'Peony Blue Ribbon', ja: '牡丹に青短' }, { ribbonColor: 'blue' }),
    mk('6-chaff1', 6, 'chaff', { 'zh-TW': '牡丹粕一', en: 'Peony Chaff', ja: '牡丹のカス' }),
    mk('6-chaff2', 6, 'chaff', { 'zh-TW': '牡丹粕二', en: 'Peony Chaff', ja: '牡丹のカス' }),
    // 7. Bush Clover (萩)
    mk('7-animal', 7, 'animal', { 'zh-TW': '萩間野豬', en: 'Clover & Boar', ja: '萩に猪' }, { special: 'boar' }),
    mk('7-ribbon', 7, 'ribbon', { 'zh-TW': '萩短冊', en: 'Clover Ribbon', ja: '萩に短冊' }, { ribbonColor: 'plain' }),
    mk('7-chaff1', 7, 'chaff', { 'zh-TW': '萩粕一', en: 'Clover Chaff', ja: '萩のカス' }),
    mk('7-chaff2', 7, 'chaff', { 'zh-TW': '萩粕二', en: 'Clover Chaff', ja: '萩のカス' }),
    // 8. Susuki (芒)
    mk('8-bright', 8, 'bright', { 'zh-TW': '芒山滿月', en: 'Full Moon', ja: '芒に月' }, { special: 'moon' }),
    mk('8-animal', 8, 'animal', { 'zh-TW': '芒間飛雁', en: 'Flying Geese', ja: '芒に雁' }),
    mk('8-chaff1', 8, 'chaff', { 'zh-TW': '芒粕一', en: 'Susuki Chaff', ja: '芒のカス' }),
    mk('8-chaff2', 8, 'chaff', { 'zh-TW': '芒粕二', en: 'Susuki Chaff', ja: '芒のカス' }),
    // 9. Chrysanthemum (菊)
    mk('9-animal', 9, 'animal', { 'zh-TW': '菊上壽盃', en: 'Sake Cup', ja: '菊に盃' }, { special: 'sake' }),
    mk('9-ribbon', 9, 'ribbon', { 'zh-TW': '菊青短', en: 'Mum Blue Ribbon', ja: '菊に青短' }, { ribbonColor: 'blue' }),
    mk('9-chaff1', 9, 'chaff', { 'zh-TW': '菊粕一', en: 'Mum Chaff', ja: '菊のカス' }),
    mk('9-chaff2', 9, 'chaff', { 'zh-TW': '菊粕二', en: 'Mum Chaff', ja: '菊のカス' }),
    // 10. Maple (紅葉)
    mk('10-animal', 10, 'animal', { 'zh-TW': '紅葉鹿', en: 'Maple & Deer', ja: '紅葉に鹿' }, { special: 'deer' }),
    mk('10-ribbon', 10, 'ribbon', { 'zh-TW': '紅葉青短', en: 'Maple Blue Ribbon', ja: '紅葉に青短' }, { ribbonColor: 'blue' }),
    mk('10-chaff1', 10, 'chaff', { 'zh-TW': '紅葉粕一', en: 'Maple Chaff', ja: '紅葉のカス' }),
    mk('10-chaff2', 10, 'chaff', { 'zh-TW': '紅葉粕二', en: 'Maple Chaff', ja: '紅葉のカス' }),
    // 11. Willow (柳)
    mk('11-bright', 11, 'bright', { 'zh-TW': '柳間道風', en: 'Rain Man (Ono)', ja: '柳に小野道風' }, { special: 'rainman' }),
    mk('11-animal', 11, 'animal', { 'zh-TW': '柳燕', en: 'Willow Swallow', ja: '柳に燕' }),
    mk('11-ribbon', 11, 'ribbon', { 'zh-TW': '柳短冊', en: 'Willow Ribbon', ja: '柳に短冊' }, { ribbonColor: 'plain' }),
    mk('11-chaff1', 11, 'chaff', { 'zh-TW': '柳鬼粕', en: 'Lightning Chaff', ja: '柳のカス' }),
    // 12. Paulownia (桐)
    mk('12-bright', 12, 'bright', { 'zh-TW': '桐鳳凰', en: 'Paulownia Phoenix', ja: '桐に鳳凰' }, { special: 'phoenix' }),
    mk('12-chaff1', 12, 'chaff', { 'zh-TW': '桐粕一', en: 'Paulownia Chaff', ja: '桐のカス' }),
    mk('12-chaff2', 12, 'chaff', { 'zh-TW': '桐粕二', en: 'Paulownia Chaff', ja: '桐のカス' }),
    mk('12-chaff3', 12, 'chaff', { 'zh-TW': '桐粕三', en: 'Paulownia Chaff', ja: '桐のカス' }),
  ];
}

interface YakuItem {
  id: string;
  label: LocalizedText;
  points: number;
}

function evaluateHanafudaYaku(captured: HanafudaCard[]): { yakus: YakuItem[]; total: number } {
  const yakus: YakuItem[] = [];
  const brights = captured.filter((c) => c.kind === 'bright');
  const hasRain = brights.some((c) => c.special === 'rainman');
  const dryBrights = brights.length - (hasRain ? 1 : 0);

  if (brights.length === 5) {
    yakus.push({ id: 'goko', label: { 'zh-TW': '五光', en: 'Five Brights', ja: '五光' }, points: 10 });
  } else if (dryBrights === 4) {
    yakus.push({ id: 'shiko', label: { 'zh-TW': '四光', en: 'Four Brights', ja: '四光' }, points: 8 });
  } else if (brights.length === 4 && hasRain) {
    yakus.push({ id: 'ameshiko', label: { 'zh-TW': '雨四光', en: 'Rainy Four Brights', ja: '雨四光' }, points: 7 });
  } else if (dryBrights === 3) {
    yakus.push({ id: 'sanko', label: { 'zh-TW': '三光', en: 'Three Brights', ja: '三光' }, points: 5 });
  }

  const hasId = (id: string) => captured.some((c) => c.id === id);
  if (hasId('3-bright') && hasId('9-animal')) {
    yakus.push({ id: 'hanami', label: { 'zh-TW': '花見酒', en: 'Cherry Viewing', ja: '花見で一杯' }, points: 5 });
  }
  if (hasId('8-bright') && hasId('9-animal')) {
    yakus.push({ id: 'tsukimi', label: { 'zh-TW': '月見酒', en: 'Moon Viewing', ja: '月見で一杯' }, points: 5 });
  }
  if (hasId('7-animal') && hasId('10-animal') && hasId('6-animal')) {
    yakus.push({ id: 'inoshikacho', label: { 'zh-TW': '豬鹿蝶', en: 'Boar-Deer-Butterfly', ja: '猪鹿蝶' }, points: 5 });
  }

  const redPoetry = captured.filter((c) => c.ribbonColor === 'red_poetry');
  const blueRibbons = captured.filter((c) => c.ribbonColor === 'blue');
  const ribbons = captured.filter((c) => c.kind === 'ribbon');
  if (redPoetry.length === 3) {
    yakus.push({ id: 'akatan', label: { 'zh-TW': '赤短', en: 'Red Poetry Ribbons', ja: '赤短' }, points: 5 + Math.max(0, ribbons.length - 3) });
  }
  if (blueRibbons.length === 3) {
    yakus.push({ id: 'aotan', label: { 'zh-TW': '青短', en: 'Blue Ribbons', ja: '青短' }, points: 5 + Math.max(0, ribbons.length - 3) });
  }

  const animals = captured.filter((c) => c.kind === 'animal');
  if (animals.length >= 5) {
    yakus.push({ id: 'tane', label: { 'zh-TW': `種 (${animals.length})`, en: `Animals (${animals.length})`, ja: `タネ (${animals.length})` }, points: 1 + (animals.length - 5) });
  }
  if (ribbons.length >= 5) {
    yakus.push({ id: 'tan', label: { 'zh-TW': `短冊 (${ribbons.length})`, en: `Ribbons (${ribbons.length})`, ja: `タン (${ribbons.length})` }, points: 1 + (ribbons.length - 5) });
  }

  const chaffCount = captured.filter((c) => c.kind === 'chaff' || c.special === 'sake').length;
  if (chaffCount >= 10) {
    yakus.push({ id: 'kasu', label: { 'zh-TW': `粕 (${chaffCount})`, en: `Chaff (${chaffCount})`, ja: `カス (${chaffCount})` }, points: 1 + (chaffCount - 10) });
  }

  const total = yakus.reduce((s, y) => s + y.points, 0);
  return { yakus, total };
}

function cardStrategicValue(card: HanafudaCard): number {
  if (card.special === 'sake') return 14;
  if (card.kind === 'bright') return 13;
  if (card.special === 'boar' || card.special === 'deer' || card.special === 'butterfly') return 10;
  if (card.ribbonColor === 'red_poetry' || card.ribbonColor === 'blue') return 8;
  if (card.kind === 'animal') return 6;
  if (card.kind === 'ribbon') return 5;
  return 2;
}

function dealValidHanafuda(): { hands: [HanafudaCard[], HanafudaCard[]]; field: HanafudaCard[]; deck: HanafudaCard[] } {
  for (let attempt = 0; attempt < 15; attempt++) {
    const deck = buildHanafudaDeck();
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const h0 = deck.slice(0, 8);
    const h1 = deck.slice(8, 16);
    const field = deck.slice(16, 24);
    const rest = deck.slice(24);
    const counts = new Map<number, number>();
    field.forEach((c) => counts.set(c.month, (counts.get(c.month) ?? 0) + 1));
    if ([...counts.values()].every((v) => v < 4)) {
      return { hands: [h0, h1], field, deck: rest };
    }
  }
  const deck = buildHanafudaDeck();
  return { hands: [deck.slice(0, 8), deck.slice(8, 16)], field: deck.slice(16, 24), deck: deck.slice(24) };
}

const KIND_BADGE: Record<CardKind, { dot: string; char: string }> = {
  bright: { dot: '#facc15', char: '光' },
  animal: { dot: '#34d399', char: '種' },
  ribbon: { dot: '#fb7185', char: '短' },
  chaff: { dot: '#cbd5e1', char: '粕' },
};

const HanafudaCardView: React.FC<{
  card: HanafudaCard;
  size?: 'xs' | 'sm' | 'md';
  highlight?: 'match' | 'playable' | 'selected' | 'none';
  onClick?: () => void;
}> = ({ card, size = 'md', highlight = 'none', onClick }) => {
  const meta = MONTH_META[card.month];
  const badge = KIND_BADGE[card.kind];
  const dims = size === 'xs' ? { w: 40, h: 62 } : size === 'sm' ? { w: 56, h: 86 } : { w: 72, h: 112 };

  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      title={`${card.month}月 ${card.name['zh-TW']}`}
      style={{
        position: 'relative',
        width: dims.w,
        height: dims.h,
        borderRadius: 8,
        padding: 0,
        overflow: 'hidden',
        flexShrink: 0,
        border:
          highlight === 'selected'
            ? '2.5px solid #38bdf8'
            : highlight === 'match'
              ? '2.5px solid #34d399'
              : highlight === 'playable'
                ? '2px solid #fae3aa'
                : card.kind === 'bright'
                  ? '1.5px solid #eab308'
                  : '1.5px solid #2c2036',
        background: '#110a1a',
        boxShadow:
          highlight === 'match'
            ? '0 0 18px rgba(52, 211, 153, 0.7), 0 6px 14px rgba(0,0,0,0.55)'
            : highlight === 'playable'
              ? '0 0 12px rgba(250, 227, 170, 0.45), 0 5px 12px rgba(0,0,0,0.5)'
              : '0 4px 10px rgba(0,0,0,0.5)',
        transform: highlight === 'selected' ? 'translateY(-8px)' : 'none',
        transition: 'transform 130ms ease, box-shadow 130ms ease',
        cursor: onClick ? 'pointer' : 'default',
      }}
    >
      <svg viewBox="0 0 72 112" width="100%" height="100%" style={{ display: 'block' }}>
        <defs>
          <linearGradient id={`hf-bg-${card.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={meta.skyTop} />
            <stop offset="100%" stopColor={meta.skyBottom} />
          </linearGradient>
        </defs>
        {/* Lacquer frame + backdrop */}
        <rect x="0" y="0" width="72" height="112" fill={`url(#hf-bg-${card.id})`} />
        <rect x="2.5" y="2.5" width="67" height="107" rx="5" fill="none" stroke={card.kind === 'bright' ? '#facc15' : 'rgba(226,194,125,0.42)'} strokeWidth={card.kind === 'bright' ? '1.8' : '1'} />

        {/* Gold foil clouds on Bright cards */}
        {card.kind === 'bright' && (
          <>
            <ellipse cx="18" cy="24" rx="22" ry="9" fill="rgba(250, 204, 21, 0.22)" />
            <ellipse cx="56" cy="86" rx="22" ry="10" fill="rgba(250, 204, 21, 0.18)" />
          </>
        )}

        {/* Botanical Silhouette by Month */}
        {card.month === 1 && (
          <g>
            <path d="M8 95 Q36 74 64 96" stroke="#15803d" strokeWidth="7" fill="none" />
            <path d="M18 82 L28 66 L38 82 M42 84 L52 68 L62 84" stroke="#22c55e" strokeWidth="3" fill="none" />
          </g>
        )}
        {card.month === 2 && (
          <g>
            <path d="M8 92 Q32 62 62 46" stroke="#78350f" strokeWidth="4" fill="none" />
            <circle cx="26" cy="68" r="7" fill="#fb7185" />
            <circle cx="48" cy="54" r="6" fill="#fda4af" />
            <circle cx="38" cy="76" r="5" fill="#f43f5e" />
          </g>
        )}
        {card.month === 3 && (
          <g>
            <circle cx="22" cy="34" r="9" fill="#fbcfe8" />
            <circle cx="44" cy="28" r="10" fill="#f9a8d4" />
            <circle cx="56" cy="44" r="8" fill="#fbcfe8" />
            <circle cx="30" cy="48" r="7" fill="#f472b6" />
          </g>
        )}
        {card.month === 4 && (
          <g>
            <path d="M20 12 Q18 42 22 68 M36 10 Q36 46 34 74 M52 12 Q54 40 50 64" stroke="#c084fc" strokeWidth="5" strokeDasharray="6 3" fill="none" />
          </g>
        )}
        {card.month === 5 && (
          <g>
            <path d="M18 106 L24 44 M36 106 L36 38 M54 106 L48 48" stroke="#22c55e" strokeWidth="3.5" />
            <ellipse cx="24" cy="42" rx="7" ry="11" fill="#818cf8" />
            <ellipse cx="48" cy="46" rx="7" ry="10" fill="#6366f1" />
          </g>
        )}
        {card.month === 6 && (
          <g>
            <circle cx="26" cy="82" r="14" fill="#e11d48" />
            <circle cx="26" cy="82" r="7" fill="#fda4af" />
            <circle cx="48" cy="70" r="12" fill="#f43f5e" />
            <circle cx="48" cy="70" r="5" fill="#fde047" />
          </g>
        )}
        {card.month === 7 && (
          <g>
            <path d="M10 100 Q36 62 62 98" stroke="#ea580c" strokeWidth="4" fill="none" />
            <circle cx="20" cy="78" r="5" fill="#fb923c" />
            <circle cx="36" cy="70" r="5" fill="#fdba74" />
            <circle cx="52" cy="78" r="5" fill="#f97316" />
          </g>
        )}
        {card.month === 8 && (
          <path d="M0 112 Q36 52 72 112 Z" fill="#111827" stroke="#eab308" strokeWidth="1" />
        )}
        {card.month === 9 && (
          <g>
            <circle cx="24" cy="82" r="13" fill="#f59e0b" />
            <circle cx="24" cy="82" r="6" fill="#fef08a" />
            <circle cx="50" cy="76" r="11" fill="#fbbf24" />
          </g>
        )}
        {card.month === 10 && (
          <g>
            <polygon points="24,26 29,38 41,38 31,45 35,57 24,50 13,57 17,45 7,38 19,38" fill="#ef4444" />
            <polygon points="50,52 54,61 63,61 56,66 58,75 50,70 42,75 44,66 37,61 46,61" fill="#f97316" />
          </g>
        )}
        {card.month === 11 && (
          <g>
            <path d="M18 10 Q14 55 18 102 M36 10 Q32 58 38 102 M54 10 Q50 54 56 102" stroke="#10b981" strokeWidth="2.5" fill="none" />
            <path d="M12 18 L8 36 M46 22 L42 40 M60 32 L56 50" stroke="#38bdf8" strokeWidth="1.2" opacity="0.7" />
          </g>
        )}
        {card.month === 12 && (
          <g>
            <ellipse cx="22" cy="86" rx="13" ry="10" fill="#166534" />
            <ellipse cx="50" cy="86" rx="13" ry="10" fill="#15803d" />
            <circle cx="36" cy="58" r="6" fill="#c084fc" />
            <circle cx="36" cy="46" r="5" fill="#d8b4fe" />
          </g>
        )}

        {/* Special Iconic Centerpiece */}
        {card.special === 'crane' && (
          <g>
            <circle cx="48" cy="30" r="13" fill="#dc2626" />
            <path d="M22 68 Q34 52 50 56 Q40 66 28 74 Z" fill="#f8fafc" />
            <circle cx="24" cy="52" r="4" fill="#f8fafc" />
            <circle cx="24" cy="50" r="1.8" fill="#dc2626" />
          </g>
        )}
        {card.special === 'curtain' && (
          <g>
            <rect x="8" y="64" width="56" height="36" rx="3" fill="#991b1b" />
            <rect x="8" y="72" width="56" height="8" fill="#fef3c7" />
            <rect x="8" y="86" width="56" height="6" fill="#2563eb" />
          </g>
        )}
        {card.special === 'moon' && <circle cx="44" cy="34" r="17" fill="#fef9c3" />}
        {card.special === 'sake' && (
          <g>
            <path d="M18 46 Q36 66 54 46 Z" fill="#dc2626" stroke="#fde047" strokeWidth="2" />
            <text x="36" y="54" textAnchor="middle" fill="#fde047" fontSize="11" fontWeight="900">壽</text>
          </g>
        )}
        {card.special === 'butterfly' && (
          <g>
            <ellipse cx="28" cy="38" rx="9" ry="12" fill="#facc15" />
            <ellipse cx="44" cy="38" rx="9" ry="12" fill="#fb923c" />
            <line x1="36" y1="28" x2="36" y2="52" stroke="#1e1b2e" strokeWidth="2.5" />
          </g>
        )}
        {card.special === 'boar' && (
          <g>
            <ellipse cx="36" cy="56" rx="18" ry="12" fill="#78350f" stroke="#fde68a" strokeWidth="1.2" />
            <circle cx="48" cy="53" r="2.2" fill="#fff" />
          </g>
        )}
        {card.special === 'deer' && (
          <g>
            <ellipse cx="36" cy="76" rx="15" ry="10" fill="#d97706" />
            <circle cx="46" cy="62" r="6" fill="#f59e0b" />
            <path d="M46 56 L42 46 M48 56 L53 47" stroke="#fef3c7" strokeWidth="2" />
          </g>
        )}
        {card.special === 'rainman' && (
          <g>
            <path d="M16 48 Q36 28 56 48 Z" fill="#facc15" stroke="#92400e" strokeWidth="1.5" />
            <rect x="30" y="48" width="12" height="32" rx="4" fill="#312e81" />
          </g>
        )}
        {card.special === 'phoenix' && (
          <g>
            <path d="M14 40 Q36 18 58 40 Q46 52 36 46 Q26 52 14 40 Z" fill="#facc15" stroke="#dc2626" strokeWidth="1.5" />
            <circle cx="36" cy="34" r="5" fill="#ef4444" />
          </g>
        )}

        {/* Ribbon Banner */}
        {card.kind === 'ribbon' && (
          <g>
            <rect
              x="25"
              y="26"
              width="22"
              height="56"
              rx="3"
              fill={
                card.ribbonColor === 'blue'
                  ? '#2563eb'
                  : card.ribbonColor === 'red_poetry'
                    ? '#dc2626'
                    : '#e11d48'
              }
              stroke="#fef08a"
              strokeWidth="1.3"
            />
            {card.ribbonColor === 'red_poetry' && (
              <path d="M36 34 L36 74" stroke="#fef08a" strokeWidth="1.6" strokeDasharray="3 3" />
            )}
          </g>
        )}

        {/* Non-special Animal icon hint */}
        {card.kind === 'animal' && !card.special && (
          <circle cx="36" cy="48" r="11" fill="rgba(16, 185, 129, 0.85)" stroke="#fef08a" strokeWidth="1.5" />
        )}

        {/* Top-left Month Badge */}
        <rect x="4" y="4" width="22" height="17" rx="4" fill="rgba(10, 7, 22, 0.88)" stroke="rgba(250, 227, 170, 0.7)" strokeWidth="0.9" />
        <text x="15" y="16" textAnchor="middle" fill="#fae3aa" fontSize="11" fontWeight="900" fontFamily="monospace">
          {card.month}
        </text>

        {/* Top-right Type Dot + Kanji */}
        <circle cx="59" cy="13" r="9" fill="rgba(10, 7, 22, 0.9)" stroke={badge.dot} strokeWidth="1.4" />
        <text x="59" y="17" textAnchor="middle" fill={badge.dot} fontSize="10" fontWeight="900">
          {badge.char}
        </text>

        {/* Bottom Flower Label */}
        <rect x="6" y="92" width="60" height="15" rx="3" fill="rgba(10, 7, 22, 0.82)" />
        <text x="36" y="103" textAnchor="middle" fill="#f8f2e6" fontSize="9.5" fontWeight="700">
          {meta.flower['zh-TW']}
        </text>
      </svg>
    </button>
  );
};

type Phase =
  | 'select_hand'
  | 'choose_hand_match'
  | 'flip_deck'
  | 'choose_flip_match'
  | 'check_yaku'
  | 'koi_decision'
  | 'finished';

export const HanafudaGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const seatPair = useMemo(() => {
    const s0 = seats[0];
    const s1 = seats[1] ?? { seatIndex: 1, name: 'AI', avatarId: 'claude' as const, isAi: true };
    return [s0, s1] as const;
  }, [seats]);

  const initial = useMemo(() => dealValidHanafuda(), []);
  const [hands, setHands] = useState<[HanafudaCard[], HanafudaCard[]]>(initial.hands);
  const [field, setField] = useState<HanafudaCard[]>(initial.field);
  const [deck, setDeck] = useState<HanafudaCard[]>(initial.deck);
  const [captured, setCaptured] = useState<[HanafudaCard[], HanafudaCard[]]>([[], []]);
  const [turn, setTurn] = useState<0 | 1>(0);
  const [phase, setPhase] = useState<Phase>('select_hand');

  const [pendingCard, setPendingCard] = useState<HanafudaCard | null>(null);
  const [matchingFieldIds, setMatchingFieldIds] = useState<string[]>([]);
  const [lastFlipped, setLastFlipped] = useState<HanafudaCard | null>(null);
  const [lastKoiPoints, setLastKoiPoints] = useState<[number, number]>([0, 0]);
  const [calledKoi, setCalledKoi] = useState<[boolean, boolean]>([false, false]);
  const [logLine, setLogLine] = useState<string>('');

  const completedRef = useRef(false);
  const playHandRef = useRef<(card: HanafudaCard) => void>(() => {});
  const pickFieldRef = useRef<(card: HanafudaCard) => void>(() => {});
  const koiRef = useRef<() => void>(() => {});
  const stopRef = useRef<() => void>(() => {});
  const concludeRef = useRef<(winnerIdx: 0 | 1 | 'draw', rawPoints?: number, yakus?: YakuItem[]) => void>(() => {});
  const snapRef = useRef({
    hands,
    field,
    deck,
    captured,
    turn,
    phase,
    pendingCard,
    matchingFieldIds,
    lastFlipped,
    lastKoiPoints,
    calledKoi,
    logLine,
  });
  snapRef.current = {
    hands,
    field,
    deck,
    captured,
    turn,
    phase,
    pendingCard,
    matchingFieldIds,
    lastFlipped,
    lastKoiPoints,
    calledKoi,
    logLine,
  };

  const sync = useOnlineGameSync({
    gameId: 'hanafuda',
    onRemoteAction: (payload, env) => {
      if (!sync.isHost) return;
      if (payload.kind === 'request_sync') {
        sync.sendGameBoardSync({ snap: snapRef.current });
        return;
      }
      const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
      if (seatIdx !== snapRef.current.turn) return;
      if (payload.kind === 'play_hand' && typeof payload.cardId === 'string') {
        const card = snapRef.current.hands[snapRef.current.turn].find((c) => c.id === payload.cardId);
        if (card) playHandRef.current(card);
      } else if (payload.kind === 'pick_field' && typeof payload.cardId === 'string') {
        const card = snapRef.current.field.find((c) => c.id === payload.cardId);
        if (card) pickFieldRef.current(card);
      } else if (payload.kind === 'koi_koi') {
        koiRef.current();
      } else if (payload.kind === 'stop_win') {
        stopRef.current();
      }
    },
    onRemoteBoardSync: (payload) => {
      if (sync.isHost) return;
      const snap = payload.snap as typeof snapRef.current | undefined;
      if (!snap) return;
      setHands(snap.hands);
      setField(snap.field);
      setDeck(snap.deck);
      setCaptured(snap.captured);
      setTurn(snap.turn);
      setPhase(snap.phase);
      setPendingCard(snap.pendingCard);
      setMatchingFieldIds(snap.matchingFieldIds);
      setLastFlipped(snap.lastFlipped);
      setLastKoiPoints(snap.lastKoiPoints);
      setCalledKoi(snap.calledKoi);
      setLogLine(snap.logLine);
      if (snap.phase === 'finished' && !completedRef.current) {
        const y0 = evaluateHanafudaYaku(snap.captured[0]);
        const y1 = evaluateHanafudaYaku(snap.captured[1]);
        if (y0.total === 0 && y1.total === 0) {
          concludeRef.current('draw');
        } else {
          const w: 0 | 1 = snap.turn;
          const wy = w === 0 ? y0 : y1;
          concludeRef.current(w, wy.total, wy.yakus);
        }
      }
    },
  });

  useEffect(() => {
    if (!sync.isOnline || sync.isHost) return;
    sync.sendGameAction({ kind: 'request_sync' });
  }, [sync.isHost, sync.isOnline, sync.sendGameAction]);

  useEffect(() => {
    if (!sync.isOnline || !sync.isHost) return;
    sync.sendGameBoardSync({
      snap: {
        hands,
        field,
        deck,
        captured,
        turn,
        phase,
        pendingCard,
        matchingFieldIds,
        lastFlipped,
        lastKoiPoints,
        calledKoi,
        logLine,
      },
    });
  }, [calledKoi, captured, deck, field, hands, lastFlipped, lastKoiPoints, logLine, matchingFieldIds, pendingCard, phase, sync, turn]);

  const activeSeat = seatPair[turn];
  const canActNow = phase !== 'finished' && sync.canControlSeat(turn, activeSeat.isAi);
  const yaku0 = useMemo(() => evaluateHanafudaYaku(captured[0]), [captured]);
  const yaku1 = useMemo(() => evaluateHanafudaYaku(captured[1]), [captured]);
  const activeYaku = turn === 0 ? yaku0 : yaku1;

  const computeFinalScore = useCallback(
    (winnerIdx: 0 | 1, rawPoints: number) => {
      let mult = 1;
      if (rawPoints >= 7) mult *= 2;
      if (calledKoi[1 - winnerIdx]) mult *= 2;
      return rawPoints * mult;
    },
    [calledKoi],
  );

  const concludeMatch = useCallback(
    (winnerIdx: 0 | 1 | 'draw', rawPoints = 0, yakus: YakuItem[] = []) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setPhase('finished');

      if (winnerIdx === 'draw') {
        parlorAudio.playWin();
        onComplete({
          outcome: 'draw',
          score: 0,
          summary: {
            'zh-TW': '牌局結束，雙方平手（無役成立）！',
            en: 'Round ended in a draw (no Yaku claimed).',
            ja: '手札終了、引き分けとなりました！',
          },
        });
        return;
      }

      const winner = seatPair[winnerIdx];
      const finalPts = computeFinalScore(winnerIdx, rawPoints);
      const yakuNames = yakus.map((y) => pick(y.label)).join('・');
      const didWin = sync.isOnline ? winnerIdx === sync.mySeatIndex : !winner.isAi;
      if (didWin) parlorAudio.playWin();
      else parlorAudio.playLose();

      onComplete({
        outcome: didWin ? 'win' : 'loss',
        score: finalPts * 100,
        winnerSeat: winner.seatIndex,
        winnerName: winner.name,
        medal: finalPts >= 10 ? 'gold' : finalPts >= 6 ? 'silver' : 'bronze',
        summary: {
          'zh-TW': `${winner.name} 達成【${yakuNames}】，見好就收獲得 ${finalPts} 文！`,
          en: `${winner.name} claimed [${yakuNames}] for ${finalPts} pts!`,
          ja: `${winner.name} が【${yakuNames}】でアガリ！${finalPts} 文獲得！`,
        },
      });
    },
    [computeFinalScore, onComplete, pick, seatPair, sync.isOnline, sync.mySeatIndex],
  );
  concludeRef.current = concludeMatch;

  const playHandCard = useCallback(
    (card: HanafudaCard) => {
      if (phase !== 'select_hand') return;
      parlorAudio.playCardSlide();
      const nextHands: [HanafudaCard[], HanafudaCard[]] = [
        turn === 0 ? hands[0].filter((c) => c.id !== card.id) : hands[0],
        turn === 1 ? hands[1].filter((c) => c.id !== card.id) : hands[1],
      ];
      setHands(nextHands);

      const matches = field.filter((f) => f.month === card.month);
      if (matches.length === 0) {
        setField((f) => [...f, card]);
        setLogLine(`${activeSeat.name}: ${pick(card.name)}`);
        setPhase('flip_deck');
      } else if (matches.length === 1 || matches.length === 3) {
        const takeIds = new Set(matches.map((m) => m.id));
        setField((f) => f.filter((x) => !takeIds.has(x.id)));
        setCaptured((prev) =>
          turn === 0 ? [[...prev[0], card, ...matches], prev[1]] : [prev[0], [...prev[1], card, ...matches]],
        );
        setLogLine(`${activeSeat.name} ✦ ${pick(card.name)} + ${matches.map((m) => pick(m.name)).join(', ')}`);
        setPhase('flip_deck');
      } else {
        setPendingCard(card);
        setMatchingFieldIds(matches.map((m) => m.id));
        setPhase('choose_hand_match');
      }
    },
    [activeSeat.name, field, hands, phase, pick, turn],
  );
  playHandRef.current = playHandCard;

  const pickFieldMatch = useCallback(
    (fieldCard: HanafudaCard) => {
      if ((phase !== 'choose_hand_match' && phase !== 'choose_flip_match') || !pendingCard) return;
      if (!matchingFieldIds.includes(fieldCard.id)) return;
      parlorAudio.playCardSlide();
      setField((f) => f.filter((x) => x.id !== fieldCard.id));
      setCaptured((prev) =>
        turn === 0
          ? [[...prev[0], pendingCard, fieldCard], prev[1]]
          : [prev[0], [...prev[1], pendingCard, fieldCard]],
      );
      setLogLine(`${activeSeat.name} ✦ ${pick(pendingCard.name)} + ${pick(fieldCard.name)}`);
      setPendingCard(null);
      setMatchingFieldIds([]);
      setPhase(phase === 'choose_hand_match' ? 'flip_deck' : 'check_yaku');
    },
    [activeSeat.name, matchingFieldIds, pendingCard, phase, pick, turn],
  );
  pickFieldRef.current = pickFieldMatch;

  // Phase: flip_deck (Host-only when online)
  useEffect(() => {
    if (phase !== 'flip_deck') return;
    if (sync.isOnline && !sync.isHost) return;
    const id = window.setTimeout(() => {
      if (deck.length === 0) {
        setPhase('check_yaku');
        return;
      }
      parlorAudio.playCardFlip();
      const [flipped, ...rest] = deck;
      setDeck(rest);
      setLastFlipped(flipped);

      const matches = field.filter((f) => f.month === flipped.month);
      if (matches.length === 0) {
        setField((f) => [...f, flipped]);
        setPhase('check_yaku');
      } else if (matches.length === 1 || matches.length === 3) {
        const takeIds = new Set(matches.map((m) => m.id));
        setField((f) => f.filter((x) => !takeIds.has(x.id)));
        setCaptured((prev) =>
          turn === 0
            ? [[...prev[0], flipped, ...matches], prev[1]]
            : [prev[0], [...prev[1], flipped, ...matches]],
        );
        setPhase('check_yaku');
      } else {
        setPendingCard(flipped);
        setMatchingFieldIds(matches.map((m) => m.id));
        setPhase('choose_flip_match');
      }
    }, 420);
    return () => window.clearTimeout(id);
  }, [deck, field, phase, turn]);

  // Phase: check_yaku (Host-only when online)
  useEffect(() => {
    if (phase !== 'check_yaku') return;
    if (sync.isOnline && !sync.isHost) return;
    const id = window.setTimeout(() => {
      const { yakus, total } = evaluateHanafudaYaku(captured[turn]);
      const improved = total > lastKoiPoints[turn];
      const bothEmpty = hands[0].length === 0 && hands[1].length === 0;

      if (improved) {
        parlorAudio.playAlert();
        if (hands[turn].length === 0 || bothEmpty) {
          concludeMatch(turn, total, yakus);
          return;
        }
        if (activeSeat.isAi) {
          // AI Koi-Koi decision
          const oppTotal = evaluateHanafudaYaku(captured[1 - turn]).total;
          const shouldKoi = total < 5 && oppTotal === 0 && hands[turn].length >= 3;
          if (shouldKoi) {
            setLastKoiPoints((prev) => (turn === 0 ? [total, prev[1]] : [prev[0], total]));
            setCalledKoi((prev) => (turn === 0 ? [true, prev[1]] : [prev[0], true]));
            setLogLine(
              pick({
                'zh-TW': `${activeSeat.name} 大喊「來來 Koi-Koi！」繼續拚高分！`,
                en: `${activeSeat.name} shouted "Koi-Koi!" to push for more!`,
                ja: `${activeSeat.name} が「こいこい！」を宣言！`,
              }),
            );
            setTurn(turn === 0 ? 1 : 0);
            setPhase('select_hand');
          } else {
            concludeMatch(turn, total, yakus);
          }
        } else {
          setPhase('koi_decision');
        }
        return;
      }

      if (bothEmpty) {
        concludeMatch('draw');
        return;
      }

      setTurn(turn === 0 ? 1 : 0);
      setPhase('select_hand');
    }, 340);
    return () => window.clearTimeout(id);
  }, [activeSeat.isAi, activeSeat.name, captured, concludeMatch, hands, lastKoiPoints, phase, pick, turn]);

  // AI hand selection & field match choice (Host-only when online)
  useEffect(() => {
    if (!sync.shouldRunAi(activeSeat.isAi) || phase === 'finished' || phase === 'koi_decision') return;

    if (phase === 'select_hand') {
      const id = window.setTimeout(() => {
        const myHand = hands[turn];
        if (myHand.length === 0) return;
        let bestCard = myHand[0];
        let bestScore = -Infinity;
        for (const c of myHand) {
          const matches = field.filter((f) => f.month === c.month);
          let sc = 0;
          if (matches.length > 0) {
            sc = 20 + cardStrategicValue(c) + Math.max(...matches.map(cardStrategicValue));
          } else {
            sc = -cardStrategicValue(c);
          }
          if (sc > bestScore) {
            bestScore = sc;
            bestCard = c;
          }
        }
        playHandCard(bestCard);
      }, 560);
      return () => window.clearTimeout(id);
    }

    if (phase === 'choose_hand_match' || phase === 'choose_flip_match') {
      const id = window.setTimeout(() => {
        const choices = field.filter((f) => matchingFieldIds.includes(f.id));
        if (choices.length === 0) return;
        choices.sort((a, b) => cardStrategicValue(b) - cardStrategicValue(a));
        pickFieldMatch(choices[0]);
      }, 420);
      return () => window.clearTimeout(id);
    }
  }, [activeSeat.isAi, field, hands, matchingFieldIds, phase, pickFieldMatch, playHandCard, turn]);

  const handleKoiKoiLocal = () => {
    if (phase !== 'koi_decision') return;
    parlorAudio.playAlert();
    const total = activeYaku.total;
    setLastKoiPoints((prev) => (turn === 0 ? [total, prev[1]] : [prev[0], total]));
    setCalledKoi((prev) => (turn === 0 ? [true, prev[1]] : [prev[0], true]));
    setLogLine(
      pick({
        'zh-TW': `${activeSeat.name} 宣告「來來 Koi-Koi！」繼續挑戰更高役種！`,
        en: `${activeSeat.name} called KOI-KOI! Pushing for a bigger hand!`,
        ja: `${activeSeat.name} が「こいこい！」を宣言！`,
      }),
    );
    setTurn(turn === 0 ? 1 : 0);
    setPhase('select_hand');
  };
  koiRef.current = handleKoiKoiLocal;

  const handleStopWinLocal = () => {
    if (phase !== 'koi_decision') return;
    concludeMatch(turn, activeYaku.total, activeYaku.yakus);
  };
  stopRef.current = handleStopWinLocal;

  const handleKoiKoi = () => {
    if (!canActNow) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playAlert();
      sync.sendGameAction({ kind: 'koi_koi', seatIndex: sync.mySeatIndex });
      return;
    }
    handleKoiKoiLocal();
  };

  const handleStopWin = () => {
    if (!canActNow) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playWin();
      sync.sendGameAction({ kind: 'stop_win', seatIndex: sync.mySeatIndex });
      return;
    }
    handleStopWinLocal();
  };

  const dispatchHandCard = (card: HanafudaCard) => {
    if (!canActNow) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playCardSlide();
      sync.sendGameAction({ kind: 'play_hand', cardId: card.id, seatIndex: sync.mySeatIndex });
      return;
    }
    playHandCard(card);
  };

  const dispatchFieldMatch = (card: HanafudaCard) => {
    if (!canActNow) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playCardSlide();
      sync.sendGameAction({ kind: 'pick_field', cardId: card.id, seatIndex: sync.mySeatIndex });
      return;
    }
    pickFieldMatch(card);
  };

  const fieldMonths = useMemo(() => new Set(field.map((f) => f.month)), [field]);
  const visibleHumanIdx: 0 | 1 = sync.isOnline
    ? (sync.mySeatIndex === 1 ? 1 : 0)
    : activeSeat.isAi
      ? 0
      : turn;

  return (
    <div style={{ width: '100%', maxWidth: 980, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Status Bar */}
      <div className="pc-status-bar" style={{ maxWidth: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AvatarBadge avatarId={activeSeat.avatarId} size="sm" active isAi={activeSeat.isAi} label={activeSeat.name} />
          <span style={{ color: 'var(--pc-gold-bright)' }}>
            {phase === 'choose_hand_match' || phase === 'choose_flip_match'
              ? pick({ 'zh-TW': '請點選場上一張同月份花札配對！', en: 'Pick 1 of the 2 matching field cards!', ja: '場の同月札を1枚選んでください！' })
              : activeSeat.isAi
                ? pick({ 'zh-TW': '出牌思考中…', en: 'Thinking...', ja: '思考中…' })
                : pick({ 'zh-TW': '請打出一張手牌（金框＝場上可配對）', en: 'Play a hand card (gold border matches field)', ja: '手札を1枚出してください（金枠＝場と合致）' })}
          </span>
        </div>
        <span style={{ fontSize: '0.78rem', color: 'var(--pc-ivory-muted)' }}>{logLine}</span>
        <span className="pc-tabular" style={{ color: '#fde68a' }}>
          {pick({ 'zh-TW': `山札：${deck.length}`, en: `Deck: ${deck.length}`, ja: `山札：${deck.length}` })}
        </span>
      </div>

      {/* Opponent Captured Summary */}
      <div className="pc-panel" style={{ padding: '8px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <AvatarBadge avatarId={seatPair[1].avatarId} size="sm" active={turn === 1} isAi={seatPair[1].isAi} label={seatPair[1].name} />
          <span className="pc-tabular" style={{ fontSize: '0.78rem', color: 'var(--pc-gold)' }}>
            {pick({ 'zh-TW': `手牌 ${hands[1].length} 張`, en: `${hands[1].length} in hand`, ja: `手札 ${hands[1].length}` })}
          </span>
          {calledKoi[1] && (
            <span className="pc-players-pill" style={{ background: 'rgba(225,29,72,0.35)', borderColor: '#fb7185' }}>
              KOI-KOI!
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.76rem' }}>
          <span style={{ color: '#facc15' }}>光 {captured[1].filter((c) => c.kind === 'bright').length}</span>
          <span style={{ color: '#34d399' }}>種 {captured[1].filter((c) => c.kind === 'animal').length}</span>
          <span style={{ color: '#fb7185' }}>短 {captured[1].filter((c) => c.kind === 'ribbon').length}</span>
          <span style={{ color: '#cbd5e1' }}>粕 {captured[1].filter((c) => c.kind === 'chaff').length}</span>
          {yaku1.total > 0 && (
            <span className="pc-players-pill">
              {yaku1.yakus.map((y) => pick(y.label)).join('・')} ({yaku1.total}文)
            </span>
          )}
        </div>
      </div>

      {/* Center Field + Draw Deck */}
      <div
        className="pc-panel pc-hanafuda-field"
        style={{
          padding: '16px 18px',
          backgroundColor: '#0b3838',
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, rgba(14, 71, 66, 0.32) 0%, rgba(8, 20, 32, 0.72) 100%), var(--pc-tex-mahjong-mat)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.34)',
          boxShadow:
            '0 16px 38px rgba(0, 0, 0, 0.65), 0 0 20px rgba(0, 245, 255, 0.14), inset 0 0 26px rgba(0, 0, 0, 0.45)',
          display: 'grid',
          gridTemplateColumns: '1fr auto',
          gap: 16,
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', justifyContent: 'center' }}>
          {field.map((card) => {
            const isMatchChoice =
              (phase === 'choose_hand_match' || phase === 'choose_flip_match') &&
              canActNow &&
              matchingFieldIds.includes(card.id);
            return (
              <HanafudaCardView
                key={card.id}
                card={card}
                size="md"
                highlight={isMatchChoice ? 'match' : 'none'}
                onClick={isMatchChoice ? () => dispatchFieldMatch(card) : undefined}
              />
            );
          })}
        </div>

        {/* Draw Stack & Last Flipped */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, minWidth: 84 }}>
          <div style={{ fontSize: '0.72rem', color: 'var(--pc-gold)', fontWeight: 700 }}>
            {pick({ 'zh-TW': '翻開山札', en: 'Deck Flip', ja: 'めくり札' })}
          </div>
          {lastFlipped ? (
            <HanafudaCardView card={lastFlipped} size="sm" highlight="selected" />
          ) : (
            <div
              style={{
                width: 56,
                height: 86,
                borderRadius: 8,
                border: '1.5px solid var(--pc-gold)',
                background: 'linear-gradient(145deg, #2d1438, #140b24)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--pc-gold-bright)',
                fontSize: '1.2rem',
              }}
            >
              🌸
            </div>
          )}
        </div>
      </div>

      {/* Player Hand & Captured Yaku Shelf */}
      <div className="pc-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AvatarBadge
              avatarId={seatPair[visibleHumanIdx].avatarId}
              size="sm"
              active={turn === visibleHumanIdx}
              label={seatPair[visibleHumanIdx].name}
            />
            {calledKoi[visibleHumanIdx] && (
              <span className="pc-players-pill" style={{ background: 'rgba(225,29,72,0.35)', borderColor: '#fb7185' }}>
                KOI-KOI!
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.78rem' }}>
            <span style={{ color: '#facc15' }}>光 {captured[visibleHumanIdx].filter((c) => c.kind === 'bright').length}</span>
            <span style={{ color: '#34d399' }}>種 {captured[visibleHumanIdx].filter((c) => c.kind === 'animal').length}</span>
            <span style={{ color: '#fb7185' }}>短 {captured[visibleHumanIdx].filter((c) => c.kind === 'ribbon').length}</span>
            <span style={{ color: '#cbd5e1' }}>粕 {captured[visibleHumanIdx].filter((c) => c.kind === 'chaff').length}</span>
            {(visibleHumanIdx === 0 ? yaku0 : yaku1).total > 0 && (
              <span className="pc-players-pill">
                {(visibleHumanIdx === 0 ? yaku0 : yaku1).yakus.map((y) => pick(y.label)).join('・')} (
                {(visibleHumanIdx === 0 ? yaku0 : yaku1).total}文)
              </span>
            )}
          </div>
        </div>

        {/* Hand Row */}
        <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', justifyContent: 'center' }}>
          {hands[visibleHumanIdx].map((card) => {
            const canClick = phase === 'select_hand' && canActNow && turn === visibleHumanIdx;
            const matchesField = fieldMonths.has(card.month);
            return (
              <HanafudaCardView
                key={card.id}
                card={card}
                size="md"
                highlight={canClick && matchesField ? 'playable' : 'none'}
                onClick={canClick ? () => dispatchHandCard(card) : undefined}
              />
            );
          })}
        </div>

        {/* Mini Captured Strip */}
        {captured[visibleHumanIdx].length > 0 && (
          <div style={{ borderTop: '1px solid rgba(226,194,125,0.16)', paddingTop: 8 }}>
            <div style={{ fontSize: '0.72rem', color: 'var(--pc-ivory-dim)', marginBottom: 6 }}>
              {pick({ 'zh-TW': '已捕獲花札：', en: 'Captured Cards:', ja: '獲得札：' })}
            </div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {captured[visibleHumanIdx].map((c) => (
                <HanafudaCardView key={c.id} card={c} size="xs" />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Koi-Koi Decision Modal */}
      {phase === 'koi_decision' && canActNow && (
        <div className="pc-modal-backdrop">
          <div className="pc-modal-card">
            <div className="pc-modal-head">
              <div className="pc-modal-title">
                🌸 {pick({ 'zh-TW': '役種達成！要喊「來來」嗎？', en: 'Yaku Formed! Call Koi-Koi?', ja: '役成立！こいこいしますか？' })}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {activeYaku.yakus.map((y) => (
                <div
                  key={y.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: 'rgba(250, 227, 170, 0.1)',
                    border: '1px solid rgba(250, 227, 170, 0.3)',
                  }}
                >
                  <span style={{ fontWeight: 700 }}>{pick(y.label)}</span>
                  <span className="pc-tabular" style={{ color: '#fde68a', fontWeight: 800 }}>
                    +{y.points} 文
                  </span>
                </div>
              ))}
            </div>
            <p className="pc-modal-desc">
              {pick({
                'zh-TW': `目前結算可得 ${computeFinalScore(turn, activeYaku.total)} 文！選擇「來來」可繼續拚更高役種，但若被對手先成役將反遭翻倍結算！`,
                en: `Stopping now secures ${computeFinalScore(turn, activeYaku.total)} pts! Calling Koi-Koi continues the hand for higher combos—at the risk of giving your opponent ×2 if they score first!`,
                ja: `今あがると ${computeFinalScore(turn, activeYaku.total)} 文！「こいこい」で更なる高得点を狙うか、ここで勝負を決めるか選択してください！`,
              })}
            </p>
            <div className="pc-modal-row">
              <button type="button" className="pc-btn pc-btn--gold" onClick={handleStopWin}>
                🏆 {pick({ 'zh-TW': '見好就收（結算！）', en: 'Stop & Score!', ja: '勝負（あがり！）' })}
              </button>
              <button type="button" className="pc-btn pc-btn--danger" onClick={handleKoiKoi}>
                🔥 {pick({ 'zh-TW': '來來 Koi-Koi！', en: 'Koi-Koi!', ja: 'こいこい！' })}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
