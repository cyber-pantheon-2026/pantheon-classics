import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps, LocalizedText } from '../../types/classics';

type YachtCategory =
  | 'ones'
  | 'twos'
  | 'threes'
  | 'fours'
  | 'fives'
  | 'sixes'
  | 'choice'
  | 'four_of_a_kind'
  | 'full_house'
  | 'small_straight'
  | 'large_straight'
  | 'yacht';

interface CategoryDef {
  id: YachtCategory;
  section: 'upper' | 'lower';
  label: LocalizedText;
  hint: LocalizedText;
}

const CATEGORIES: CategoryDef[] = [
  { id: 'ones', section: 'upper', label: { 'zh-TW': '一點 (Ones)', en: 'Ones', ja: 'エース (1)' }, hint: { 'zh-TW': '所有 1 點總和', en: 'Sum of 1s', ja: '1の合計' } },
  { id: 'twos', section: 'upper', label: { 'zh-TW': '二點 (Twos)', en: 'Twos', ja: 'デュース (2)' }, hint: { 'zh-TW': '所有 2 點總和', en: 'Sum of 2s', ja: '2の合計' } },
  { id: 'threes', section: 'upper', label: { 'zh-TW': '三點 (Threes)', en: 'Threes', ja: 'トレイ (3)' }, hint: { 'zh-TW': '所有 3 點總和', en: 'Sum of 3s', ja: '3の合計' } },
  { id: 'fours', section: 'upper', label: { 'zh-TW': '四點 (Fours)', en: 'Fours', ja: 'フォー (4)' }, hint: { 'zh-TW': '所有 4 點總和', en: 'Sum of 4s', ja: '4の合計' } },
  { id: 'fives', section: 'upper', label: { 'zh-TW': '五點 (Fives)', en: 'Fives', ja: 'ファイブ (5)' }, hint: { 'zh-TW': '所有 5 點總和', en: 'Sum of 5s', ja: '5の合計' } },
  { id: 'sixes', section: 'upper', label: { 'zh-TW': '六點 (Sixes)', en: 'Sixes', ja: 'シックス (6)' }, hint: { 'zh-TW': '所有 6 點總和', en: 'Sum of 6s', ja: '6の合計' } },
  { id: 'choice', section: 'lower', label: { 'zh-TW': '全選 (Choice)', en: 'Choice', ja: 'チョイス' }, hint: { 'zh-TW': '五顆骰子總和', en: 'Sum of all 5 dice', ja: '全5個の合計' } },
  { id: 'four_of_a_kind', section: 'lower', label: { 'zh-TW': '四條 (4 of a Kind)', en: 'Four of a Kind', ja: 'フォーダイス' }, hint: { 'zh-TW': '四顆同點→總和', en: '4 same → sum all', ja: '同じ目4個→合計' } },
  { id: 'full_house', section: 'lower', label: { 'zh-TW': '葫蘆 (Full House)', en: 'Full House', ja: 'フルハウス' }, hint: { 'zh-TW': '三同＋兩同 → 25分', en: '3 + 2 same → 25', ja: '3個+2個 → 25点' } },
  { id: 'small_straight', section: 'lower', label: { 'zh-TW': '小順 (S. Straight)', en: 'Small Straight', ja: 'S.ストレート' }, hint: { 'zh-TW': '四連號 → 30分', en: '4 in a row → 30', ja: '4連続 → 30点' } },
  { id: 'large_straight', section: 'lower', label: { 'zh-TW': '大順 (L. Straight)', en: 'Large Straight', ja: 'B.ストレート' }, hint: { 'zh-TW': '五連號 → 40分', en: '5 in a row → 40', ja: '5連続 → 40点' } },
  { id: 'yacht', section: 'lower', label: { 'zh-TW': '快艇 (Yacht!)', en: 'Yacht!', ja: 'ヨット!' }, hint: { 'zh-TW': '五顆同點 → 50分', en: '5 of a kind → 50', ja: '5個同じ → 50点' } },
];

const UPPER_CATS: YachtCategory[] = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'];
const LOWER_CATS: YachtCategory[] = ['choice', 'four_of_a_kind', 'full_house', 'small_straight', 'large_straight', 'yacht'];

type ScoreSheet = Partial<Record<YachtCategory, number>>;

