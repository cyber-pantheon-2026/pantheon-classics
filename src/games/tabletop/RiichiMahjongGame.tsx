import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps, LocalizedText } from '../../types/classics';

// Tile IDs:
// 0..8   = 1m..9m (萬)
// 9..17  = 1p..9p (筒)
// 18..26 = 1s..9s (索)
// 27..30 = 東 南 西 北
// 31..33 = 白 發 中

const KANJI_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const WIND_CHARS = ['東', '南', '西', '北'];
const DRAGON_CHARS = ['白', '發', '中'];

interface OpenMeld {
  type: 'chi' | 'pon';
  tiles: number[]; // sorted 3 tiles
  calledTile: number;
}

interface StandardMeld {
  type: 'seq' | 'trip';
  base: number; // lowest tile for seq, tile id for trip
}

interface StandardDecomp {
  pair: number;
  melds: StandardMeld[];
}

interface YakuEntry {
  name: LocalizedText;
  han: number;
}

interface WinEvaluation {
  valid: boolean;
  yakus: YakuEntry[];
  yakuHan: number;
  doraCount: number;
  totalHan: number;
  points: number;
  limitLabel?: LocalizedText;
}

function tileSuit(t: number): 'm' | 'p' | 's' | 'z' {
  if (t < 9) return 'm';
  if (t < 18) return 'p';
  if (t < 27) return 's';
  return 'z';
}

function tileRank(t: number): number {
  return (t % 9) + 1;
}

function isSimple(t: number): boolean {
  if (t >= 27) return false;
  const r = tileRank(t);
  return r >= 2 && r <= 8;
}

function nextDoraFromIndicator(ind: number): number {
  if (ind < 9) return ind === 8 ? 0 : ind + 1;
  if (ind < 18) return ind === 17 ? 9 : ind + 1;
  if (ind < 27) return ind === 26 ? 18 : ind + 1;
  if (ind < 31) return ind === 30 ? 27 : ind + 1;
  return ind === 33 ? 31 : ind + 1;
}

function tileLabelShort(t: number): string {
  if (t < 9) return `${t + 1}萬`;
  if (t < 18) return `${t - 8}筒`;
  if (t < 27) return `${t - 17}索`;
  if (t < 31) return WIND_CHARS[t - 27];
  return DRAGON_CHARS[t - 31];
}

function toCounts(tiles: number[]): number[] {
  const c = Array(34).fill(0);
  for (const t of tiles) c[t]++;
  return c;
}

function extractMelds(counts: number[], needed: number, startIdx: number, acc: StandardMeld[], out: StandardDecomp[], pair: number): void {
  if (out.length >= 6) return;
  if (needed === 0) {
    out.push({ pair, melds: [...acc] });
    return;
  }
  let idx = startIdx;
  while (idx < 34 && counts[idx] === 0) idx++;
  if (idx >= 34) return;

  // Try triplet
  if (counts[idx] >= 3) {
    counts[idx] -= 3;
    acc.push({ type: 'trip', base: idx });
    extractMelds(counts, needed - 1, idx, acc, out, pair);
    acc.pop();
    counts[idx] += 3;
  }

  // Try sequence (only within suit 0..26 and rank <= 7)
  if (idx < 27 && idx % 9 <= 6 && counts[idx + 1] > 0 && counts[idx + 2] > 0) {
    counts[idx]--;
    counts[idx + 1]--;
    counts[idx + 2]--;
    acc.push({ type: 'seq', base: idx });
    extractMelds(counts, needed - 1, idx, acc, out, pair);
    acc.pop();
    counts[idx]++;
    counts[idx + 1]++;
    counts[idx + 2]++;
  }
}

function findStandardDecompositions(counts: number[], openMeldCount: number): StandardDecomp[] {
  const needed = 4 - openMeldCount;
  const out: StandardDecomp[] = [];
  for (let p = 0; p < 34; p++) {
    if (counts[p] >= 2) {
      counts[p] -= 2;
      extractMelds(counts, needed, 0, [], out, p);
      counts[p] += 2;
    }
  }
  return out;
}

function isChiitoitsu(counts: number[], openMeldCount: number): boolean {
  if (openMeldCount > 0) return false;
  let pairs = 0;
  for (let i = 0; i < 34; i++) {
    if (counts[i] === 2) pairs++;
    else if (counts[i] !== 0) return false;
  }
  return pairs === 7;
}

function isWinningStructure(concealed: number[], openMelds: OpenMeld[]): boolean {
  const counts = toCounts(concealed);
  if (isChiitoitsu(counts, openMelds.length)) return true;
  return findStandardDecompositions(counts, openMelds.length).length > 0;
}

function getTenpaiWaits(concealed13: number[], openMelds: OpenMeld[]): number[] {
  const totalHeld = toCounts([...concealed13, ...openMelds.flatMap((m) => m.tiles)]);
  const waits: number[] = [];
  for (let t = 0; t < 34; t++) {
    if (totalHeld[t] >= 4) continue;
    if (isWinningStructure([...concealed13, t], openMelds)) {
      waits.push(t);
    }
  }
  return waits;
}

function calcRiichiPoints(totalHan: number, isDealer: boolean): { points: number; limitLabel?: LocalizedText } {
  if (totalHan >= 13) return { points: isDealer ? 48000 : 32000, limitLabel: { 'zh-TW': '役滿', en: 'Yakuman', ja: '役満' } };
  if (totalHan >= 11) return { points: isDealer ? 36000 : 24000, limitLabel: { 'zh-TW': '三倍滿', en: 'Sanbaiman', ja: '三倍満' } };
  if (totalHan >= 8) return { points: isDealer ? 24000 : 16000, limitLabel: { 'zh-TW': '倍滿', en: 'Baiman', ja: '倍満' } };
  if (totalHan >= 6) return { points: isDealer ? 18000 : 12000, limitLabel: { 'zh-TW': '跳滿', en: 'Haneman', ja: '跳満' } };
  if (totalHan >= 4) return { points: isDealer ? 12000 : 8000, limitLabel: { 'zh-TW': '滿貫', en: 'Mangan', ja: '満貫' } };
  if (totalHan === 3) return { points: isDealer ? 7700 : 5200 };
  if (totalHan === 2) return { points: isDealer ? 3900 : 2600 };
  return { points: isDealer ? 2000 : 1300 };
}

