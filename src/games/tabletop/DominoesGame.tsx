import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useOnlineGameSync } from '../../systems/multiplayer';
import type { GameComponentProps, LocalizedText } from '../../types/classics';

interface DominoTile {
  id: string;
  a: number;
  b: number;
}

interface PlacedDomino {
  id: string;
  leftVal: number;
  rightVal: number;
  isDouble: boolean;
}

const PIP_POS: Record<number, [number, number][]> = {
  0: [],
  1: [[50, 50]],
  2: [[26, 26], [74, 74]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[26, 26], [74, 26], [26, 74], [74, 74]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[25, 22], [75, 22], [25, 50], [75, 50], [25, 78], [75, 78]],
};

function createDoubleSixDeck(): DominoTile[] {
  const deck: DominoTile[] = [];
  for (let a = 0; a <= 6; a++) {
    for (let b = a; b <= 6; b++) {
      deck.push({ id: `${a}-${b}`, a, b });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function pipSum(hand: DominoTile[]): number {
  return hand.reduce((acc, t) => acc + t.a + t.b, 0);
}

function canPlayOn(tile: DominoTile, leftEnd: number | null, rightEnd: number | null): { left: boolean; right: boolean } {
  if (leftEnd === null || rightEnd === null) return { left: true, right: true };
  return {
    left: tile.a === leftEnd || tile.b === leftEnd,
    right: tile.a === rightEnd || tile.b === rightEnd,
  };
}

const DominoHalfSvg: React.FC<{ value: number; size: number }> = ({ value, size }) => {
  const pips = PIP_POS[value] ?? [];
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} style={{ display: 'block', flexShrink: 0 }}>
      {pips.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r={10.5}
          fill={value === 6 ? '#991b1b' : value === 5 ? '#1d4ed8' : '#181424'}
        />
      ))}
    </svg>
  );
};

const DominoTileView: React.FC<{
  a: number;
  b: number;
  orientation: 'horizontal' | 'vertical';
  size?: 'sm' | 'md';
  playable?: boolean;
  selected?: boolean;
  onClick?: () => void;
}> = ({ a, b, orientation, size = 'md', playable = false, selected = false, onClick }) => {
  const half = size === 'sm' ? 28 : 38;
  const isHoriz = orientation === 'horizontal';
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      style={{
        display: 'inline-flex',
        flexDirection: isHoriz ? 'row' : 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: size === 'sm' ? 3 : 4,
        borderRadius: 9,
        background: 'linear-gradient(155deg, #fffdf8 0%, #ede3cf 100%)',
        border: selected
          ? '2.5px solid #38bdf8'
          : playable
            ? '2px solid #fae3aa'
            : '1.5px solid #bda87f',
        boxShadow: selected
          ? '0 0 16px rgba(56, 189, 248, 0.55), 0 6px 14px rgba(0,0,0,0.55)'
          : playable
            ? '0 0 14px rgba(250, 227, 170, 0.42), 0 6px 12px rgba(0,0,0,0.45)'
            : '0 4px 10px rgba(0,0,0,0.42)',
        transform: selected ? 'translateY(-8px)' : 'none',
        transition: 'transform 130ms ease, box-shadow 130ms ease',
        cursor: onClick ? 'pointer' : 'default',
        flexShrink: 0,
      }}
      aria-label={`Domino ${a}-${b}`}
    >
      <DominoHalfSvg value={a} size={half} />
      <div
        style={{
          width: isHoriz ? 2 : '82%',
          height: isHoriz ? '82%' : 2,
          minHeight: isHoriz ? half - 6 : 2,
          minWidth: isHoriz ? 2 : half - 6,
          background: 'linear-gradient(90deg, #a68b55, #d6b676, #a68b55)',
          borderRadius: 2,
          margin: isHoriz ? '0 2px' : '2px 0',
        }}
      />
      <DominoHalfSvg value={b} size={half} />
    </button>
  );
};