function scoreCategory(cat: YachtCategory, dice: number[]): number {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  let sum = 0;
  for (const d of dice) {
    counts[d]++;
    sum += d;
  }
  switch (cat) {
    case 'ones': return counts[1] * 1;
    case 'twos': return counts[2] * 2;
    case 'threes': return counts[3] * 3;
    case 'fours': return counts[4] * 4;
    case 'fives': return counts[5] * 5;
    case 'sixes': return counts[6] * 6;
    case 'choice': return sum;
    case 'four_of_a_kind':
      return counts.some((c) => c >= 4) ? sum : 0;
    case 'full_house': {
      const vals = counts.filter((c) => c > 0);
      return (vals.includes(3) && vals.includes(2)) || vals.includes(5) ? 25 : 0;
    }
    case 'small_straight': {
      const has = (n: number) => counts[n] > 0;
      const ok =
        (has(1) && has(2) && has(3) && has(4)) ||
        (has(2) && has(3) && has(4) && has(5)) ||
        (has(3) && has(4) && has(5) && has(6));
      return ok ? 30 : 0;
    }
    case 'large_straight': {
      const has = (n: number) => counts[n] > 0;
      const ok =
        (has(1) && has(2) && has(3) && has(4) && has(5)) ||
        (has(2) && has(3) && has(4) && has(5) && has(6));
      return ok ? 40 : 0;
    }
    case 'yacht':
      return counts.some((c) => c === 5) ? 50 : 0;
  }
}

function getUpperSum(sheet: ScoreSheet): number {
  return UPPER_CATS.reduce((acc, c) => acc + (sheet[c] ?? 0), 0);
}

function getUpperBonus(sheet: ScoreSheet): number {
  return getUpperSum(sheet) >= 63 ? 35 : 0;
}

function getTotalScore(sheet: ScoreSheet): number {
  const lower = LOWER_CATS.reduce((acc, c) => acc + (sheet[c] ?? 0), 0);
  return getUpperSum(sheet) + getUpperBonus(sheet) + lower;
}

function rollDie(): number {
  return 1 + Math.floor(Math.random() * 6);
}

/** Smart AI holds selector */
function chooseAiHolds(dice: number[], sheet: ScoreSheet): boolean[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) counts[d]++;

  // Already have Yacht / Large Straight / Full House on an open slot -> hold all
  if (sheet.yacht === undefined && counts.some((c) => c === 5)) {
    return [true, true, true, true, true];
  }
  if (sheet.large_straight === undefined && scoreCategory('large_straight', dice) === 40) {
    return [true, true, true, true, true];
  }
  if (sheet.full_house === undefined && scoreCategory('full_house', dice) === 25) {
    return [true, true, true, true, true];
  }

  // Check 4-of-a-kind or 3-of-a-kind
  let bestFace = 0;
  let bestCount = 0;
  for (let f = 6; f >= 1; f--) {
    if (counts[f] > bestCount) {
      bestCount = counts[f];
      bestFace = f;
    }
  }
  if (bestCount >= 3) {
    return dice.map((d) => d === bestFace);
  }

  // Check 4-card straight if straight slots open
  if (sheet.large_straight === undefined || sheet.small_straight === undefined) {
    const straights = [
      [1, 2, 3, 4],
      [2, 3, 4, 5],
      [3, 4, 5, 6],
    ];
    for (const seq of straights) {
      const present = seq.filter((n) => counts[n] > 0);
      if (present.length === 4) {
        const used = new Set<number>();
        return dice.map((d) => {
          if (seq.includes(d) && !used.has(d)) {
            used.add(d);
            return true;
          }
          return false;
        });
      }
    }
  }

  // Keep highest pair (preferring open upper slot)
  if (bestCount === 2) {
    return dice.map((d) => d === bestFace);
  }

  // Otherwise keep 5s and 6s
  return dice.map((d) => d >= 5);
}