function evaluateMahjongWin(params: {
  concealed: number[]; // includes winningTile
  openMelds: OpenMeld[];
  winningTile: number;
  isTsumo: boolean;
  isRiichi: boolean;
  seatWindIdx: number; // 0=East..3=North
  doraTile: number;
}): WinEvaluation {
  const { concealed, openMelds, winningTile, isTsumo, isRiichi, seatWindIdx, doraTile } = params;
  const counts = toCounts(concealed);
  const allTiles = [...concealed, ...openMelds.flatMap((m) => m.tiles)];
  const isClosed = openMelds.length === 0;
  const doraCount = allTiles.filter((t) => t === doraTile).length;

  const decomps = findStandardDecompositions([...counts], openMelds.length);
  const chiitoi = isChiitoitsu(counts, openMelds.length);

  if (decomps.length === 0 && !chiitoi) {
    return { valid: false, yakus: [], yakuHan: 0, doraCount: 0, totalHan: 0, points: 0 };
  }

  const suitsPresent = new Set(allTiles.filter((t) => t < 27).map(tileSuit));
  const hasHonors = allTiles.some((t) => t >= 27);
  const isTanyao = allTiles.every(isSimple);
  const isChinitsu = suitsPresent.size === 1 && !hasHonors;
  const isHonitsu = suitsPresent.size === 1 && hasHonors;

  const seatWindTile = 27 + seatWindIdx;
  const roundWindTile = 27; // East-1

  const scoreCandidate = (decomp: StandardDecomp | null, asChiitoi: boolean): WinEvaluation => {
    const yakus: YakuEntry[] = [];
    if (isRiichi) yakus.push({ name: { 'zh-TW': '立直', en: 'Riichi', ja: '立直' }, han: 1 });
    if (isClosed && isTsumo) yakus.push({ name: { 'zh-TW': '門前清自摸和', en: 'Menzen Tsumo', ja: '門前清自摸和' }, han: 1 });
    if (isTanyao) yakus.push({ name: { 'zh-TW': '斷么九', en: 'Tanyao (All Simples)', ja: '断么九' }, han: 1 });

    if (asChiitoi) {
      yakus.push({ name: { 'zh-TW': '七對子', en: 'Chiitoitsu (7 Pairs)', ja: '七対子' }, han: 2 });
    } else if (decomp) {
      const allMelds: StandardMeld[] = [
        ...decomp.melds,
        ...openMelds.map((m): StandardMeld => ({
          type: m.type === 'pon' ? 'trip' : 'seq',
          base: Math.min(...m.tiles),
        })),
      ];

      // Yakuhai triplets
      for (const m of allMelds) {
        if (m.type !== 'trip') continue;
        if (m.base === 31) yakus.push({ name: { 'zh-TW': '役牌・白', en: 'Yakuhai (White Dragon)', ja: '役牌・白' }, han: 1 });
        if (m.base === 32) yakus.push({ name: { 'zh-TW': '役牌・發', en: 'Yakuhai (Green Dragon)', ja: '役牌・發' }, han: 1 });
        if (m.base === 33) yakus.push({ name: { 'zh-TW': '役牌・中', en: 'Yakuhai (Red Dragon)', ja: '役牌・中' }, han: 1 });
        if (m.base === roundWindTile) yakus.push({ name: { 'zh-TW': '場風・東', en: 'Round Wind (East)', ja: '場風・東' }, han: 1 });
        if (m.base === seatWindTile) {
          yakus.push({
            name: {
              'zh-TW': `自風・${WIND_CHARS[seatWindIdx]}`,
              en: `Seat Wind (${WIND_CHARS[seatWindIdx]})`,
              ja: `自風・${WIND_CHARS[seatWindIdx]}`,
            },
            han: 1,
          });
        }
      }

      // Toitoi (all triplets)
      if (allMelds.every((m) => m.type === 'trip')) {
        yakus.push({ name: { 'zh-TW': '對對和', en: 'Toitoi (All Triplets)', ja: '対々和' }, han: 2 });
      }

      // Pinfu (closed, all sequences, non-yakuhai pair, ryanmen wait)
      const isYakuhaiPair =
        decomp.pair >= 31 || decomp.pair === roundWindTile || decomp.pair === seatWindTile;
      if (isClosed && !isYakuhaiPair && decomp.melds.every((m) => m.type === 'seq')) {
        const hasRyanmen = decomp.melds.some((m) => {
          const r = tileRank(m.base);
          return (
            (winningTile === m.base && r <= 6) ||
            (winningTile === m.base + 2 && r >= 2)
          );
        });
        if (hasRyanmen) {
          yakus.push({ name: { 'zh-TW': '平胡', en: 'Pinfu', ja: '平和' }, han: 1 });
        }
      }
    }

    if (isChinitsu) {
      yakus.push({ name: { 'zh-TW': '清一色', en: 'Chinitsu (Full Flush)', ja: '清一色' }, han: isClosed ? 6 : 5 });
    } else if (isHonitsu) {
      yakus.push({ name: { 'zh-TW': '混一色', en: 'Honitsu (Half Flush)', ja: '混一色' }, han: isClosed ? 3 : 2 });
    }

    const yakuHan = yakus.reduce((s, y) => s + y.han, 0);
    if (yakuHan === 0) {
      return { valid: false, yakus: [], yakuHan: 0, doraCount, totalHan: 0, points: 0 };
    }

    const finalYakus = [...yakus];
    if (doraCount > 0) {
      finalYakus.push({ name: { 'zh-TW': `寶牌 ドラ ×${doraCount}`, en: `Dora ×${doraCount}`, ja: `ドラ ×${doraCount}` }, han: doraCount });
    }
    const totalHan = yakuHan + doraCount;
    const { points, limitLabel } = calcRiichiPoints(totalHan, seatWindIdx === 0);
    return { valid: true, yakus: finalYakus, yakuHan, doraCount, totalHan, points, limitLabel };
  };

  let best: WinEvaluation = { valid: false, yakus: [], yakuHan: 0, doraCount: 0, totalHan: 0, points: 0 };
  for (const d of decomps) {
    const res = scoreCandidate(d, false);
    if (res.valid && res.totalHan > best.totalHan) best = res;
  }
  if (chiitoi) {
    const res = scoreCandidate(null, true);
    if (res.valid && res.totalHan > best.totalHan) best = res;
  }
  return best;
}

function getChiOptions(hand: number[], tile: number): [number, number][] {
  if (tile >= 27) return [];
  const r = tileRank(tile);
  const c = toCounts(hand);
  const opts: [number, number][] = [];
  if (r >= 3 && c[tile - 2] > 0 && c[tile - 1] > 0) opts.push([tile - 2, tile - 1]);
  if (r >= 2 && r <= 8 && c[tile - 1] > 0 && c[tile + 1] > 0) opts.push([tile - 1, tile + 1]);
  if (r <= 7 && c[tile + 1] > 0 && c[tile + 2] > 0) opts.push([tile + 1, tile + 2]);
  return opts;
}

