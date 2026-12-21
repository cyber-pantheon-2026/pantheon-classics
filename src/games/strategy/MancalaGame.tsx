import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps } from '../../types/classics';

// Kalah indices:
// 0..5: Seat 0 (Bottom, left->right)
// 6:    Seat 0 Store (Right)
// 7..12: Seat 1 (Top, right->left, displayed 12..7 left->right)
// 13:   Seat 1 Store (Left)
const INITIAL_PITS = [4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0];

const GEM_COLORS = [
  'radial-gradient(circle at 32% 28%, #e0f2fe, #38bdf8 55%, #0369a1 100%)', // Sapphire
  'radial-gradient(circle at 32% 28%, #f3e8ff, #c084fc 55%, #6b21a8 100%)', // Amethyst
  'radial-gradient(circle at 32% 28%, #d1fae5, #34d399 55%, #047857 100%)', // Emerald
  'radial-gradient(circle at 32% 28%, #fef3c7, #fbbf24 55%, #b45309 100%)', // Citrine
  'radial-gradient(circle at 32% 28%, #ffe4e6, #fb7185 55%, #be123c 100%)', // Ruby
  'radial-gradient(circle at 32% 28%, #ffffff, #e2e8f0 55%, #64748b 100%)', // Starlight Pearl
] as const;

interface SowResult {
  pits: number[];
  extraTurn: boolean;
  captured: number;
  lastIdx: number;
  ended: boolean;
}

function ownPitRange(player: 0 | 1): [number, number] {
  return player === 0 ? [0, 5] : [7, 12];
}

function ownStore(player: 0 | 1): number {
  return player === 0 ? 6 : 13;
}

function oppStore(player: 0 | 1): number {
  return player === 0 ? 13 : 6;
}

function simulateSow(pits: number[], pitIdx: number, player: 0 | 1): SowResult {
  const next = [...pits];
  let stones = next[pitIdx];
  next[pitIdx] = 0;

  const myStore = ownStore(player);
  const skipStore = oppStore(player);
  const [minPit, maxPit] = ownPitRange(player);

  let idx = pitIdx;
  while (stones > 0) {
    idx = (idx + 1) % 14;
    if (idx === skipStore) continue;
    next[idx] += 1;
    stones -= 1;
  }

  let captured = 0;
  const extraTurn = idx === myStore;

  // Opposite-pit capture: landed in own previously empty pit with stones across
  if (!extraTurn && idx >= minPit && idx <= maxPit && next[idx] === 1) {
    const oppIdx = 12 - idx;
    if (next[oppIdx] > 0) {
      captured = next[oppIdx] + 1;
      next[myStore] += captured;
      next[oppIdx] = 0;
      next[idx] = 0;
    }
  }

  // Check if either side is now completely empty -> sweep remaining
  let side0 = 0;
  let side1 = 0;
  for (let i = 0; i <= 5; i++) side0 += next[i];
  for (let i = 7; i <= 12; i++) side1 += next[i];

  let ended = false;
  if (side0 === 0 || side1 === 0) {
    ended = true;
    next[6] += side0;
    next[13] += side1;
    for (let i = 0; i <= 5; i++) next[i] = 0;
    for (let i = 7; i <= 12; i++) next[i] = 0;
  }

  return { pits: next, extraTurn: !ended && extraTurn, captured, lastIdx: idx, ended };
}

function evaluateMancala(pits: number[], aiPlayer: 0 | 1): number {
  const myS = ownStore(aiPlayer);
  const opS = oppStore(aiPlayer);
  const [myMin, myMax] = ownPitRange(aiPlayer);
  const [opMin, opMax] = ownPitRange(aiPlayer === 0 ? 1 : 0);

  let mySide = 0;
  let opSide = 0;
  for (let i = myMin; i <= myMax; i++) mySide += pits[i];
  for (let i = opMin; i <= opMax; i++) opSide += pits[i];

  return (pits[myS] - pits[opS]) * 4 + (mySide - opSide);
}