export const DominoesGame: React.FC<GameComponentProps> = ({ seats, onComplete }) => {
  const { pick } = useI18n();
  const activeSeats = useMemo(() => seats.slice(0, Math.max(2, Math.min(4, seats.length))), [seats]);

  const initialDeal = useMemo(() => {
    const deck = createDoubleSixDeck();
    const perHand = activeSeats.length === 4 ? 6 : 7;
    const hands: DominoTile[][] = activeSeats.map((_, i) =>
      deck.slice(i * perHand, (i + 1) * perHand),
    );
    const boneyard = deck.slice(activeSeats.length * perHand);

    // Find highest double holder to start
    let starter = 0;
    let bestDouble = -1;
    hands.forEach((hand, pIdx) => {
      for (const t of hand) {
        if (t.a === t.b && t.a > bestDouble) {
          bestDouble = t.a;
          starter = pIdx;
        }
      }
    });
    return { hands, boneyard, starter };
  }, [activeSeats]);

  const [hands, setHands] = useState<DominoTile[][]>(initialDeal.hands);
  const [boneyard, setBoneyard] = useState<DominoTile[]>(initialDeal.boneyard);
  const [chain, setChain] = useState<PlacedDomino[]>([]);
  const [turnIdx, setTurnIdx] = useState<number>(initialDeal.starter);
  const [consecutivePasses, setConsecutivePasses] = useState(0);
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string>('');
  const [finished, setFinished] = useState(false);

  const completedRef = useRef(false);
  const chainScrollRef = useRef<HTMLDivElement | null>(null);
  const placeTileRef = useRef<(tile: DominoTile, side: 'left' | 'right') => void>(() => {});
  const drawRef = useRef<() => void>(() => {});
  const passRef = useRef<() => void>(() => {});
  const finishRef = useRef<(finalHands: DominoTile[][], reason: 'empty' | 'blocked', emptyWinnerIdx?: number) => void>(() => {});
  const snapRef = useRef({ hands, boneyard, chain, turnIdx, consecutivePasses, statusNote, finished });
  snapRef.current = { hands, boneyard, chain, turnIdx, consecutivePasses, statusNote, finished };

  const sync = useOnlineGameSync({
    gameId: 'dominoes',
    onRemoteAction: (payload, env) => {
      if (!sync.isHost) return;
      if (payload.kind === 'request_sync') {
        sync.sendGameBoardSync({ snap: snapRef.current });
        return;
      }
      const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
      if (seatIdx !== snapRef.current.turnIdx) return;
      if (payload.kind === 'place' && typeof payload.tileId === 'string' && (payload.side === 'left' || payload.side === 'right')) {
        const tile = (snapRef.current.hands[seatIdx] ?? []).find((t) => t.id === payload.tileId);
        if (tile) placeTileRef.current(tile, payload.side);
      } else if (payload.kind === 'draw') {
        drawRef.current();
      } else if (payload.kind === 'pass') {
        passRef.current();
      }
    },
    onRemoteBoardSync: (payload) => {
      if (sync.isHost) return;
      const snap = payload.snap as (typeof snapRef.current & { endReason?: 'empty' | 'blocked'; emptyWinnerIdx?: number }) | undefined;
      if (!snap) return;
      setHands(snap.hands);
      setBoneyard(snap.boneyard);
      setChain(snap.chain);
      setTurnIdx(snap.turnIdx);
      setConsecutivePasses(snap.consecutivePasses);
      setStatusNote(snap.statusNote);
      if (snap.finished && !completedRef.current) {
        const emptyIdx = snap.hands.findIndex((h) => h.length === 0);
        finishRef.current(snap.hands, emptyIdx >= 0 ? 'empty' : 'blocked', emptyIdx >= 0 ? emptyIdx : undefined);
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
      snap: { hands, boneyard, chain, turnIdx, consecutivePasses, statusNote, finished },
    });
  }, [boneyard, chain, consecutivePasses, finished, hands, statusNote, sync, turnIdx]);

  const leftEnd = chain.length > 0 ? chain[0].leftVal : null;
  const rightEnd = chain.length > 0 ? chain[chain.length - 1].rightVal : null;
  const currentSeat = activeSeats[turnIdx] ?? activeSeats[0];
  const canActNow = !finished && sync.canControlSeat(turnIdx, currentSeat.isAi);
  const viewingSeat = sync.isOnline
    ? Math.min(sync.mySeatIndex, activeSeats.length - 1)
    : currentSeat.isAi
      ? 0
      : turnIdx;
  const currentHand = hands[turnIdx] ?? [];
  const viewingHand = hands[viewingSeat] ?? [];

  const finishMatch = useCallback(
    (finalHands: DominoTile[][], reason: 'empty' | 'blocked', emptyWinnerIdx?: number) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setFinished(true);

      const sums = finalHands.map((h) => pipSum(h));
      let winnerIdx = emptyWinnerIdx ?? 0;
      if (reason === 'blocked') {
        for (let i = 1; i < sums.length; i++) {
          if (sums[i] < sums[winnerIdx]) winnerIdx = i;
        }
      }
      const tied = reason === 'blocked' && sums.filter((s) => s === sums[winnerIdx]).length > 1;
      const winner = activeSeats[winnerIdx];
      const totalOpponentPips = sums.reduce((acc, v, i) => (i === winnerIdx ? acc : acc + v), 0);
      const didWin = sync.isOnline ? winnerIdx === sync.mySeatIndex : !winner.isAi;

      if (tied || didWin) {
        parlorAudio.playWin();
      } else {
        parlorAudio.playLose();
      }

      const summary: LocalizedText = tied
        ? {
            'zh-TW': `封局平手！最低剩餘點數為 ${sums[winnerIdx]} 點！`,
            en: `Blocked draw! Lowest pip count: ${sums[winnerIdx]} pts!`,
            ja: `引き分け！最少残りピップは ${sums[winnerIdx]} 点！`,
          }
        : reason === 'empty'
          ? {
              'zh-TW': `${winner.name} 率先出完所有骨牌獲勝！（獲得 ${totalOpponentPips} 分）`,
              en: `${winner.name} cleared their hand and wins (+${totalOpponentPips} pts)!`,
              ja: `${winner.name} が手牌を出し切って勝利！（+${totalOpponentPips} 点）`,
            }
          : {
              'zh-TW': `全員無法出牌封局！${winner.name} 以最少剩餘 ${sums[winnerIdx]} 點勝出！`,
              en: `Board blocked! ${winner.name} wins with lowest ${sums[winnerIdx]} pips!`,
              ja: `全員パスで閉局！${winner.name} が最少 ${sums[winnerIdx]} 点で勝利！`,
            };

      onComplete({
        outcome: tied ? 'draw' : didWin ? 'win' : 'loss',
        score: totalOpponentPips,
        winnerSeat: tied ? undefined : winner.seatIndex,
        winnerName: tied ? undefined : winner.name,
        summary,
      });
    },
    [activeSeats, onComplete, sync.isOnline, sync.mySeatIndex],
  );
  finishRef.current = finishMatch;

  const placeTile = useCallback(
    (tile: DominoTile, side: 'left' | 'right') => {
      if (finished) return;
      parlorAudio.playWoodPiece();

      let nextChain: PlacedDomino[];
      if (chain.length === 0) {
        nextChain = [{ id: tile.id, leftVal: tile.a, rightVal: tile.b, isDouble: tile.a === tile.b }];
      } else if (side === 'left') {
        const target = chain[0].leftVal;
        const placed: PlacedDomino =
          tile.b === target
            ? { id: tile.id, leftVal: tile.a, rightVal: tile.b, isDouble: tile.a === tile.b }
            : { id: tile.id, leftVal: tile.b, rightVal: tile.a, isDouble: tile.a === tile.b };
        nextChain = [placed, ...chain];
      } else {
        const target = chain[chain.length - 1].rightVal;
        const placed: PlacedDomino =
          tile.a === target
            ? { id: tile.id, leftVal: tile.a, rightVal: tile.b, isDouble: tile.a === tile.b }
            : { id: tile.id, leftVal: tile.b, rightVal: tile.a, isDouble: tile.a === tile.b };
        nextChain = [...chain, placed];
      }

      const nextHands = hands.map((h, i) => (i === turnIdx ? h.filter((t) => t.id !== tile.id) : h));
      setChain(nextChain);
      setHands(nextHands);
      setSelectedTileId(null);
      setConsecutivePasses(0);
      setStatusNote(
        `${currentSeat.name} → [${tile.a} | ${tile.b}]`,
      );

      if (nextHands[turnIdx].length === 0) {
        finishMatch(nextHands, 'empty', turnIdx);
        return;
      }

      setTurnIdx((turnIdx + 1) % activeSeats.length);
    },
    [activeSeats.length, chain, currentSeat.name, finishMatch, finished, hands, turnIdx],
  );
  placeTileRef.current = placeTile;

  const drawFromBoneyard = useCallback(() => {
    if (finished || boneyard.length === 0) return;
    parlorAudio.playCardFlip();
    const [drawn, ...rest] = boneyard;
    const nextHands = hands.map((h, i) => (i === turnIdx ? [...h, drawn] : h));
    setBoneyard(rest);
    setHands(nextHands);
    setStatusNote(
      pick({
        'zh-TW': `${currentSeat.name} 從牌堆摸了一張骨牌`,
        en: `${currentSeat.name} drew from the boneyard`,
        ja: `${currentSeat.name} が山から1枚引きました`,
      }),
    );
  }, [boneyard, currentSeat.name, finished, hands, pick, turnIdx]);
  drawRef.current = drawFromBoneyard;

  const passTurn = useCallback(() => {
    if (finished) return;
    parlorAudio.playUiClick();
    const nextPasses = consecutivePasses + 1;
    setConsecutivePasses(nextPasses);
    setSelectedTileId(null);
    setStatusNote(
      pick({
        'zh-TW': `${currentSeat.name} 無法出牌，選擇過牌`,
        en: `${currentSeat.name} passed`,
        ja: `${currentSeat.name} がパスしました`,
      }),
    );
    if (nextPasses >= activeSeats.length) {
      finishMatch(hands, 'blocked');
      return;
    }
    setTurnIdx((turnIdx + 1) % activeSeats.length);
  }, [activeSeats.length, consecutivePasses, currentSeat.name, finishMatch, finished, hands, pick, turnIdx]);
  passRef.current = passTurn;

  // AI turn automation (Host-only when online)
  useEffect(() => {
    if (finished || !sync.shouldRunAi(currentSeat.isAi)) return;

    const timer = window.setTimeout(() => {
      const options: { tile: DominoTile; side: 'left' | 'right'; weight: number }[] = [];
      for (const t of currentHand) {
        const fit = canPlayOn(t, leftEnd, rightEnd);
        const baseWeight = t.a + t.b + (t.a === t.b ? 6 : 0);
        if (fit.left) options.push({ tile: t, side: 'left', weight: baseWeight });
        if (fit.right && chain.length > 0 && leftEnd !== rightEnd) {
          options.push({ tile: t, side: 'right', weight: baseWeight + 0.5 });
        }
      }

      if (options.length > 0) {
        options.sort((x, y) => y.weight - x.weight);
        placeTile(options[0].tile, options[0].side);
      } else if (boneyard.length > 0) {
        drawFromBoneyard();
      } else {
        passTurn();
      }
    }, 620);

    return () => window.clearTimeout(timer);
  }, [boneyard.length, chain.length, currentHand, currentSeat.isAi, drawFromBoneyard, finished, leftEnd, passTurn, placeTile, rightEnd]);

  const playableIds = useMemo(() => {
    const set = new Set<string>();
    for (const t of currentHand) {
      const fit = canPlayOn(t, leftEnd, rightEnd);
      if (fit.left || fit.right) set.add(t.id);
    }
    return set;
  }, [currentHand, leftEnd, rightEnd]);

  const selectedTile = currentHand.find((t) => t.id === selectedTileId) ?? null;
  const selectedFit = selectedTile ? canPlayOn(selectedTile, leftEnd, rightEnd) : { left: false, right: false };

  const dispatchPlace = (tile: DominoTile, side: 'left' | 'right') => {
    if (!canActNow) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playWoodPiece();
      setSelectedTileId(null);
      sync.sendGameAction({ kind: 'place', tileId: tile.id, side, seatIndex: sync.mySeatIndex });
      return;
    }
    placeTile(tile, side);
  };

  const dispatchDraw = () => {
    if (!canActNow) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playCardFlip();
      sync.sendGameAction({ kind: 'draw', seatIndex: sync.mySeatIndex });
      return;
    }
    drawFromBoneyard();
  };

  const dispatchPass = () => {
    if (!canActNow) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'pass', seatIndex: sync.mySeatIndex });
      return;
    }
    passTurn();
  };

  const handleTileClick = (tile: DominoTile) => {
    if (!canActNow) return;
    const fit = canPlayOn(tile, leftEnd, rightEnd);
    if (!fit.left && !fit.right) return;
    if (chain.length === 0) {
      dispatchPlace(tile, 'left');
      return;
    }
    if (fit.left && fit.right && leftEnd !== rightEnd) {
      parlorAudio.playUiClick();
      setSelectedTileId((prev) => (prev === tile.id ? null : tile.id));
      return;
    }
    dispatchPlace(tile, fit.left ? 'left' : 'right');
  };

  return (
    <div style={{ width: '100%', maxWidth: 960, display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Status Bar */}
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
            {currentSeat.isAi
              ? pick({ 'zh-TW': '思考中…', en: 'Thinking...', ja: '思考中…' })
              : pick({ 'zh-TW': '輪到你出牌', en: 'Your Turn', ja: 'あなたの番' })}
          </span>
        </div>
        <span style={{ fontSize: '0.82rem', color: 'var(--pc-ivory-muted)' }}>{statusNote}</span>
        <span className="pc-tabular" style={{ color: '#fde68a' }}>
          {pick({
            'zh-TW': `牌堆剩餘：${boneyard.length}`,
            en: `Boneyard: ${boneyard.length}`,
            ja: `山牌：${boneyard.length}`,
          })}
        </span>
      </div>

      {/* All Seats Strip */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
        {activeSeats.map((s, idx) => (
          <div
            key={s.seatIndex}
            className="pc-panel"
            style={{
              padding: '8px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              borderColor: idx === turnIdx ? 'var(--pc-gold-bright)' : 'var(--pc-gold-border)',
              background: idx === turnIdx ? 'rgba(226,194,125,0.16)' : 'rgba(15,11,30,0.8)',
            }}
          >
            <AvatarBadge avatarId={s.avatarId} size="sm" active={idx === turnIdx} isAi={s.isAi} />
            <div>
              <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>{s.name}</div>
              <div className="pc-tabular" style={{ fontSize: '0.74rem', color: 'var(--pc-gold)' }}>
                {pick({
                  'zh-TW': `${hands[idx].length} 張`,
                  en: `${hands[idx].length} tiles`,
                  ja: `残り ${hands[idx].length} 枚`,
                })}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Open Ends & Chain Table */}
      <div
        className="pc-panel"
        style={{
          padding: '16px 18px',
          backgroundColor: '#4c2c1a',
          backgroundImage:
            'linear-gradient(155deg, rgba(84, 48, 24, 0.64) 0%, rgba(44, 24, 14, 0.78) 100%), var(--pc-tex-board-wood)',
          backgroundSize: 'cover, 320px 320px',
          border: '2px solid var(--pc-gold-border-strong)',
          boxShadow:
            '0 18px 42px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(250, 227, 170, 0.32)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div
            style={{
              padding: '5px 12px',
              borderRadius: 999,
              border: '1px solid var(--pc-gold-border-strong)',
              background: 'rgba(16, 12, 32, 0.85)',
              fontSize: '0.82rem',
              fontWeight: 800,
              color: '#fde68a',
            }}
          >
            ◀ {pick({ 'zh-TW': '左端開放點數', en: 'Left End', ja: '左端' })}:{' '}
            <span className="pc-tabular">{leftEnd ?? '—'}</span>
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--pc-ivory-muted)' }}>
            {pick({
              'zh-TW': `已接骨牌：${chain.length} 張`,
              en: `Chain length: ${chain.length}`,
              ja: `配置済み：${chain.length} 枚`,
            })}
          </div>
          <div
            style={{
              padding: '5px 12px',
              borderRadius: 999,
              border: '1px solid var(--pc-gold-border-strong)',
              background: 'rgba(16, 12, 32, 0.85)',
              fontSize: '0.82rem',
              fontWeight: 800,
              color: '#fde68a',
            }}
          >
            {pick({ 'zh-TW': '右端開放點數', en: 'Right End', ja: '右端' })}:{' '}
            <span className="pc-tabular">{rightEnd ?? '—'}</span> ▶
          </div>
        </div>

        {/* Scrollable Horizontal Chain */}
        <div
          ref={chainScrollRef}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            overflowX: 'auto',
            padding: '18px 12px',
            minHeight: 112,
            borderRadius: 12,
            border: '1px solid rgba(250, 227, 170, 0.3)',
            backgroundColor: '#351f12',
            backgroundImage:
              'radial-gradient(ellipse at 50% 45%, rgba(92, 56, 30, 0.42) 0%, rgba(28, 15, 9, 0.78) 100%), var(--pc-tex-board-wood)',
            backgroundSize: 'cover, 280px 280px',
            boxShadow: 'inset 0 4px 16px rgba(0, 0, 0, 0.65)',
            justifyContent: chain.length <= 7 ? 'center' : 'flex-start',
          }}
        >
          {chain.length === 0 ? (
            <div style={{ color: 'var(--pc-ivory-muted)', fontSize: '0.88rem' }}>
              {pick({
                'zh-TW': '點擊手牌打出第一張骨牌開始接龍！',
                en: 'Click a domino from your hand to start the chain!',
                ja: '手牌をクリックして最初のドミノを配置しましょう！',
              })}
            </div>
          ) : (
            chain.map((placed) => (
              <DominoTileView
                key={placed.id}
                a={placed.leftVal}
                b={placed.rightVal}
                orientation={placed.isDouble ? 'vertical' : 'horizontal'}
                size="sm"
              />
            ))
          )}
        </div>
      </div>

      {/* Active Human Player Hand & Controls */}
      <div className="pc-panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontWeight: 800, color: 'var(--pc-gold-bright)', fontSize: '0.88rem' }}>
            {currentSeat.isAi
              ? pick({
                  'zh-TW': `${activeSeats[0].name} 的手牌（待機中）`,
                  en: `${activeSeats[0].name}'s Hand (Waiting)`,
                  ja: `${activeSeats[0].name} の手牌（待機中）`,
                })
              : pick({
                  'zh-TW': `${currentSeat.name} 的手牌（金框為可出骨牌）`,
                  en: `${currentSeat.name}'s Hand (Gold border = playable)`,
                  ja: `${currentSeat.name} の手牌（金枠＝出せる牌）`,
                })}
          </div>

          {canActNow && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {selectedTile && selectedFit.left && selectedFit.right && (
                <>
                  <button
                    type="button"
                    className="pc-btn pc-btn--gold pc-btn--sm"
                    onClick={() => dispatchPlace(selectedTile, 'left')}
                  >
                    ◀ {pick({ 'zh-TW': `接左端 (${leftEnd})`, en: `Place Left (${leftEnd})`, ja: `左端へ (${leftEnd})` })}
                  </button>
                  <button
                    type="button"
                    className="pc-btn pc-btn--gold pc-btn--sm"
                    onClick={() => dispatchPlace(selectedTile, 'right')}
                  >
                    {pick({ 'zh-TW': `接右端 (${rightEnd})`, en: `Place Right (${rightEnd})`, ja: `右端へ (${rightEnd})` })} ▶
                  </button>
                </>
              )}
              {playableIds.size === 0 && boneyard.length > 0 && (
                <button type="button" className="pc-btn pc-btn--gold pc-btn--sm" onClick={dispatchDraw}>
                  🎴 {pick({ 'zh-TW': `摸牌 (${boneyard.length})`, en: `Draw (${boneyard.length})`, ja: `山から引く (${boneyard.length})` })}
                </button>
              )}
              {playableIds.size === 0 && boneyard.length === 0 && (
                <button type="button" className="pc-btn pc-btn--danger pc-btn--sm" onClick={dispatchPass}>
                  ⏭ {pick({ 'zh-TW': '無牌可出・過牌', en: 'Pass Turn', ja: 'パスする' })}
                </button>
              )}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', padding: '6px 0' }}>
          {viewingHand.map((tile) => {
            const isPlayable = canActNow && playableIds.has(tile.id);
            return (
              <DominoTileView
                key={tile.id}
                a={tile.a}
                b={tile.b}
                orientation="vertical"
                size="md"
                playable={isPlayable}
                selected={canActNow && selectedTileId === tile.id}
                onClick={isPlayable ? () => handleTileClick(tile) : undefined}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