/** Smart AI discard chooser: maximizes Tenpai or tile connectivity */
function chooseAiDiscardIndex(hand: number[], openMelds: OpenMeld[], doraTile: number, seatWindIdx: number): number {
  let bestIdx = hand.length - 1;
  let bestTenpaiWaits = -1;

  // First check if any discard yields Tenpai
  for (let i = 0; i < hand.length; i++) {
    const rem = [...hand.slice(0, i), ...hand.slice(i + 1)];
    const waits = getTenpaiWaits(rem, openMelds);
    if (waits.length > bestTenpaiWaits) {
      bestTenpaiWaits = waits.length;
      bestIdx = i;
    }
  }
  if (bestTenpaiWaits > 0) return bestIdx;

  // Otherwise discard lowest-connectivity tile
  const counts = toCounts(hand);
  let worstScore = Infinity;
  let discardIdx = 0;
  for (let i = 0; i < hand.length; i++) {
    const t = hand[i];
    let val = 0;
    if (counts[t] >= 3) val += 14;
    else if (counts[t] === 2) val += 8;
    if (t < 27) {
      const r = tileRank(t);
      if (r > 1 && counts[t - 1] > 0) val += 5;
      if (r < 9 && counts[t + 1] > 0) val += 5;
      if (r > 2 && counts[t - 2] > 0) val += 2;
      if (r < 8 && counts[t + 2] > 0) val += 2;
      if (r >= 3 && r <= 7) val += 2;
    } else {
      if (t >= 31 || t === 27 || t === 27 + seatWindIdx) val += 2;
      else val -= 3;
    }
    if (t === doraTile) val += 4;

    if (val < worstScore) {
      worstScore = val;
      discardIdx = i;
    }
  }
  return discardIdx;
}

function createShuffledWall(): { hands: number[][]; wall: number[]; doraIndicator: number } {
  const tiles: number[] = [];
  for (let t = 0; t < 34; t++) {
    for (let k = 0; k < 4; k++) tiles.push(t);
  }
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  const hands = [0, 1, 2, 3].map((p) => tiles.slice(p * 13, (p + 1) * 13).sort((a, b) => a - b));
  const remaining = tiles.slice(52);
  const deadWall = remaining.slice(remaining.length - 14);
  const liveWall = remaining.slice(0, remaining.length - 14);
  // Dealer (East) draws 14th tile
  const firstDraw = liveWall.shift()!;
  hands[0].push(firstDraw);
  return { hands, wall: liveWall, doraIndicator: deadWall[4] };
}

const MahjongTileView: React.FC<{
  tile: number;
  size?: 'xs' | 'sm' | 'md';
  isDora?: boolean;
  highlight?: 'none' | 'riichi' | 'drawn' | 'danger';
  disabled?: boolean;
  onClick?: () => void;
}> = ({ tile, size = 'md', isDora = false, highlight = 'none', disabled = false, onClick }) => {
  const dims = size === 'xs' ? { w: 26, h: 36 } : size === 'sm' ? { w: 32, h: 44 } : { w: 42, h: 58 };
  const suit = tileSuit(tile);
  const rank = tileRank(tile);

  const renderFace = () => {
    if (suit === 'm') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1 }}>
          <span style={{ color: '#111827', fontSize: size === 'xs' ? '0.68rem' : size === 'sm' ? '0.82rem' : '1.02rem', fontWeight: 900 }}>
            {KANJI_NUMS[rank - 1]}
          </span>
          <span style={{ color: '#b91c1c', fontSize: size === 'xs' ? '0.66rem' : size === 'sm' ? '0.8rem' : '1.0rem', fontWeight: 900 }}>
            萬
          </span>
        </div>
      );
    }
    if (suit === 'p') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1 }}>
          <span style={{ color: '#1d4ed8', fontSize: size === 'xs' ? '0.68rem' : size === 'sm' ? '0.84rem' : '1.02rem', fontWeight: 900 }}>
            {rank}
          </span>
          <span style={{ color: rank === 1 ? '#dc2626' : '#0f766e', fontSize: size === 'xs' ? '0.68rem' : size === 'sm' ? '0.82rem' : '0.96rem', fontWeight: 900 }}>
            ●
          </span>
        </div>
      );
    }
    if (suit === 's') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1 }}>
          <span style={{ color: '#15803d', fontSize: size === 'xs' ? '0.68rem' : size === 'sm' ? '0.84rem' : '1.02rem', fontWeight: 900 }}>
            {rank}
          </span>
          <span style={{ color: rank === 1 ? '#dc2626' : '#16a34a', fontSize: size === 'xs' ? '0.64rem' : size === 'sm' ? '0.76rem' : '0.88rem', fontWeight: 900 }}>
            索
          </span>
        </div>
      );
    }
    if (tile < 31) {
      return (
        <span style={{ color: '#1e293b', fontSize: size === 'xs' ? '0.85rem' : size === 'sm' ? '1.05rem' : '1.3rem', fontWeight: 900 }}>
          {WIND_CHARS[tile - 27]}
        </span>
      );
    }
    if (tile === 31) {
      return (
        <div
          style={{
            width: '68%',
            height: '72%',
            borderRadius: 3,
            border: '2px solid #2563eb',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#64748b',
            fontSize: size === 'xs' ? '0.52rem' : '0.68rem',
            fontWeight: 800,
          }}
        >
          白
        </div>
      );
    }
    return (
      <span
        style={{
          color: tile === 32 ? '#15803d' : '#dc2626',
          fontSize: size === 'xs' ? '0.85rem' : size === 'sm' ? '1.05rem' : '1.32rem',
          fontWeight: 900,
        }}
      >
        {DRAGON_CHARS[tile - 31]}
      </span>
    );
  };

  return (
    <button
      type="button"
      disabled={!onClick || disabled}
      onClick={onClick}
      title={tileLabelShort(tile)}
      style={{
        position: 'relative',
        width: dims.w,
        height: dims.h,
        padding: 0,
        borderRadius: size === 'xs' ? 4 : 6,
        background: 'linear-gradient(175deg, #fffef9 0%, #f3ecdb 84%, #d6cbb2 100%)',
        borderTop: '3px solid #0f766e',
        borderLeft: highlight === 'riichi' ? '2px solid #f59e0b' : '1px solid #c9bba0',
        borderRight: highlight === 'riichi' ? '2px solid #f59e0b' : '1px solid #b5a482',
        borderBottom: highlight === 'riichi' ? '3px solid #f59e0b' : '2px solid #9e8d6c',
        boxShadow: isDora
          ? '0 0 10px rgba(251, 191, 36, 0.72), 0 3px 7px rgba(0,0,0,0.45)'
          : highlight === 'riichi'
            ? '0 0 12px rgba(245, 158, 11, 0.75)'
            : '0 3px 6px rgba(0,0,0,0.45)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: highlight === 'drawn' ? 8 : 0,
        opacity: disabled ? 0.45 : 1,
        transform: highlight === 'riichi' ? 'translateY(-6px)' : 'none',
        transition: 'transform 120ms ease, box-shadow 120ms ease',
        cursor: onClick && !disabled ? 'pointer' : 'default',
        flexShrink: 0,
      }}
    >
      {renderFace()}
      {isDora && (
        <span
          style={{
            position: 'absolute',
            top: 1,
            right: 2,
            width: 5,
            height: 5,
            borderRadius: '50%',
            background: '#ef4444',
          }}
        />
      )}
    </button>
  );
};

interface PendingClaim {
  discarder: number;
  tile: number;
  canRon: boolean;
  canPon: boolean;
  chiOpts: [number, number][];
}