/** Smart AI category selector */
function chooseAiCategory(dice: number[], sheet: ScoreSheet): YachtCategory {
  const open = CATEGORIES.map((c) => c.id).filter((id) => sheet[id] === undefined);
  const upperNow = getUpperSum(sheet);

  let bestCat = open[0];
  let bestVal = -Infinity;

  for (const cat of open) {
    const pts = scoreCategory(cat, dice);
    let weight = pts;

    if (cat === 'yacht' && pts === 50) weight += 45;
    if (cat === 'large_straight' && pts === 40) weight += 30;
    if (cat === 'small_straight' && pts === 30) weight += 18;
    if (cat === 'full_house' && pts === 25) weight += 14;

    // Bonus encouragement for upper section when scoring >= 3 of that face
    const upperIdx = UPPER_CATS.indexOf(cat);
    if (upperIdx >= 0) {
      const face = upperIdx + 1;
      if (pts >= face * 3) {
        weight += upperNow < 63 ? 12 : 4;
      }
      if (upperNow < 63 && upperNow + pts >= 63) {
        weight += 35;
      }
    }

    // Penalize burning Choice early with low score
    if (cat === 'choice' && pts < 22) weight -= 10;

    // If scoring 0, prefer sacrificing low-value categories first
    if (pts === 0) {
      const sacrificeOrder: Partial<Record<YachtCategory, number>> = {
        ones: -1,
        twos: -2,
        yacht: -3,
        large_straight: -4,
        four_of_a_kind: -5,
        threes: -6,
        full_house: -7,
        small_straight: -8,
        fours: -9,
        fives: -10,
        sixes: -11,
        choice: -12,
      };
      weight = sacrificeOrder[cat] ?? -15;
    }

    if (weight > bestVal) {
      bestVal = weight;
      bestCat = cat;
    }
  }
  return bestCat;
}

const PIP_LAYOUTS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[26, 26], [74, 74]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[26, 26], [74, 26], [26, 74], [74, 74]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[26, 22], [74, 22], [26, 50], [74, 50], [26, 78], [74, 78]],
};

const PipDie: React.FC<{
  value: number;
  locked: boolean;
  rolling: boolean;
  canToggle: boolean;
  onToggle: () => void;
}> = ({ value, locked, rolling, canToggle, onToggle }) => {
  const pips = PIP_LAYOUTS[value] ?? PIP_LAYOUTS[1];
  return (
    <button
      type="button"
      disabled={!canToggle}
      onClick={onToggle}
      style={{
        position: 'relative',
        width: 68,
        height: 68,
        borderRadius: 14,
        background: locked
          ? 'linear-gradient(155deg, #fff9e6 0%, #f1ddb0 100%)'
          : 'linear-gradient(155deg, #ffffff 0%, #ede6d6 100%)',
        border: locked ? '2.5px solid #f59e0b' : '2px solid #c5b38f',
        boxShadow: locked
          ? '0 0 18px rgba(245, 158, 11, 0.55), inset 0 -4px 8px rgba(180, 130, 50, 0.25), 0 6px 14px rgba(0,0,0,0.55)'
          : 'inset 0 -4px 8px rgba(120, 100, 70, 0.22), 0 8px 16px rgba(0,0,0,0.5)',
        transform: rolling && !locked
          ? 'translateY(-6px) rotate(12deg) scale(1.04)'
          : locked
            ? 'translateY(-4px)'
            : 'none',
        transition: 'transform 140ms ease, box-shadow 140ms ease, border-color 140ms ease',
        cursor: canToggle ? 'pointer' : 'default',
      }}
      aria-label={`Die ${value}${locked ? ' locked' : ''}`}
    >
      <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', display: 'block' }}>
        {pips.map(([cx, cy], idx) => (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r={value === 1 ? 12 : 9.2}
            fill={value === 1 || value === 4 ? '#b91c1c' : '#1e1b2e'}
          />
        ))}
      </svg>
      {locked && (
        <span
          style={{
            position: 'absolute',
            top: -9,
            right: -8,
            fontSize: '0.78rem',
            background: '#1c1236',
            border: '1px solid #fae3aa',
            borderRadius: 999,
            padding: '1px 5px',
            boxShadow: '0 2px 6px rgba(0,0,0,0.6)',
          }}
        >
          🔒
        </span>
      )}
    </button>
  );
};