function alphaBetaMancala(
  pits: number[],
  depth: number,
  alpha: number,
  beta: number,
  currentPlayer: 0 | 1,
  aiPlayer: 0 | 1,
): number {
  const [minP, maxP] = ownPitRange(currentPlayer);
  const legal: number[] = [];
  for (let i = minP; i <= maxP; i++) {
    if (pits[i] > 0) legal.push(i);
  }

  if (depth === 0 || legal.length === 0) {
    return evaluateMancala(pits, aiPlayer);
  }

  const maximizing = currentPlayer === aiPlayer;
  const opp: 0 | 1 = currentPlayer === 0 ? 1 : 0;

  if (maximizing) {
    let best = -Infinity;
    for (const pit of legal) {
      const res = simulateSow(pits, pit, currentPlayer);
      let val: number;
      if (res.ended) {
        const diff = res.pits[ownStore(aiPlayer)] - res.pits[oppStore(aiPlayer)];
        val = diff > 0 ? 10_000 + diff : diff < 0 ? -10_000 + diff : 0;
      } else {
        const nextPlayer = res.extraTurn ? currentPlayer : opp;
        val =
          alphaBetaMancala(res.pits, depth - 1, alpha, beta, nextPlayer, aiPlayer) +
          (res.extraTurn ? 3 : 0) +
          res.captured * 0.5;
      }
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const pit of legal) {
      const res = simulateSow(pits, pit, currentPlayer);
      let val: number;
      if (res.ended) {
        const diff = res.pits[ownStore(aiPlayer)] - res.pits[oppStore(aiPlayer)];
        val = diff > 0 ? 10_000 + diff : diff < 0 ? -10_000 + diff : 0;
      } else {
        const nextPlayer = res.extraTurn ? currentPlayer : opp;
        val = alphaBetaMancala(res.pits, depth - 1, alpha, beta, nextPlayer, aiPlayer);
      }
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function chooseMancalaPit(pits: number[], aiPlayer: 0 | 1): number | null {
  const [minP, maxP] = ownPitRange(aiPlayer);
  const legal: number[] = [];
  for (let i = minP; i <= maxP; i++) {
    if (pits[i] > 0) legal.push(i);
  }
  if (legal.length === 0) return null;

  const opp: 0 | 1 = aiPlayer === 0 ? 1 : 0;
  let bestPit = legal[0];
  let bestVal = -Infinity;

  for (const pit of legal) {
    const res = simulateSow(pits, pit, aiPlayer);
    let val: number;
    if (res.ended) {
      const diff = res.pits[ownStore(aiPlayer)] - res.pits[oppStore(aiPlayer)];
      val = diff > 0 ? 10_000 + diff : diff < 0 ? -10_000 + diff : 0;
    } else {
      const nextPlayer = res.extraTurn ? aiPlayer : opp;
      val =
        alphaBetaMancala(res.pits, 4, -Infinity, Infinity, nextPlayer, aiPlayer) +
        (res.extraTurn ? 4 : 0) +
        res.captured * 0.6 +
        Math.random() * 0.4;
    }
    if (val > bestVal) {
      bestVal = val;
      bestPit = pit;
    }
  }
  return bestPit;
}

/** Render clustered astral gems deterministically inside a pit or store */
const GemCluster: React.FC<{ count: number; pitSeed: number; isStore?: boolean }> = ({
  count,
  pitSeed,
  isStore = false,
}) => {
  const visible = Math.min(count, isStore ? 26 : 16);
  const gems: React.ReactNode[] = [];

  for (let i = 0; i < visible; i++) {
    const angle = i * 2.39996 + pitSeed * 0.9; // golden angle phyllotaxis
    const radius = isStore
      ? Math.min(36, 7 + Math.sqrt(i) * 7.2)
      : Math.min(32, 6 + Math.sqrt(i) * 7.6);
    const xPct = 50 + Math.cos(angle) * (isStore ? radius * 0.72 : radius);
    const yPct = 50 + Math.sin(angle) * (isStore ? radius * 1.15 : radius);
    const color = GEM_COLORS[(pitSeed * 5 + i) % GEM_COLORS.length];

    gems.push(
      <span
        key={i}
        style={{
          position: 'absolute',
          left: `${xPct}%`,
          top: `${yPct}%`,
          width: isStore ? 13 : 11,
          height: isStore ? 13 : 11,
          transform: 'translate(-50%, -50%)',
          borderRadius: '50%',
          background: color,
          boxShadow: '0 2px 4px rgba(0, 0, 0, 0.65), 0 0 6px rgba(255, 255, 255, 0.28)',
          pointerEvents: 'none',
        }}
      />,
    );
  }

  return <>{gems}</>;
};

export const MancalaGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const [pits, setPits] = useState<number[]>(() => [...INITIAL_PITS]);
  const [turn, setTurn] = useState<0 | 1>(0);
  const [turnTick, setTurnTick] = useState(0);
  const [lastPit, setLastPit] = useState<number | null>(null);
  const [eventBanner, setEventBanner] = useState<string | null>(null);
  const [gameOver, setGameOver] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);

  const completedRef = useRef(false);
  const sowRef = useRef<(pitIdx: number, isRemote?: boolean) => void>(() => {});

  const sync = useOnlineGameSync({
    gameId: 'mancala',
    onRemoteAction: (payload) => {
      if (payload.kind === 'move' && typeof payload.pitIdx === 'number') {
        sowRef.current(payload.pitIdx, true);
      }
    },
    onRemoteBoardSync: (payload) => {
      if (Array.isArray(payload.pits)) {
        setPits(payload.pits as number[]);
        if (payload.turn === 0 || payload.turn === 1) setTurn(payload.turn);
        if (typeof payload.lastPit === 'number' || payload.lastPit === null) {
          setLastPit(payload.lastPit as number | null);
        }
        if (typeof payload.gameOver === 'boolean') setGameOver(payload.gameOver);
        setTurnTick((t) => t + 1);
      }
    },
  });

  const seat0 = seats[0];
  const seat1 = seats[1] ?? seats[0];
  const activeSeat = turn === 0 ? seat0 : seat1;

  const handleSow = useCallback(
    (pitIdx: number, isRemote = false) => {
      if (gameOver) return;
      const [minP, maxP] = ownPitRange(turn);
      if (pitIdx < minP || pitIdx > maxP || pits[pitIdx] === 0) return;

      const res = simulateSow(pits, pitIdx, turn);
      const nextTurn: 0 | 1 = res.ended || res.extraTurn ? turn : turn === 0 ? 1 : 0;
      setPits(res.pits);
      setLastPit(res.lastIdx);
      setTurnTick((t) => t + 1);

      if (sync.isOnline) {
        if (!isRemote) {
          sync.sendGameAction({ kind: 'move', pitIdx });
        }
        if (sync.isHost) {
          sync.sendGameBoardSync({
            pits: res.pits,
            turn: nextTurn,
            lastPit: res.lastIdx,
            gameOver: res.ended,
          });
        }
      }

      if (res.captured > 0 || res.extraTurn) {
        parlorAudio.playAlert();
      } else {
        parlorAudio.playWoodPiece();
      }

      if (res.ended) {
        setGameOver(true);
        setEventBanner(
          pick({
            'zh-TW': '✦ 一側清空，剩餘星寶石全數收入各自信標庫！',
            en: '✦ Side cleared — remaining gems swept into stores!',
            ja: '✦ 片側が空になり、残りの宝石がストアへ回収されました！',
          }),
        );
        if (!completedRef.current) {
          completedRef.current = true;
          const s0 = res.pits[6];
          const s1 = res.pits[13];
          if (s0 === s1) {
            onComplete({
              outcome: 'draw',
              score: s0,
              summary: {
                'zh-TW': `雙方各得 ${s0} 顆星寶石，平手！`,
                en: `Tied ${s0}–${s1} gems — Draw!`,
                ja: `${s0}対${s1}で引き分け！`,
              },
            });
          } else {
            const winnerSeat = s0 > s1 ? 0 : 1;
            const winner = winnerSeat === 0 ? seat0 : seat1;
            const didWin = sync.isOnline ? winnerSeat === sync.mySeatIndex : !winner.isAi;
            onComplete({
              outcome: didWin ? 'win' : 'loss',
              winnerSeat,
              winnerName: winner.name,
              score: Math.max(s0, s1),
              summary: {
                'zh-TW': `${winner.name} 以 ${Math.max(s0, s1)} : ${Math.min(s0, s1)} 顆寶石獲勝！`,
                en: `${winner.name} wins ${Math.max(s0, s1)}–${Math.min(s0, s1)} gems!`,
                ja: `${winner.name} が ${Math.max(s0, s1)}対${Math.min(s0, s1)} で勝利！`,
              },
            });
          }
        }
        return;
      }

      if (res.extraTurn) {
        setEventBanner(
          pick({
            'zh-TW': `✦ 落入自家寶庫！${activeSeat.name} 獲得額外回合！`,
            en: `✦ Landed in own store — Extra Turn for ${activeSeat.name}!`,
            ja: `✦ 自分のストアに着地！${activeSeat.name} の追加ターン！`,
          }),
        );
      } else if (res.captured > 0) {
        setEventBanner(
          pick({
            'zh-TW': `✦ 空坑截胡！${activeSeat.name} 捕獲對側 +${res.captured} 顆寶石！`,
            en: `✦ Opposite Capture! ${activeSeat.name} claimed +${res.captured} gems!`,
            ja: `✦ 対岸キャプチャ！${activeSeat.name} が +${res.captured} 個獲得！`,
          }),
        );
        setTurn(turn === 0 ? 1 : 0);
      } else {
        setEventBanner(null);
        setTurn(turn === 0 ? 1 : 0);
      }
    },
    [activeSeat.name, gameOver, onComplete, pick, pits, seat0, seat1, sync, turn],
  );
  sowRef.current = handleSow;

  // AI Turn Effect (Host-only when online; turnTick ensures extra turns also trigger AI!)
  useEffect(() => {
    if (gameOver || !sync.shouldRunAi(activeSeat?.isAi ?? false)) {
      setAiThinking(false);
      return;
    }
    setAiThinking(true);
    const timer = window.setTimeout(() => {
      const pit = chooseMancalaPit(pits, turn);
      setAiThinking(false);
      if (pit !== null) {
        handleSow(pit);
      }
    }, 520);

    return () => window.clearTimeout(timer);
  }, [activeSeat?.isAi, gameOver, handleSow, pits, sync, turn, turnTick]);

  const topPits = [12, 11, 10, 9, 8, 7];
  const bottomPits = [0, 1, 2, 3, 4, 5];

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Status Bar */}
      <div className="pc-status-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AvatarBadge
            avatarId={seat0.avatarId}
            size="sm"
            active={!gameOver && turn === 0}
            isAi={seat0.isAi}
            label={seat0.name}
            sublabel={`💎 ${pits[6]}`}
          />
          <span className="pc-tabular" style={{ color: 'var(--pc-gold-bright)', fontWeight: 900 }}>
            {pits[6]} : {pits[13]}
          </span>
          <AvatarBadge
            avatarId={seat1.avatarId}
            size="sm"
            active={!gameOver && turn === 1}
            isAi={seat1.isAi}
            label={seat1.name}
            sublabel={`💎 ${pits[13]}`}
          />
        </div>

        <span style={{ color: 'var(--pc-gold-bright)', fontSize: '0.86rem' }}>
          {gameOver
            ? pick({ 'zh-TW': '✦ 對局結束', en: '✦ Match Over', ja: '✦ 対局終了' })
            : aiThinking
              ? pick({
                  'zh-TW': `${activeSeat.name} 盤算播棋路線中…`,
                  en: `${activeSeat.name} is planning a sow…`,
                  ja: `${activeSeat.name} が思考中…`,
                })
              : pick({
                  'zh-TW': `輪到 ${activeSeat.name} 選擇自家棋坑（逆時針播種）`,
                  en: `${activeSeat.name}'s Turn — Choose a Pit (Counter-Clockwise)`,
                  ja: `${activeSeat.name} の番 — ピットを選択（反時計回り）`,
                })}
        </span>
      </div>

      {eventBanner && (
        <div
          className="pc-panel"
          style={{
            padding: '7px 16px',
            borderColor: 'var(--pc-gold-bright)',
            color: 'var(--pc-gold-bright)',
            fontSize: '0.84rem',
            fontWeight: 700,
          }}
        >
          {eventBanner}
        </div>
      )}

      {/* Carved Walnut & Kaya Mancala Board */}
      <div
        className="pc-panel pc-mancala-board"
        style={{
          width: 'min(100%, 760px)',
          padding: '18px 16px',
          borderRadius: 28,
          backgroundColor: '#4c2b18',
          backgroundImage:
            'linear-gradient(160deg, rgba(92, 50, 24, 0.6) 0%, rgba(54, 26, 16, 0.72) 55%, rgba(30, 14, 12, 0.84) 100%), var(--pc-tex-board-wood)',
          backgroundSize: 'cover, 320px 320px',
          border: '2px solid var(--pc-gold-border-strong)',
          boxShadow: '0 22px 50px rgba(0, 0, 0, 0.76), inset 0 1px 0 rgba(250, 227, 170, 0.38)',
          userSelect: 'none',
        }}
      >
        {/* Top Seat Label */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
            padding: '0 8px',
            fontSize: '0.76rem',
            color: turn === 1 ? 'var(--pc-gold-bright)' : 'var(--pc-ivory-muted)',
            fontWeight: 700,
          }}
        >
          <span>← {seat1.name} {pick({ 'zh-TW': '寶庫', en: 'Store', ja: 'ストア' })}</span>
          <span>
            {seat1.name} {pick({ 'zh-TW': '上方棋排（← 逆時針）', en: 'Top Row (← CCW)', ja: '上段（← 反時計回り）' })}
          </span>
        </div>

        {/* Main 3-Column Board Layout: Left Store | 2x6 Pits | Right Store */}
        <div
          className="pc-mancala-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(64px, 0.95fr) 6fr minmax(64px, 0.95fr)',
            gap: 12,
            alignItems: 'stretch',
          }}
        >
          {/* Left Store: Seat 1 (index 13) */}
          <div
            className="pc-mancala-store"
            style={{
              position: 'relative',
              minHeight: 196,
              borderRadius: 34,
              backgroundColor: '#1d100a',
              backgroundImage:
                'radial-gradient(ellipse at 50% 45%, rgba(44, 24, 14, 0.68) 0%, rgba(16, 8, 5, 0.88) 100%), var(--pc-tex-board-wood)',
              backgroundSize: 'cover, 240px 240px',
              border:
                lastPit === 13
                  ? '2px solid var(--pc-gold-bright)'
                  : '1.5px solid rgba(226, 194, 125, 0.45)',
              boxShadow: 'inset 0 6px 16px rgba(0, 0, 0, 0.82)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 6px',
            }}
          >
            <GemCluster count={pits[13]} pitSeed={13} isStore />
            <span
              className="pc-tabular"
              style={{
                position: 'relative',
                zIndex: 2,
                padding: '3px 10px',
                borderRadius: 999,
                background: 'rgba(12, 8, 26, 0.86)',
                border: '1px solid var(--pc-gold)',
                color: 'var(--pc-gold-bright)',
                fontSize: '0.96rem',
                fontWeight: 900,
              }}
            >
              {pits[13]}
            </span>
          </div>

          {/* Center 2x6 Pits */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, justifyContent: 'center' }}>
            {/* Top Row (Seat 1: 12 -> 7) */}
            <div className="pc-mancala-pits" style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 10 }}>
              {topPits.map((idx) => {
                const count = pits[idx];
                const clickable = !gameOver && turn === 1 && sync.canControlSeat(1, seat1.isAi) && count > 0;
                const isLast = lastPit === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!clickable}
                    onClick={() => handleSow(idx)}
                    aria-label={`Top Pit ${idx} (${count} gems)`}
                    style={{
                      position: 'relative',
                      aspectRatio: '1 / 1',
                      borderRadius: '50%',
                      backgroundColor: '#1f120b',
                      backgroundImage:
                        'radial-gradient(circle at 50% 45%, rgba(52, 28, 16, 0.64) 0%, rgba(16, 8, 5, 0.88) 100%), var(--pc-tex-board-wood)',
                      backgroundSize: 'cover, 200px 200px',
                      border: clickable
                        ? '2px solid rgba(250, 227, 170, 0.85)'
                        : isLast
                          ? '2px solid #38bdf8'
                          : '1.5px solid rgba(226, 194, 125, 0.34)',
                      boxShadow: clickable
                        ? 'inset 0 5px 12px rgba(0,0,0,0.78), 0 0 14px rgba(250, 227, 170, 0.28)'
                        : 'inset 0 5px 12px rgba(0, 0, 0, 0.78)',
                      cursor: clickable ? 'pointer' : 'default',
                      transition: 'transform 120ms ease, box-shadow 120ms ease',
                      padding: 0,
                    }}
                  >
                    <GemCluster count={count} pitSeed={idx} />
                    <span
                      className="pc-tabular"
                      style={{
                        position: 'absolute',
                        top: -8,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        padding: '1px 7px',
                        borderRadius: 999,
                        background: '#120b24',
                        border: '1px solid rgba(226, 194, 125, 0.55)',
                        color: count > 0 ? 'var(--pc-gold-bright)' : 'var(--pc-ivory-dim)',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                      }}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Bottom Row (Seat 0: 0 -> 5) */}
            <div className="pc-mancala-pits" style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 10 }}>
              {bottomPits.map((idx) => {
                const count = pits[idx];
                const clickable = !gameOver && turn === 0 && sync.canControlSeat(0, seat0.isAi) && count > 0;
                const isLast = lastPit === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!clickable}
                    onClick={() => handleSow(idx)}
                    aria-label={`Bottom Pit ${idx} (${count} gems)`}
                    style={{
                      position: 'relative',
                      aspectRatio: '1 / 1',
                      borderRadius: '50%',
                      backgroundColor: '#1f120b',
                      backgroundImage:
                        'radial-gradient(circle at 50% 45%, rgba(52, 28, 16, 0.64) 0%, rgba(16, 8, 5, 0.88) 100%), var(--pc-tex-board-wood)',
                      backgroundSize: 'cover, 200px 200px',
                      border: clickable
                        ? '2px solid rgba(250, 227, 170, 0.85)'
                        : isLast
                          ? '2px solid #38bdf8'
                          : '1.5px solid rgba(226, 194, 125, 0.34)',
                      boxShadow: clickable
                        ? 'inset 0 5px 12px rgba(0,0,0,0.78), 0 0 14px rgba(250, 227, 170, 0.28)'
                        : 'inset 0 5px 12px rgba(0, 0, 0, 0.78)',
                      cursor: clickable ? 'pointer' : 'default',
                      transition: 'transform 120ms ease, box-shadow 120ms ease',
                      padding: 0,
                    }}
                  >
                    <GemCluster count={count} pitSeed={idx} />
                    <span
                      className="pc-tabular"
                      style={{
                        position: 'absolute',
                        bottom: -8,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        padding: '1px 7px',
                        borderRadius: 999,
                        background: '#120b24',
                        border: '1px solid rgba(226, 194, 125, 0.55)',
                        color: count > 0 ? 'var(--pc-gold-bright)' : 'var(--pc-ivory-dim)',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                      }}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Store: Seat 0 (index 6) */}
          <div
            className="pc-mancala-store"
            style={{
              position: 'relative',
              minHeight: 196,
              borderRadius: 34,
              backgroundColor: '#1d100a',
              backgroundImage:
                'radial-gradient(ellipse at 50% 45%, rgba(44, 24, 14, 0.68) 0%, rgba(16, 8, 5, 0.88) 100%), var(--pc-tex-board-wood)',
              backgroundSize: 'cover, 240px 240px',
              border:
                lastPit === 6
                  ? '2px solid var(--pc-gold-bright)'
                  : '1.5px solid rgba(226, 194, 125, 0.45)',
              boxShadow: 'inset 0 6px 16px rgba(0, 0, 0, 0.82)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'flex-end',
              padding: '10px 6px',
            }}
          >
            <GemCluster count={pits[6]} pitSeed={6} isStore />
            <span
              className="pc-tabular"
              style={{
                position: 'relative',
                zIndex: 2,
                padding: '3px 10px',
                borderRadius: 999,
                background: 'rgba(12, 8, 26, 0.86)',
                border: '1px solid var(--pc-gold)',
                color: 'var(--pc-gold-bright)',
                fontSize: '0.96rem',
                fontWeight: 900,
              }}
            >
              {pits[6]}
            </span>
          </div>
        </div>

        {/* Bottom Seat Label */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 10,
            padding: '0 8px',
            fontSize: '0.76rem',
            color: turn === 0 ? 'var(--pc-gold-bright)' : 'var(--pc-ivory-muted)',
            fontWeight: 700,
          }}
        >
          <span>
            {seat0.name} {pick({ 'zh-TW': '下方棋排（→ 逆時針）', en: 'Bottom Row (→ CCW)', ja: '下段（→ 反時計回り）' })}
          </span>
          <span>{seat0.name} {pick({ 'zh-TW': '寶庫', en: 'Store', ja: 'ストア' })} →</span>
        </div>
      </div>
    </div>
  );
};