interface RoundOutcome {
  type: 'tsumo' | 'ron' | 'draw';
  winnerIdx?: number;
  loserIdx?: number;
  winningTile?: number;
  evalResult?: WinEvaluation;
  tenpaiSeats?: number[];
}

export const RiichiMahjongGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const tableSeats = useMemo(() => {
    const defaults = ['gemini', 'chatgpt', 'claude', 'grok'] as const;
    return [0, 1, 2, 3].map(
      (i) =>
        seats[i] ?? {
          seatIndex: i,
          name: `Seat ${i + 1}`,
          avatarId: defaults[i],
          isAi: i > 0,
        },
    );
  }, [seats]);

  const initial = useMemo(() => createShuffledWall(), []);
  const [hands, setHands] = useState<number[][]>(initial.hands);
  const [openMelds, setOpenMelds] = useState<OpenMeld[][]>([[], [], [], []]);
  const [discards, setDiscards] = useState<number[][]>([[], [], [], []]);
  const [riichiFlags, setRiichiFlags] = useState<boolean[]>([false, false, false, false]);
  const [wall, setWall] = useState<number[]>(initial.wall);
  const [doraIndicator, setDoraIndicator] = useState<number>(initial.doraIndicator);

  const [turn, setTurn] = useState<number>(0);
  const [justDrawn, setJustDrawn] = useState<boolean>(true);
  const [riichiSelectMode, setRiichiSelectMode] = useState<boolean>(false);
  const [pendingClaim, setPendingClaim] = useState<PendingClaim | null>(null);
  const [statusLog, setStatusLog] = useState<string>('');
  const [outcome, setOutcome] = useState<RoundOutcome | null>(null);

  const completedRef = useRef(false);
  const discardRef = useRef<(playerIdx: number, tileIdx: number, declareRiichi?: boolean) => void>(() => {});
  const finishRef = useRef<(res: RoundOutcome) => void>(() => {});
  const snapRef = useRef({
    hands,
    openMelds,
    discards,
    riichiFlags,
    wall,
    doraIndicator,
    turn,
    justDrawn,
    statusLog,
    outcome,
  });
  snapRef.current = {
    hands,
    openMelds,
    discards,
    riichiFlags,
    wall,
    doraIndicator,
    turn,
    justDrawn,
    statusLog,
    outcome,
  };

  const sync = useOnlineGameSync({
    gameId: 'riichi_mahjong',
    onRemoteAction: (payload, env) => {
      if (!sync.isHost) return;
      if (payload.kind === 'request_sync') {
        sync.sendGameBoardSync({ snap: snapRef.current });
        return;
      }
      const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
      if (seatIdx < 0) return;
      if (payload.kind === 'discard' && typeof payload.tileIdx === 'number' && seatIdx === snapRef.current.turn) {
        discardRef.current(seatIdx, payload.tileIdx, Boolean(payload.riichi));
      } else if (payload.kind === 'tsumo' && seatIdx === snapRef.current.turn) {
        const curHand = snapRef.current.hands[seatIdx];
        const winTile = curHand[curHand.length - 1];
        const ev = evaluateMahjongWin({
          concealed: curHand,
          openMelds: snapRef.current.openMelds[seatIdx],
          winningTile: winTile,
          isTsumo: true,
          isRiichi: snapRef.current.riichiFlags[seatIdx],
          seatWindIdx: seatIdx,
          doraTile: nextDoraFromIndicator(snapRef.current.doraIndicator),
        });
        if (ev.valid) {
          finishRef.current({ type: 'tsumo', winnerIdx: seatIdx, winningTile: winTile, evalResult: ev });
        }
      }
    },
    onRemoteBoardSync: (payload) => {
      if (sync.isHost) return;
      const snap = payload.snap as typeof snapRef.current | undefined;
      if (!snap) return;
      setHands(snap.hands);
      setOpenMelds(snap.openMelds);
      setDiscards(snap.discards);
      setRiichiFlags(snap.riichiFlags);
      setWall(snap.wall);
      setDoraIndicator(snap.doraIndicator);
      setTurn(snap.turn);
      setJustDrawn(snap.justDrawn);
      setStatusLog(snap.statusLog);
      if (snap.outcome && !completedRef.current) {
        finishRef.current(snap.outcome);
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
        openMelds,
        discards,
        riichiFlags,
        wall,
        doraIndicator,
        turn,
        justDrawn,
        statusLog,
        outcome,
      },
    });
  }, [discards, doraIndicator, hands, justDrawn, openMelds, outcome, riichiFlags, statusLog, sync, turn, wall]);

  const doraTile = useMemo(() => nextDoraFromIndicator(doraIndicator), [doraIndicator]);

  const humanSeatIdx = useMemo(() => {
    if (sync.isOnline) return Math.min(sync.mySeatIndex, 3);
    const found = tableSeats.findIndex((s) => !s.isAi);
    return found >= 0 ? found : 0;
  }, [sync.isOnline, sync.mySeatIndex, tableSeats]);

  const finishRound = useCallback(
    (res: RoundOutcome) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setOutcome(res);
      setPendingClaim(null);

      if (res.type === 'draw') {
        parlorAudio.playWin();
        const tpNames = (res.tenpaiSeats ?? []).map((i) => tableSeats[i].name).join('、');
        onComplete({
          outcome: 'draw',
          score: (res.tenpaiSeats ?? []).includes(humanSeatIdx) ? 1500 : 0,
          summary: {
            'zh-TW':
              tpNames.length > 0
                ? `東一局荒牌流局！聽牌玩家：${tpNames}`
                : '東一局荒牌流局（全員未聽牌）！',
            en: tpNames.length > 0 ? `Exhaustive Draw! Tenpai: ${tpNames}` : 'Exhaustive Draw (All Noten)!',
            ja: tpNames.length > 0 ? `東一局流局！聴牌：${tpNames}` : '東一局流局（全員ノーテン）！',
          },
        });
        return;
      }

      const winner = tableSeats[res.winnerIdx!];
      const evalRes = res.evalResult!;
      const yakuStr = evalRes.yakus.map((y) => pick(y.name)).join('・');
      const isHumanWin = sync.isOnline ? res.winnerIdx === sync.mySeatIndex : !winner.isAi;
      if (isHumanWin) parlorAudio.playWin();
      else parlorAudio.playLose();

      onComplete({
        outcome: isHumanWin ? 'win' : 'loss',
        score: isHumanWin ? evalRes.points : 0,
        winnerSeat: winner.seatIndex,
        winnerName: winner.name,
        medal: evalRes.totalHan >= 6 ? 'gold' : evalRes.totalHan >= 3 ? 'silver' : 'bronze',
        summary: {
          'zh-TW': `${winner.name} ${res.type === 'tsumo' ? '自摸' : '榮和'}！【${yakuStr}】共 ${evalRes.totalHan} 翻 ${evalRes.points} 點！`,
          en: `${winner.name} wins by ${res.type === 'tsumo' ? 'Tsumo' : 'Ron'}! [${yakuStr}] ${evalRes.totalHan} Han (${evalRes.points} pts)!`,
          ja: `${winner.name} ${res.type === 'tsumo' ? 'ツモ' : 'ロン'}和了！【${yakuStr}】${evalRes.totalHan}翻 ${evalRes.points}点！`,
        },
      });
    },
    [humanSeatIdx, onComplete, pick, sync.isOnline, sync.mySeatIndex, tableSeats],
  );
  finishRef.current = finishRound;

  const advanceDrawTo = useCallback(
    (nextSeat: number, currentWall: number[], currentHands: number[][], currentMelds: OpenMeld[][]) => {
      if (currentWall.length === 0) {
        const tenpaiSeats = [0, 1, 2, 3].filter(
          (i) => getTenpaiWaits(currentHands[i], currentMelds[i]).length > 0,
        );
        finishRound({ type: 'draw', tenpaiSeats });
        return;
      }
      const [drawn, ...restWall] = currentWall;
      const nextHands = currentHands.map((h, i) => (i === nextSeat ? [...h, drawn] : h));
      setWall(restWall);
      setHands(nextHands);
      setTurn(nextSeat);
      setJustDrawn(true);
      setRiichiSelectMode(false);
    },
    [finishRound],
  );

  const handleDiscard = useCallback(
    (playerIdx: number, tileIndexInHand: number, declareRiichi = false) => {
      if (outcome) return;
      parlorAudio.playWoodPiece();

      const hand = hands[playerIdx];
      const discardedTile = hand[tileIndexInHand];
      const newHand = [...hand.slice(0, tileIndexInHand), ...hand.slice(tileIndexInHand + 1)].sort(
        (a, b) => a - b,
      );
      const nextHands = hands.map((h, i) => (i === playerIdx ? newHand : h));
      const nextDiscards = discards.map((d, i) => (i === playerIdx ? [...d, discardedTile] : d));
      const nextRiichi = riichiFlags.map((r, i) => (i === playerIdx ? r || declareRiichi : r));

      setHands(nextHands);
      setDiscards(nextDiscards);
      setRiichiFlags(nextRiichi);
      setRiichiSelectMode(false);
      setJustDrawn(false);

      if (declareRiichi) {
        parlorAudio.playAlert();
        setStatusLog(`${tableSeats[playerIdx].name} ✦ ${pick({ 'zh-TW': '立直！', en: 'RIICHI!', ja: 'リーチ！' })} (${tileLabelShort(discardedTile)})`);
      } else {
        setStatusLog(`${tableSeats[playerIdx].name} → ${tileLabelShort(discardedTile)}`);
      }

      // Check AI Ron first (if any AI other than discarder & human can Ron, wait—human gets priority or check all)
      // First check if humanSeatIdx (if not discarder) has any eligible call
      if (playerIdx !== humanSeatIdx) {
        const hHand = nextHands[humanSeatIdx];
        const hMelds = openMelds[humanSeatIdx];
        const hWaits = getTenpaiWaits(hHand, hMelds);
        const isFuriten = hWaits.some((w) => nextDiscards[humanSeatIdx].includes(w));
        const ronEval =
          !isFuriten && hWaits.includes(discardedTile)
            ? evaluateMahjongWin({
                concealed: [...hHand, discardedTile],
                openMelds: hMelds,
                winningTile: discardedTile,
                isTsumo: false,
                isRiichi: nextRiichi[humanSeatIdx],
                seatWindIdx: humanSeatIdx,
                doraTile,
              })
            : null;
        const canRon = Boolean(ronEval?.valid);
        const canPon = !nextRiichi[humanSeatIdx] && hHand.filter((t) => t === discardedTile).length >= 2;
        const chiOpts =
          !nextRiichi[humanSeatIdx] && (playerIdx + 1) % 4 === humanSeatIdx
            ? getChiOptions(hHand, discardedTile)
            : [];

        if (canRon || canPon || chiOpts.length > 0) {
          if (canRon) parlorAudio.playAlert();
          setPendingClaim({ discarder: playerIdx, tile: discardedTile, canRon, canPon, chiOpts });
          return;
        }
      }

      // Check AI seats for Ron
      for (let offset = 1; offset <= 3; offset++) {
        const seat = (playerIdx + offset) % 4;
        if (seat === humanSeatIdx) continue;
        const aHand = nextHands[seat];
        const aMelds = openMelds[seat];
        const aWaits = getTenpaiWaits(aHand, aMelds);
        const aFuriten = aWaits.some((w) => nextDiscards[seat].includes(w));
        if (!aFuriten && aWaits.includes(discardedTile)) {
          const ev = evaluateMahjongWin({
            concealed: [...aHand, discardedTile],
            openMelds: aMelds,
            winningTile: discardedTile,
            isTsumo: false,
            isRiichi: nextRiichi[seat],
            seatWindIdx: seat,
            doraTile,
          });
          if (ev.valid) {
            parlorAudio.playAlert();
            const winHands = nextHands.map((h, i) => (i === seat ? [...h, discardedTile] : h));
            setHands(winHands);
            finishRound({ type: 'ron', winnerIdx: seat, loserIdx: playerIdx, winningTile: discardedTile, evalResult: ev });
            return;
          }
        }
      }

      // AI smart Pon on Yakuhai (White/Green/Red dragon or East wind)
      for (let offset = 1; offset <= 3; offset++) {
        const seat = (playerIdx + offset) % 4;
        if (seat === humanSeatIdx || nextRiichi[seat]) continue;
        const isYakuhaiTile = discardedTile >= 31 || discardedTile === 27 || discardedTile === 27 + seat;
        if (isYakuhaiTile && nextHands[seat].filter((t) => t === discardedTile).length >= 2) {
          parlorAudio.playAlert();
          let removed = 0;
          const rem = nextHands[seat].filter((t) => {
            if (t === discardedTile && removed < 2) {
              removed++;
              return false;
            }
            return true;
          });
          const updatedHands = nextHands.map((h, i) => (i === seat ? rem : h));
          const updatedMelds = openMelds.map((m, i) =>
            i === seat ? [...m, { type: 'pon' as const, tiles: [discardedTile, discardedTile, discardedTile], calledTile: discardedTile }] : m,
          );
          setHands(updatedHands);
          setOpenMelds(updatedMelds);
          setTurn(seat);
          setJustDrawn(false);
          setStatusLog(`${tableSeats[seat].name} ✦ ${pick({ 'zh-TW': '碰！', en: 'PON!', ja: 'ポン！' })} ${tileLabelShort(discardedTile)}`);
          return;
        }
      }

      // Normal draw for next seat
      advanceDrawTo((playerIdx + 1) % 4, wall, nextHands, openMelds);
    },
    [advanceDrawTo, discards, doraTile, finishRound, hands, humanSeatIdx, openMelds, outcome, pick, riichiFlags, tableSeats, wall],
  );

  // Human self-turn checks
  const humanHand = hands[humanSeatIdx];
  const humanMelds = openMelds[humanSeatIdx];
  const isHumanTurn = turn === humanSeatIdx && !pendingClaim && !outcome;

  const humanTsumoEval = useMemo(() => {
    if (!isHumanTurn || !justDrawn || humanHand.length % 3 !== 2) return null;
    const winningTile = humanHand[humanHand.length - 1];
    const ev = evaluateMahjongWin({
      concealed: humanHand,
      openMelds: humanMelds,
      winningTile,
      isTsumo: true,
      isRiichi: riichiFlags[humanSeatIdx],
      seatWindIdx: humanSeatIdx,
      doraTile,
    });
    return ev.valid ? { ev, winningTile } : null;
  }, [doraTile, humanHand, humanMelds, humanSeatIdx, isHumanTurn, justDrawn, riichiFlags]);

  const humanRiichiDiscardIndices = useMemo(() => {
    if (!isHumanTurn || riichiFlags[humanSeatIdx] || humanMelds.length > 0 || wall.length < 4 || humanHand.length !== 14) {
      return new Set<number>();
    }
    const indices = new Set<number>();
    for (let i = 0; i < humanHand.length; i++) {
      const rem = [...humanHand.slice(0, i), ...humanHand.slice(i + 1)];
      if (getTenpaiWaits(rem, humanMelds).length > 0) indices.add(i);
    }
    return indices;
  }, [humanHand, humanMelds, humanSeatIdx, isHumanTurn, riichiFlags, wall.length]);

  const humanTenpaiWaits = useMemo(() => {
    if (humanHand.length % 3 === 1) {
      return getTenpaiWaits(humanHand, humanMelds);
    }
    // If holding 14 tiles, show union of waits if any single discard reaches Tenpai
    const union = new Set<number>();
    for (let i = 0; i < humanHand.length; i++) {
      const rem = [...humanHand.slice(0, i), ...humanHand.slice(i + 1)];
      getTenpaiWaits(rem, humanMelds).forEach((w) => union.add(w));
    }
    return [...union].sort((a, b) => a - b);
  }, [humanHand, humanMelds]);

  // Auto-tsumogiri when human is in Riichi and cannot Tsumo
  useEffect(() => {
    if (!isHumanTurn || !riichiFlags[humanSeatIdx] || humanTsumoEval || outcome) return;
    const id = window.setTimeout(() => {
      if (sync.isOnline && !sync.isHost) {
        sync.sendGameAction({ kind: 'discard', tileIdx: humanHand.length - 1, riichi: false, seatIndex: humanSeatIdx });
      } else {
        handleDiscard(humanSeatIdx, humanHand.length - 1, false);
      }
    }, 520);
    return () => window.clearTimeout(id);
  }, [handleDiscard, humanHand.length, humanSeatIdx, humanTsumoEval, isHumanTurn, outcome, riichiFlags, sync]);
  discardRef.current = handleDiscard;

  // AI Turn Driver (Host-only when online)
  useEffect(() => {
    if (outcome || pendingClaim) return;
    if (!sync.shouldRunAi(tableSeats[turn].isAi)) return;

    const id = window.setTimeout(() => {
      const aHand = hands[turn];
      const aMelds = openMelds[turn];

      // Check AI Tsumo
      if (justDrawn && aHand.length % 3 === 2) {
        const winTile = aHand[aHand.length - 1];
        const ev = evaluateMahjongWin({
          concealed: aHand,
          openMelds: aMelds,
          winningTile: winTile,
          isTsumo: true,
          isRiichi: riichiFlags[turn],
          seatWindIdx: turn,
          doraTile,
        });
        if (ev.valid) {
          parlorAudio.playAlert();
          finishRound({ type: 'tsumo', winnerIdx: turn, winningTile: winTile, evalResult: ev });
          return;
        }
      }

      // If AI is in Riichi -> tsumogiri
      if (riichiFlags[turn]) {
        handleDiscard(turn, aHand.length - 1, false);
        return;
      }

      // Check AI Riichi opportunity
      if (aMelds.length === 0 && wall.length >= 4 && aHand.length === 14) {
        for (let i = 0; i < aHand.length; i++) {
          const rem = [...aHand.slice(0, i), ...aHand.slice(i + 1)];
          if (getTenpaiWaits(rem, aMelds).length > 0) {
            handleDiscard(turn, i, true);
            return;
          }
        }
      }

      const discardIdx = chooseAiDiscardIndex(aHand, aMelds, doraTile, turn);
      handleDiscard(turn, discardIdx, false);
    }, 440);

    return () => window.clearTimeout(id);
  }, [doraTile, finishRound, handleDiscard, hands, justDrawn, openMelds, outcome, pendingClaim, riichiFlags, tableSeats, turn, wall.length]);

  // Claim Bar Actions
  const handleClaimRon = () => {
    if (!pendingClaim || !pendingClaim.canRon) return;
    parlorAudio.playAlert();
    const t = pendingClaim.tile;
    const hHand = [...hands[humanSeatIdx], t];
    const ev = evaluateMahjongWin({
      concealed: hHand,
      openMelds: openMelds[humanSeatIdx],
      winningTile: t,
      isTsumo: false,
      isRiichi: riichiFlags[humanSeatIdx],
      seatWindIdx: humanSeatIdx,
      doraTile,
    });
    setHands((prev) => prev.map((h, i) => (i === humanSeatIdx ? hHand : h)));
    finishRound({
      type: 'ron',
      winnerIdx: humanSeatIdx,
      loserIdx: pendingClaim.discarder,
      winningTile: t,
      evalResult: ev,
    });
  };

  const handleClaimPon = () => {
    if (!pendingClaim || !pendingClaim.canPon) return;
    parlorAudio.playAlert();
    const t = pendingClaim.tile;
    let removed = 0;
    const nextHand = hands[humanSeatIdx].filter((x) => {
      if (x === t && removed < 2) {
        removed++;
        return false;
      }
      return true;
    });
    setHands((prev) => prev.map((h, i) => (i === humanSeatIdx ? nextHand : h)));
    setOpenMelds((prev) =>
      prev.map((m, i) =>
        i === humanSeatIdx ? [...m, { type: 'pon', tiles: [t, t, t], calledTile: t }] : m,
      ),
    );
    setPendingClaim(null);
    setTurn(humanSeatIdx);
    setJustDrawn(false);
    setStatusLog(`${tableSeats[humanSeatIdx].name} ✦ ${pick({ 'zh-TW': '碰！請打出一張牌', en: 'PON! Discard a tile', ja: 'ポン！1枚切ってください' })}`);
  };

  const handleClaimChi = (pair: [number, number]) => {
    if (!pendingClaim) return;
    parlorAudio.playAlert();
    const t = pendingClaim.tile;
    let r0 = false;
    let r1 = false;
    const nextHand = hands[humanSeatIdx].filter((x) => {
      if (!r0 && x === pair[0]) {
        r0 = true;
        return false;
      }
      if (!r1 && x === pair[1]) {
        r1 = true;
        return false;
      }
      return true;
    });
    const meldTiles = [pair[0], pair[1], t].sort((a, b) => a - b);
    setHands((prev) => prev.map((h, i) => (i === humanSeatIdx ? nextHand : h)));
    setOpenMelds((prev) =>
      prev.map((m, i) => (i === humanSeatIdx ? [...m, { type: 'chi', tiles: meldTiles, calledTile: t }] : m)),
    );
    setPendingClaim(null);
    setTurn(humanSeatIdx);
    setJustDrawn(false);
    setStatusLog(`${tableSeats[humanSeatIdx].name} ✦ ${pick({ 'zh-TW': '吃！請打出一張牌', en: 'CHI! Discard a tile', ja: 'チー！1枚切ってください' })}`);
  };

  const handleClaimSkip = () => {
    if (!pendingClaim) return;
    parlorAudio.playUiClick();
    const nextSeat = (pendingClaim.discarder + 1) % 4;
    setPendingClaim(null);
    advanceDrawTo(nextSeat, wall, hands, openMelds);
  };

  const handleSelfTsumo = () => {
    if (!humanTsumoEval) return;
    parlorAudio.playAlert();
    if (sync.isOnline && !sync.isHost) {
      sync.sendGameAction({ kind: 'tsumo', seatIndex: humanSeatIdx });
      return;
    }
    finishRound({
      type: 'tsumo',
      winnerIdx: humanSeatIdx,
      winningTile: humanTsumoEval.winningTile,
      evalResult: humanTsumoEval.ev,
    });
  };

  const dispatchUserDiscard = (idx: number, riichi: boolean) => {
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playWoodPiece();
      setRiichiSelectMode(false);
      sync.sendGameAction({ kind: 'discard', tileIdx: idx, riichi, seatIndex: humanSeatIdx });
      return;
    }
    handleDiscard(humanSeatIdx, idx, riichi);
  };

  return (
    <div style={{ width: '100%', maxWidth: 1020, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Top Info HUD: East-1, Dora Indicator, Remaining Wall */}
      <div className="pc-status-bar" style={{ maxWidth: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span className="pc-players-pill" style={{ fontSize: '0.82rem', padding: '4px 10px' }}>
            {pick({ 'zh-TW': '東一局', en: 'East 1', ja: '東一局' })}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: '0.76rem', color: 'var(--pc-gold)' }}>
              {pick({ 'zh-TW': '寶牌指示', en: 'Dora Ind.', ja: 'ドラ表示' })}
            </span>
            <MahjongTileView tile={doraIndicator} size="xs" />
            <span style={{ fontSize: '0.76rem', color: '#fde68a' }}>→ ドラ</span>
            <MahjongTileView tile={doraTile} size="xs" isDora />
          </div>
        </div>

        <span style={{ fontSize: '0.8rem', color: 'var(--pc-ivory-muted)' }}>{statusLog}</span>

        <span className="pc-tabular" style={{ color: '#fde68a', fontWeight: 800 }}>
          {pick({ 'zh-TW': `牌山剩餘：${wall.length}`, en: `Wall: ${wall.length}`, ja: `残り牌：${wall.length}` })}
        </span>
      </div>

      {/* 4-Seat Discard Rivers Grid */}
      <div
        className="pc-panel"
        style={{
          padding: 14,
          backgroundColor: '#0b3838',
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, rgba(14, 71, 66, 0.34) 0%, rgba(7, 22, 34, 0.72) 100%), var(--pc-tex-mahjong-mat)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.34)',
          boxShadow:
            '0 16px 38px rgba(0, 0, 0, 0.65), 0 0 22px rgba(0, 245, 255, 0.14), inset 0 0 26px rgba(0, 0, 0, 0.45)',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 10,
        }}
      >
        {[0, 1, 2, 3].map((seatIdx) => {
          const s = tableSeats[seatIdx];
          const isTurn = turn === seatIdx && !outcome;
          return (
            <div
              key={seatIdx}
              style={{
                padding: '9px 10px',
                borderRadius: 11,
                border: isTurn ? '1.5px solid var(--pc-gold-bright)' : '1px solid rgba(0, 245, 255, 0.22)',
                background: isTurn ? 'rgba(226, 194, 125, 0.14)' : 'rgba(6, 22, 26, 0.52)',
                boxShadow: 'inset 0 0 14px rgba(0, 0, 0, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <AvatarBadge avatarId={s.avatarId} size="sm" active={isTurn} isAi={s.isAi} />
                  <div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 800 }}>
                      [{WIND_CHARS[seatIdx]}] {s.name}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--pc-ivory-dim)' }}>
                      {pick({ 'zh-TW': `手牌 ${hands[seatIdx].length}`, en: `${hands[seatIdx].length} tiles`, ja: `手牌 ${hands[seatIdx].length}` })}
                    </div>
                  </div>
                </div>
                {riichiFlags[seatIdx] && (
                  <span
                    className="pc-players-pill"
                    style={{ background: 'rgba(225,29,72,0.4)', borderColor: '#fb7185', color: '#ffe4e6' }}
                  >
                    立直
                  </span>
                )}
              </div>

              {/* Open Melds */}
              {openMelds[seatIdx].length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {openMelds[seatIdx].map((m, mi) => (
                    <div key={mi} style={{ display: 'inline-flex', gap: 2, padding: 2, borderRadius: 5, background: 'rgba(250,227,170,0.1)' }}>
                      {m.tiles.map((t, ti) => (
                        <MahjongTileView key={ti} tile={t} size="xs" isDora={t === doraTile} />
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* Discard River */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, minHeight: 38 }}>
                {discards[seatIdx].length === 0 ? (
                  <span style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.24)' }}>
                    {pick({ 'zh-TW': '牌河尚無捨牌', en: 'No discards yet', ja: '捨て牌なし' })}
                  </span>
                ) : (
                  discards[seatIdx].map((t, di) => (
                    <MahjongTileView key={di} tile={t} size="xs" isDora={t === doraTile} />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Interactive Call Bar (Chi / Pon / Riichi / Ron / Tsumo / Skip) */}
      {(pendingClaim || humanTsumoEval || humanRiichiDiscardIndices.size > 0) && !outcome && (
        <div
          className="pc-panel"
          style={{
            borderColor: '#facc15',
            background: 'linear-gradient(135deg, rgba(48, 22, 70, 0.94), rgba(18, 12, 36, 0.96))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: '#fde68a' }}>
            {pendingClaim ? (
              <>
                <span>✦ {pick({ 'zh-TW': '可鳴牌 / 榮和：', en: 'Call Available:', ja: '鳴き・ロン可能：' })}</span>
                <MahjongTileView tile={pendingClaim.tile} size="sm" isDora={pendingClaim.tile === doraTile} />
              </>
            ) : (
              <span>✦ {pick({ 'zh-TW': '可宣告動作：', en: 'Action Ready:', ja: '宣言可能：' })}</span>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {humanTsumoEval && (
              <button type="button" className="pc-btn pc-btn--gold" onClick={handleSelfTsumo}>
                🏆 {pick({ 'zh-TW': `自摸 (${humanTsumoEval.ev.totalHan}翻)`, en: `TSUMO (${humanTsumoEval.ev.totalHan} Han)`, ja: `ツモ (${humanTsumoEval.ev.totalHan}翻)` })}
              </button>
            )}
            {pendingClaim?.canRon && (
              <button type="button" className="pc-btn pc-btn--gold" onClick={handleClaimRon}>
                🏆 {pick({ 'zh-TW': '榮和 (RON!)', en: 'RON!', ja: 'ロン！' })}
              </button>
            )}
            {pendingClaim?.canPon && (
              <button type="button" className="pc-btn pc-btn--active" onClick={handleClaimPon}>
                {pick({ 'zh-TW': '碰 (PON)', en: 'PON', ja: 'ポン' })}
              </button>
            )}
            {pendingClaim?.chiOpts.map((pair, idx) => (
              <button key={idx} type="button" className="pc-btn pc-btn--active" onClick={() => handleClaimChi(pair)}>
                {pick({ 'zh-TW': '吃', en: 'CHI', ja: 'チー' })} ({tileLabelShort(pair[0])}+{tileLabelShort(pair[1])})
              </button>
            ))}
            {humanRiichiDiscardIndices.size > 0 && !pendingClaim && (
              <button
                type="button"
                className={`pc-btn ${riichiSelectMode ? 'pc-btn--danger' : 'pc-btn--gold'}`}
                onClick={() => {
                  parlorAudio.playUiClick();
                  setRiichiSelectMode((v) => !v);
                }}
              >
                🔥{' '}
                {riichiSelectMode
                  ? pick({ 'zh-TW': '取消立直選擇', en: 'Cancel Riichi', ja: '立直キャンセル' })
                  : pick({ 'zh-TW': '立直 (RIICHI)', en: 'RIICHI', ja: '立直 (リーチ)' })}
              </button>
            )}
            {pendingClaim && (
              <button type="button" className="pc-btn" onClick={handleClaimSkip}>
                {pick({ 'zh-TW': '過 (Skip)', en: 'Skip', ja: 'スキップ' })}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Human Player Hand + Live Tenpai Wait Hints */}
      <div className="pc-panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontWeight: 800, color: 'var(--pc-gold-bright)', fontSize: '0.88rem' }}>
            [{WIND_CHARS[humanSeatIdx]}] {tableSeats[humanSeatIdx].name}{' '}
            {isHumanTurn
              ? riichiSelectMode
                ? pick({ 'zh-TW': '— 點擊高亮牌打出並宣告立直！', en: '— Click a highlighted tile to declare Riichi!', ja: '— ハイライト牌を切って立直！' })
                : riichiFlags[humanSeatIdx]
                  ? pick({ 'zh-TW': '— 立直中自動摸切…', en: '— Riichi active (auto-discard)...', ja: '— 立直中（自動ツモ切り）…' })
                  : pick({ 'zh-TW': '— 點擊一張牌打出！', en: '— Click a tile to discard!', ja: '— 切る牌をクリック！' })
              : pick({ 'zh-TW': '（等待他家出牌）', en: '(Waiting for other seats)', ja: '（他家の手番）' })}
          </div>

          {/* Live Tenpai Wait Hints */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.76rem', color: humanTenpaiWaits.length > 0 ? '#6ee7b7' : 'var(--pc-ivory-dim)', fontWeight: 700 }}>
              {humanTenpaiWaits.length > 0
                ? pick({ 'zh-TW': '✦ 聽牌提示：', en: '✦ Tenpai Waits:', ja: '✦ 聴牌待ち：' })
                : pick({ 'zh-TW': '尚未聽牌', en: 'Not yet Tenpai', ja: '未聴牌' })}
            </span>
            {humanTenpaiWaits.map((w) => (
              <MahjongTileView key={w} tile={w} size="xs" isDora={w === doraTile} />
            ))}
          </div>
        </div>

        {/* Player's Concealed Hand */}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'center', padding: '8px 2px' }}>
          {humanHand.map((tile, idx) => {
            const isDrawnSlot = isHumanTurn && justDrawn && idx === humanHand.length - 1;
            const canClick =
              isHumanTurn &&
              !riichiFlags[humanSeatIdx] &&
              (!riichiSelectMode || humanRiichiDiscardIndices.has(idx));
            return (
              <MahjongTileView
                key={`${tile}-${idx}`}
                tile={tile}
                size="md"
                isDora={tile === doraTile}
                highlight={
                  riichiSelectMode && humanRiichiDiscardIndices.has(idx)
                    ? 'riichi'
                    : isDrawnSlot
                      ? 'drawn'
                      : 'none'
                }
                disabled={riichiSelectMode && !humanRiichiDiscardIndices.has(idx)}
                onClick={canClick ? () => dispatchUserDiscard(idx, riichiSelectMode) : undefined}
              />
            );
          })}
        </div>
      </div>

      {/* Round Result Breakdown Panel */}
      {outcome && outcome.type !== 'draw' && outcome.evalResult && (
        <div
          className="pc-panel"
          style={{
            borderColor: '#fde047',
            background: 'linear-gradient(145deg, rgba(36, 20, 62, 0.96), rgba(14, 10, 28, 0.98))',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#fde68a' }}>
              🏆 {tableSeats[outcome.winnerIdx!].name}{' '}
              {outcome.type === 'tsumo'
                ? pick({ 'zh-TW': '自摸和牌！', en: 'TSUMO WIN!', ja: 'ツモ和了！' })
                : pick({ 'zh-TW': '榮和勝利！', en: 'RON WIN!', ja: 'ロン和了！' })}
            </div>
            <div className="pc-tabular" style={{ fontWeight: 900, fontSize: '1.1rem', color: '#6ee7b7' }}>
              {outcome.evalResult.totalHan} {pick({ 'zh-TW': '翻', en: 'Han', ja: '翻' })}{' '}
              {outcome.evalResult.limitLabel ? `(${pick(outcome.evalResult.limitLabel)}) ` : ''}
              • {outcome.evalResult.points} pts
            </div>
          </div>

          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
            {hands[outcome.winnerIdx!].map((t, i) => (
              <MahjongTileView key={i} tile={t} size="sm" isDora={t === doraTile} />
            ))}
            {openMelds[outcome.winnerIdx!].map((m, mi) => (
              <div key={mi} style={{ display: 'inline-flex', gap: 2, marginLeft: 8 }}>
                {m.tiles.map((t, ti) => (
                  <MahjongTileView key={ti} tile={t} size="sm" isDora={t === doraTile} />
                ))}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {outcome.evalResult.yakus.map((y, idx) => (
              <span key={idx} className="pc-players-pill" style={{ fontSize: '0.78rem', padding: '4px 10px' }}>
                {pick(y.name)} +{y.han}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