export const YachtDiceGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const activeSeats = useMemo(() => seats.slice(0, Math.max(1, Math.min(4, seats.length))), [seats]);

  const [sheets, setSheets] = useState<ScoreSheet[]>(() => activeSeats.map(() => ({})));
  const [turnIdx, setTurnIdx] = useState(0);
  const [roundNum, setRoundNum] = useState(1);
  const [dice, setDice] = useState<number[]>([1, 2, 3, 4, 5]);
  const [locked, setLocked] = useState<boolean[]>([false, false, false, false, false]);
  const [rollsLeft, setRollsLeft] = useState(3);
  const [isRolling, setIsRolling] = useState(false);
  const [lastNote, setLastNote] = useState<string>('');
  const [finished, setFinished] = useState(false);

  const completedRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const rollRef = useRef<(overrideLocked?: boolean[]) => void>(() => {});
  const commitRef = useRef<(cat: YachtCategory, currentDice: number[]) => void>(() => {});
  const finishMatchRef = useRef<(finalSheets: ScoreSheet[]) => void>(() => {});
  const stateSnapRef = useRef({ sheets, turnIdx, roundNum, dice, locked, rollsLeft, lastNote, finished });
  stateSnapRef.current = { sheets, turnIdx, roundNum, dice, locked, rollsLeft, lastNote, finished };

  const sync = useOnlineGameSync({
    gameId: 'yacht_dice',
    onRemoteAction: (payload, env) => {
      if (!sync.isHost) return;
      if (payload.kind === 'request_sync') {
        sync.sendGameBoardSync({ snap: stateSnapRef.current });
        return;
      }
      const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
      if (seatIdx !== stateSnapRef.current.turnIdx) return;
      if (payload.kind === 'roll') {
        rollRef.current();
      } else if (payload.kind === 'toggle_lock' && typeof payload.idx === 'number') {
        setLocked((prev) => prev.map((v, i) => (i === payload.idx ? !v : v)));
      } else if (payload.kind === 'unlock_all') {
        setLocked([false, false, false, false, false]);
      } else if (payload.kind === 'score' && typeof payload.cat === 'string') {
        commitRef.current(payload.cat as YachtCategory, stateSnapRef.current.dice);
      }
    },
    onRemoteBoardSync: (payload) => {
      if (sync.isHost) return;
      const snap = payload.snap as typeof stateSnapRef.current | undefined;
      if (!snap) return;
      setSheets(snap.sheets);
      setTurnIdx(snap.turnIdx);
      setRoundNum(snap.roundNum);
      setDice(snap.dice);
      setLocked(snap.locked);
      setRollsLeft(snap.rollsLeft);
      setLastNote(snap.lastNote);
      if (snap.finished && !completedRef.current) {
        finishMatchRef.current(snap.sheets);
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
      snap: { sheets, turnIdx, roundNum, dice, locked, rollsLeft, lastNote, finished },
    });
  }, [dice, finished, lastNote, locked, rollsLeft, roundNum, sheets, sync, turnIdx]);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  const currentSeat = activeSeats[turnIdx] ?? activeSeats[0];
  const canActNow = sync.canControlSeat(turnIdx, currentSeat.isAi);
  const hasRolled = rollsLeft < 3;

  const finishMatch = useCallback(
    (finalSheets: ScoreSheet[]) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setFinished(true);

      const totals = finalSheets.map((s) => getTotalScore(s));
      let bestIdx = 0;
      for (let i = 1; i < totals.length; i++) {
        if (totals[i] > totals[bestIdx]) bestIdx = i;
      }
      const maxScore = totals[bestIdx];
      const tied = totals.filter((t) => t === maxScore).length > 1;
      const winner = activeSeats[bestIdx];
      const humanWon = sync.isOnline
        ? !tied && bestIdx === sync.mySeatIndex
        : activeSeats.length === 1
          ? maxScore >= 160
          : !tied && !winner.isAi;

      if (tied && activeSeats.length > 1) {
        parlorAudio.playWin();
      } else if (humanWon || activeSeats.length === 1) {
        parlorAudio.playWin();
      } else {
        parlorAudio.playLose();
      }

      const summary: LocalizedText =
        activeSeats.length === 1
          ? {
              'zh-TW': `${winner.name} 完成 12 輪快艇骰子，總分 ${maxScore} 分！`,
              en: `${winner.name} finished 12 rounds with ${maxScore} pts!`,
              ja: `${winner.name} が全12ラウンドを ${maxScore} 点で完走！`,
            }
          : tied
            ? {
                'zh-TW': `平手！最高分為 ${maxScore} 分！`,
                en: `Draw game! Top score: ${maxScore} pts!`,
                ja: `引き分け！最高スコアは ${maxScore} 点！`,
              }
            : {
                'zh-TW': `${winner.name} 以 ${maxScore} 分奪下快艇骰子冠軍！`,
                en: `${winner.name} wins Yacht Dice with ${maxScore} pts!`,
                ja: `${winner.name} が ${maxScore} 点でヨットダイス優勝！`,
              };

      onComplete({
        outcome:
          activeSeats.length === 1
            ? 'win'
            : tied
              ? 'draw'
              : humanWon
                ? 'win'
                : 'loss',
        score: sync.isOnline ? totals[sync.mySeatIndex] ?? maxScore : maxScore,
        winnerSeat: tied ? undefined : winner.seatIndex,
        winnerName: tied ? undefined : winner.name,
        summary,
        medal: maxScore >= 240 ? 'gold' : maxScore >= 190 ? 'silver' : 'bronze',
      });
    },
    [activeSeats, onComplete, sync.isOnline, sync.mySeatIndex],
  );
  finishMatchRef.current = finishMatch;

  const performRoll = useCallback(
    (overrideLocked?: boolean[]) => {
      if (rollsLeft <= 0 || isRolling || finished) return;
      parlorAudio.playDiceRoll();
      setIsRolling(true);
      const lockMask = rollsLeft === 3 ? [false, false, false, false, false] : (overrideLocked ?? locked);
      if (rollsLeft === 3) setLocked([false, false, false, false, false]);

      schedule(() => {
        setDice((prev) => prev.map((v, i) => (lockMask[i] ? v : rollDie())));
        setRollsLeft((r) => Math.max(0, r - 1));
        setIsRolling(false);
      }, 220);
    },
    [finished, isRolling, locked, rollsLeft, schedule],
  );
  rollRef.current = performRoll;

  const commitCategory = useCallback(
    (cat: YachtCategory, currentDice: number[]) => {
      if (finished) return;
      const pts = scoreCategory(cat, currentDice);
      if (cat === 'yacht' && pts === 50) {
        parlorAudio.playAlert();
      } else {
        parlorAudio.playWoodPiece();
      }

      const nextSheets = sheets.map((s, idx) => (idx === turnIdx ? { ...s, [cat]: pts } : s));
      setSheets(nextSheets);

      const catDef = CATEGORIES.find((c) => c.id === cat);
      setLastNote(
        `${currentSeat.name} → ${catDef ? pick(catDef.label) : cat}: +${pts}`,
      );

      const allDone = nextSheets.every((s) => CATEGORIES.every((c) => s[c.id] !== undefined));
      if (allDone) {
        finishMatch(nextSheets);
        return;
      }

      const nextTurn = (turnIdx + 1) % activeSeats.length;
      setTurnIdx(nextTurn);
      if (nextTurn === 0) setRoundNum((r) => r + 1);
      setRollsLeft(3);
      setLocked([false, false, false, false, false]);
    },
    [activeSeats.length, currentSeat.name, finishMatch, finished, pick, sheets, turnIdx],
  );
  commitRef.current = commitCategory;

  // Smooth AI turn driver (Host-only when online)
  useEffect(() => {
    if (finished || !sync.shouldRunAi(currentSeat.isAi) || isRolling) return;

    if (rollsLeft === 3) {
      const id = schedule(() => performRoll([false, false, false, false, false]), 480);
      return () => window.clearTimeout(id);
    }

    const mySheet = sheets[turnIdx];
    const desiredHolds = chooseAiHolds(dice, mySheet);
    const allHeld = desiredHolds.every(Boolean);

    if (rollsLeft > 0 && !allHeld) {
      const id = schedule(() => {
        setLocked(desiredHolds);
        schedule(() => performRoll(desiredHolds), 380);
      }, 420);
      return () => window.clearTimeout(id);
    }

    const id = schedule(() => {
      const pickCat = chooseAiCategory(dice, mySheet);
      commitCategory(pickCat, dice);
    }, 520);
    return () => window.clearTimeout(id);
  }, [commitCategory, currentSeat.isAi, dice, finished, isRolling, performRoll, rollsLeft, schedule, sheets, turnIdx]);

  const toggleLock = (idx: number) => {
    if (!canActNow || !hasRolled || rollsLeft === 0 || isRolling || finished) return;
    parlorAudio.playUiClick();
    if (sync.isOnline && !sync.isHost) {
      sync.sendGameAction({ kind: 'toggle_lock', idx, seatIndex: sync.mySeatIndex });
      return;
    }
    setLocked((prev) => prev.map((v, i) => (i === idx ? !v : v)));
  };

  const handleUserRoll = () => {
    if (!canActNow || rollsLeft <= 0 || isRolling || finished) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playDiceRoll();
      sync.sendGameAction({ kind: 'roll', seatIndex: sync.mySeatIndex });
      return;
    }
    performRoll();
  };

  const handleUserUnlockAll = () => {
    if (!canActNow) return;
    parlorAudio.playUiClick();
    if (sync.isOnline && !sync.isHost) {
      sync.sendGameAction({ kind: 'unlock_all', seatIndex: sync.mySeatIndex });
      return;
    }
    setLocked([false, false, false, false, false]);
  };

  const handleUserScore = (cat: YachtCategory) => {
    if (!canActNow) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playWoodPiece();
      sync.sendGameAction({ kind: 'score', cat, seatIndex: sync.mySeatIndex });
      return;
    }
    commitCategory(cat, dice);
  };

  return (
    <div style={{ width: '100%', maxWidth: 960, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Top Status Bar */}
      <div className="pc-status-bar" style={{ maxWidth: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AvatarBadge
            avatarId={currentSeat.avatarId}
            size="sm"
            active
            isAi={currentSeat.isAi}
            label={currentSeat.name}
          />
          <span style={{ color: 'var(--pc-gold-bright)' }}>
            {pick({
              'zh-TW': `第 ${roundNum} / 12 輪`,
              en: `Round ${roundNum} / 12`,
              ja: `ラウンド ${roundNum} / 12`,
            })}
          </span>
        </div>
        <div style={{ fontSize: '0.82rem', color: 'var(--pc-ivory-muted)' }}>
          {lastNote ||
            pick({
              'zh-TW': '每回合最多擲骰 3 次，點擊骰子鎖定點數！',
              en: 'Up to 3 rolls per turn. Click dice to lock them!',
              ja: '1ターン最大3回振れます。クリックでダイスをキープ！',
            })}
        </div>
        <span className="pc-tabular" style={{ color: '#fde68a' }}>
          {pick({
            'zh-TW': `剩餘擲骰：${rollsLeft}`,
            en: `Rolls left: ${rollsLeft}`,
            ja: `残りロール：${rollsLeft}`,
          })}
        </span>
      </div>

      {/* Main Split: Dice Tray + Scorecard */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 310px), 1fr))',
          gap: 14,
          alignItems: 'start',
        }}
      >
        {/* Left: Luxury Wood-Rimmed Felt Dice Tray */}
        <div
          className="pc-panel"
          style={{
            padding: 12,
            backgroundColor: '#4a2917',
            backgroundImage:
              'linear-gradient(155deg, rgba(84, 46, 22, 0.65) 0%, rgba(38, 19, 12, 0.82) 100%), var(--pc-tex-board-wood)',
            backgroundSize: 'cover, 280px 280px',
            border: '2px solid var(--pc-gold-border-strong)',
            boxShadow: '0 18px 42px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(250, 227, 170, 0.35)',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 18,
              padding: '20px 16px',
              borderRadius: 12,
              backgroundColor: '#0b4739',
              backgroundImage:
                'radial-gradient(circle at 50% 35%, rgba(18, 96, 76, 0.3) 0%, rgba(6, 26, 22, 0.68) 100%), var(--pc-tex-billiards-felt)',
              backgroundSize: 'cover, 300px 300px',
              border: '1.5px solid rgba(0, 245, 255, 0.32)',
              boxShadow: 'inset 0 6px 22px rgba(0, 0, 0, 0.58), 0 0 16px rgba(0, 245, 255, 0.12)',
            }}
          >
          <div style={{ fontSize: '0.82rem', color: 'var(--pc-gold)', fontWeight: 700, letterSpacing: '0.08em' }}>
            {pick({
              'zh-TW': '✦ 星界翡翠骰盤 ✦',
              en: '✦ ASTRAL FELT DICE TRAY ✦',
              ja: '✦ 星界ダイストレイ ✦',
            })}
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center', padding: '10px 4px' }}>
            {dice.map((val, idx) => (
              <PipDie
                key={idx}
                value={val}
                locked={locked[idx]}
                rolling={isRolling}
                canToggle={canActNow && hasRolled && rollsLeft > 0 && !isRolling && !finished}
                onToggle={() => toggleLock(idx)}
              />
            ))}
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              className="pc-btn pc-btn--gold"
              disabled={!canActNow || rollsLeft <= 0 || isRolling || finished}
              onClick={handleUserRoll}
              style={{ minWidth: 168, padding: '11px 22px', fontSize: '0.96rem' }}
            >
              🎲{' '}
              {rollsLeft === 3
                ? pick({ 'zh-TW': '擲出五顆骰子', en: 'Roll All 5 Dice', ja: '5個まとめて振る' })
                : pick({
                    'zh-TW': `重擲未鎖定 (${rollsLeft})`,
                    en: `Re-roll Unlocked (${rollsLeft})`,
                    ja: `振り直す (${rollsLeft})`,
                  })}
            </button>
            {hasRolled && rollsLeft > 0 && canActNow && !finished && (
              <button
                type="button"
                className="pc-btn pc-btn--sm"
                onClick={handleUserUnlockAll}
              >
                {pick({ 'zh-TW': '全部解鎖', en: 'Unlock All', ja: '全解除' })}
              </button>
            )}
          </div>

          <div style={{ fontSize: '0.78rem', color: 'var(--pc-ivory-muted)', textAlign: 'center', lineHeight: 1.5 }}>
            {!hasRolled
              ? pick({
                  'zh-TW': '先擲第一次骰子，右側計分表會即時預覽每一項得分！',
                  en: 'Roll once to preview live scores across all 12 categories!',
                  ja: 'まず1回振ると、右のスコア表に獲得予定点が表示されます！',
                })
              : currentSeat.isAi
                ? pick({
                    'zh-TW': `${currentSeat.name} 正在思考最佳鎖定組合…`,
                    en: `${currentSeat.name} is calculating optimal holds...`,
                    ja: `${currentSeat.name} が最適な役を思考中…`,
                  })
                : pick({
                    'zh-TW': '點擊骰子鎖定 / 解鎖，或直接點擊右側計分表填分！',
                    en: 'Click dice to lock/unlock, or click any open row to score!',
                    ja: 'ダイスをキープするか、右の空欄をクリックして確定！',
                  })}
          </div>

          {/* Player Score Pills */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
            {activeSeats.map((s, i) => (
              <div
                key={s.seatIndex}
                style={{
                  flex: '1 1 110px',
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: i === turnIdx ? '1.5px solid var(--pc-gold-bright)' : '1px solid rgba(226,194,125,0.22)',
                  background: i === turnIdx ? 'rgba(226,194,125,0.14)' : 'rgba(10,7,22,0.55)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                }}
              >
                <span style={{ fontSize: '0.76rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {s.name}
                </span>
                <span className="pc-tabular" style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--pc-gold-bright)' }}>
                  {getTotalScore(sheets[i])}
                </span>
              </div>
            ))}
          </div>
          </div>
        </div>

        {/* Right: Full 12-Category Scorecard */}
        <div className="pc-panel" style={{ padding: '12px 14px', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--pc-gold-border)' }}>
                <th style={{ textAlign: 'left', padding: '6px 6px', color: 'var(--pc-gold-bright)' }}>
                  {pick({ 'zh-TW': '計分項目', en: 'Category', ja: '役・項目' })}
                </th>
                {activeSeats.map((s, idx) => (
                  <th
                    key={s.seatIndex}
                    style={{
                      textAlign: 'center',
                      padding: '6px 6px',
                      minWidth: 62,
                      color: idx === turnIdx ? '#fde68a' : 'var(--pc-ivory-muted)',
                      background: idx === turnIdx ? 'rgba(226,194,125,0.12)' : 'transparent',
                      borderRadius: '6px 6px 0 0',
                    }}
                  >
                    {s.name.slice(0, 6)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CATEGORIES.map((cat, rowIdx) => {
                const isUpperEnd = rowIdx === 5;
                return (
                  <React.Fragment key={cat.id}>
                    <tr style={{ borderBottom: '1px solid rgba(226,194,125,0.12)' }}>
                      <td style={{ padding: '6px 6px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--pc-ivory)' }}>{pick(cat.label)}</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--pc-ivory-dim)' }}>{pick(cat.hint)}</div>
                      </td>
                      {activeSeats.map((s, pIdx) => {
                        const val = sheets[pIdx][cat.id];
                        const isActiveOpen =
                          pIdx === turnIdx &&
                          val === undefined &&
                          hasRolled &&
                          canActNow &&
                          !isRolling &&
                          !finished;
                        const preview = scoreCategory(cat.id, dice);
                        return (
                          <td
                            key={s.seatIndex}
                            style={{
                              textAlign: 'center',
                              padding: '4px 4px',
                              background: pIdx === turnIdx ? 'rgba(226,194,125,0.07)' : 'transparent',
                            }}
                          >
                            {val !== undefined ? (
                              <span
                                className="pc-tabular"
                                style={{
                                  fontWeight: 800,
                                  color: val > 0 ? 'var(--pc-ivory)' : 'var(--pc-ivory-dim)',
                                }}
                              >
                                {val}
                              </span>
                            ) : isActiveOpen ? (
                              <button
                                type="button"
                                className="pc-tabular"
                                onClick={() => handleUserScore(cat.id)}
                                style={{
                                  width: '100%',
                                  padding: '5px 6px',
                                  borderRadius: 7,
                                  border:
                                    preview > 0
                                      ? '1px solid rgba(52, 211, 153, 0.7)'
                                      : '1px dashed rgba(226, 194, 125, 0.35)',
                                  background:
                                    preview > 0
                                      ? 'rgba(16, 185, 129, 0.22)'
                                      : 'rgba(255, 255, 255, 0.04)',
                                  color: preview > 0 ? '#6ee7b7' : 'var(--pc-ivory-dim)',
                                  fontWeight: 800,
                                }}
                              >
                                +{preview}
                              </button>
                            ) : (
                              <span style={{ color: 'rgba(255,255,255,0.2)' }}>—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                    {isUpperEnd && (
                      <tr style={{ background: 'rgba(226,194,125,0.1)', borderBottom: '1px solid var(--pc-gold-border)' }}>
                        <td style={{ padding: '6px 6px', fontWeight: 800, color: 'var(--pc-gold-bright)', fontSize: '0.78rem' }}>
                          {pick({
                            'zh-TW': '上區獎勵 (≥63 → +35)',
                            en: 'Upper Bonus (≥63 → +35)',
                            ja: 'ボーナス (63以上→+35)',
                          })}
                        </td>
                        {activeSeats.map((s, pIdx) => {
                          const uSum = getUpperSum(sheets[pIdx]);
                          const bonus = getUpperBonus(sheets[pIdx]);
                          return (
                            <td key={s.seatIndex} className="pc-tabular" style={{ textAlign: 'center', padding: '6px 4px', fontSize: '0.75rem' }}>
                              <div style={{ color: bonus > 0 ? '#6ee7b7' : 'var(--pc-ivory-muted)', fontWeight: 800 }}>
                                {bonus > 0 ? '+35' : `${uSum}/63`}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              <tr style={{ borderTop: '2px solid var(--pc-gold-border-strong)', background: 'rgba(226,194,125,0.14)' }}>
                <td style={{ padding: '8px 6px', fontWeight: 900, color: 'var(--pc-gold-bright)' }}>
                  {pick({ 'zh-TW': '總分 TOTAL', en: 'TOTAL', ja: '合計 TOTAL' })}
                </td>
                {activeSeats.map((s, pIdx) => (
                  <td
                    key={s.seatIndex}
                    className="pc-tabular"
                    style={{ textAlign: 'center', padding: '8px 4px', fontWeight: 900, fontSize: '0.96rem', color: '#fde68a' }}
                  >
                    {getTotalScore(sheets[pIdx])}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
