import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { PlayingCard, type PlayingCardModel } from '../../components/PlayingCard';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useHostAuthoritativeSync } from '../../systems/multiplayer';
import type { GameComponentProps, LocalizedText, PartySeat } from '../../types/classics';
import { createStandardDeck, presidentRankStrength, shuffleDeck, SUIT_ORDER } from './deckUtils';

interface TablePlay {
  seat: number;
  cards: PlayingCardModel[];
  effectiveRank: number;
  count: number;
}

interface PresidentState {
  hands: PlayingCardModel[][];
  currentSeat: number;
  tablePlay: TablePlay | null;
  passedSeats: number[];
  revolution: boolean;
  revolutionFlash: boolean;
  finishOrder: number[];
  lastAction: LocalizedText;
  finished: boolean;
}

const RANK_TITLES: readonly LocalizedText[] = [
  { 'zh-TW': '大富豪', en: 'Tycoon', ja: '大富豪' },
  { 'zh-TW': '富豪', en: 'Rich', ja: '富豪' },
  { 'zh-TW': '貧民', en: 'Poor', ja: '貧民' },
  { 'zh-TW': '大貧民', en: 'Beggar', ja: '大貧民' },
];

function sortHandForPresident(hand: PlayingCardModel[], revolution: boolean): PlayingCardModel[] {
  return [...hand].sort((a, b) => {
    const diff = presidentRankStrength(a.rank, revolution) - presidentRankStrength(b.rank, revolution);
    if (diff !== 0) return diff;
    return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
  });
}

function getSelectionInfo(
  cards: PlayingCardModel[],
): { valid: boolean; effectiveRank: number; count: number } {
  if (cards.length < 1 || cards.length > 4) {
    return { valid: false, effectiveRank: 0, count: 0 };
  }
  const nonJokers = cards.filter((c) => c.rank !== 14);
  if (nonJokers.length === 0) {
    // Only Joker
    return { valid: cards.length === 1, effectiveRank: 14, count: 1 };
  }
  const baseRank = nonJokers[0].rank;
  const allSame = nonJokers.every((c) => c.rank === baseRank);
  if (!allSame) {
    return { valid: false, effectiveRank: 0, count: 0 };
  }
  return { valid: true, effectiveRank: baseRank, count: cards.length };
}

function canBeatTable(
  cards: PlayingCardModel[],
  tablePlay: TablePlay | null,
  revolution: boolean,
): { ok: boolean; effectiveRank: number; isBomb: boolean } {
  const info = getSelectionInfo(cards);
  if (!info.valid) return { ok: false, effectiveRank: 0, isBomb: false };

  const isBomb = info.count === 4;
  if (!tablePlay) {
    return { ok: true, effectiveRank: info.effectiveRank, isBomb };
  }

  // A 4-of-a-kind bomb can beat any smaller combo (single/pair/trips)
  if (isBomb && tablePlay.count < 4) {
    return { ok: true, effectiveRank: info.effectiveRank, isBomb: true };
  }

  if (info.count !== tablePlay.count) {
    return { ok: false, effectiveRank: 0, isBomb: false };
  }

  const selStr = presidentRankStrength(info.effectiveRank, revolution);
  const tblStr = presidentRankStrength(tablePlay.effectiveRank, revolution);
  return { ok: selStr > tblStr, effectiveRank: info.effectiveRank, isBomb };
}

function findNextActiveSeat(fromSeat: number, hands: PlayingCardModel[][], seatCount: number): number {
  for (let offset = 1; offset <= seatCount; offset++) {
    const idx = (fromSeat + offset) % seatCount;
    if (hands[idx].length > 0) return idx;
  }
  return fromSeat;
}

function buildAiCandidates(
  hand: PlayingCardModel[],
  tablePlay: TablePlay | null,
  revolution: boolean,
): PlayingCardModel[][] {
  const jokers = hand.filter((c) => c.rank === 14);
  const byRank = new Map<number, PlayingCardModel[]>();
  for (const c of hand) {
    if (c.rank === 14) continue;
    const arr = byRank.get(c.rank) ?? [];
    arr.push(c);
    byRank.set(c.rank, arr);
  }

  const candidates: PlayingCardModel[][] = [];

  for (const [, group] of byRank.entries()) {
    for (let k = 1; k <= Math.min(4, group.length); k++) {
      const slice = group.slice(0, k);
      if (canBeatTable(slice, tablePlay, revolution).ok) {
        candidates.push(slice);
      }
    }
    // With 1 Joker wild
    if (jokers.length > 0 && group.length <= 3) {
      for (let k = 1; k <= Math.min(3, group.length); k++) {
        const slice = [...group.slice(0, k), jokers[0]];
        if (canBeatTable(slice, tablePlay, revolution).ok) {
          candidates.push(slice);
        }
      }
    }
  }

  // Solo Joker
  if (jokers.length > 0 && canBeatTable([jokers[0]], tablePlay, revolution).ok) {
    candidates.push([jokers[0]]);
  }

  return candidates;
}

function pickAiPlay(
  hand: PlayingCardModel[],
  tablePlay: TablePlay | null,
  revolution: boolean,
): PlayingCardModel[] | null {
  const candidates = buildAiCandidates(hand, tablePlay, revolution);
  if (candidates.length === 0) return null;

  // Immediate win move if we can empty our hand!
  const winningMove = candidates.find((c) => c.length === hand.length);
  if (winningMove) return winningMove;

  const scoreCandidate = (cards: PlayingCardModel[]): number => {
    const info = getSelectionInfo(cards);
    const str = presidentRankStrength(info.effectiveRank, revolution);
    const usesJoker = cards.some((c) => c.rank === 14);
    if (!tablePlay) {
      // On free lead, favor shedding pairs/trips of weak ranks, avoid burning Joker early
      return str - cards.length * 3.5 + (usesJoker ? 25 : 0);
    }
    // On follow, play weakest winning combo, preserve Joker & high cards if possible
    return str + (usesJoker ? 18 : 0) + (cards.length === 4 && tablePlay.count < 4 ? 12 : 0);
  };

  candidates.sort((a, b) => scoreCandidate(a) - scoreCandidate(b));
  const best = candidates[0];

  // If following with a Joker when hand is still large (>5), 35% chance to pass and save Joker
  if (tablePlay && best.some((c) => c.rank === 14) && hand.length > 5 && Math.random() < 0.35) {
    return null;
  }

  return best;
}

function createInitialState(seatCount: number): PresidentState {
  const deck = shuffleDeck(createStandardDeck(true));
  const hands: PlayingCardModel[][] = Array.from({ length: seatCount }, () => []);
  deck.forEach((card, idx) => {
    hands[idx % seatCount].push(card);
  });

  // Whoever holds 3 of spades starts
  let starter = 0;
  for (let s = 0; s < seatCount; s++) {
    if (hands[s].some((c) => c.suit === 'spades' && c.rank === 3)) {
      starter = s;
      break;
    }
  }

  return {
    hands: hands.map((h) => sortHandForPresident(h, false)),
    currentSeat: starter,
    tablePlay: null,
    passedSeats: [],
    revolution: false,
    revolutionFlash: false,
    finishOrder: [],
    lastAction: {
      'zh-TW': '牌局開始！持有 ♠3 的玩家率先出牌。',
      en: 'Match started! The holder of ♠3 leads first.',
      ja: '対局開始！♠3 を持つプレイヤーから先攻です。',
    },
    finished: false,
  };
}

export const PresidentGame: React.FC<GameComponentProps> = ({
  seats,
  humanCount,
  onComplete,
}) => {
  const { pick } = useI18n();
  const activeSeats: PartySeat[] = useMemo(() => seats.slice(0, 4), [seats]);
  const seatCount = activeSeats.length;

  const [state, setState] = useState<PresidentState>(() => createInitialState(seatCount));
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const completedRef = useRef(false);
  const applyPlayRef = useRef<(seatIdx: number, cards: PlayingCardModel[]) => void>(() => {});
  const applyPassRef = useRef<(seatIdx: number) => void>(() => {});
  const handsRef = useRef(state.hands);
  handsRef.current = state.hands;

  const sync = useHostAuthoritativeSync<PresidentState>({
    gameId: 'president',
    state,
    setState,
    onHostAction: (payload, env) => {
      const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
      if (seatIdx < 0) return;
      if (payload.kind === 'play' && Array.isArray(payload.cardIds)) {
        const idSet = new Set(payload.cardIds as string[]);
        const cards = (handsRef.current[seatIdx] ?? []).filter((c) => idSet.has(c.id));
        if (cards.length > 0) applyPlayRef.current(seatIdx, cards);
      } else if (payload.kind === 'pass') {
        applyPassRef.current(seatIdx);
      }
    },
  });

  // Determine which human hand to show at bottom (private to each online seat)
  const viewingSeat = useMemo(() => {
    if (sync.isOnline) return Math.min(sync.mySeatIndex, activeSeats.length - 1);
    if (!activeSeats[state.currentSeat]?.isAi && state.hands[state.currentSeat]?.length > 0) {
      return state.currentSeat;
    }
    const firstActiveHuman = activeSeats.findIndex((s, idx) => !s.isAi && state.hands[idx]?.length > 0);
    return firstActiveHuman >= 0 ? firstActiveHuman : 0;
  }, [activeSeats, state.currentSeat, state.hands, sync.isOnline, sync.mySeatIndex]);

  const isHumanTurn =
    !state.finished &&
    sync.canControlSeat(state.currentSeat, activeSeats[state.currentSeat]?.isAi ?? true) &&
    state.hands[state.currentSeat]?.length > 0;

  // Report completion once
  useEffect(() => {
    if (!state.finished || completedRef.current) return;
    completedRef.current = true;

    const fullRanking = [...state.finishOrder];
    const remaining = activeSeats
      .map((_, idx) => idx)
      .filter((idx) => !fullRanking.includes(idx))
      .sort((a, b) => state.hands[a].length - state.hands[b].length);
    fullRanking.push(...remaining);

    const winnerIdx = fullRanking[0] ?? 0;
    const winner = activeSeats[winnerIdx];
    const mySeat = sync.isOnline ? sync.mySeatIndex : 0;
    const humanRank = fullRanking.indexOf(mySeat);
    const humanWon = sync.isOnline ? humanRank === 0 : humanCount === 1 ? humanRank === 0 : !winner.isAi;

    if (humanWon) {
      parlorAudio.playWin();
    } else {
      parlorAudio.playLose();
    }

    const medal =
      humanRank === 0 ? 'gold' : humanRank === 1 ? 'silver' : humanRank === 2 ? 'bronze' : 'none';

    const rankText = RANK_TITLES[Math.min(3, Math.max(0, humanRank))];
    onComplete({
      outcome: humanWon ? 'win' : 'loss',
      score: Math.max(0, (4 - humanRank) * 250),
      winnerSeat: winnerIdx,
      winnerName: winner?.name,
      medal: humanCount === 1 ? medal : undefined,
      summary: {
        'zh-TW': `${winner?.name} 奪得「大富豪」！P1 位階：${rankText['zh-TW']}`,
        en: `${winner?.name} claimed Tycoon! P1 Rank: ${rankText.en}`,
        ja: `${winner?.name} が「大富豪」を獲得！P1 階級：${rankText.ja}`,
      },
    });
  }, [state.finished, state.finishOrder, state.hands, activeSeats, humanCount, onComplete]);

  const applyPlay = useCallback(
    (seatIdx: number, cards: PlayingCardModel[]) => {
      setState((prev) => {
        if (prev.finished || prev.currentSeat !== seatIdx) return prev;
        const check = canBeatTable(cards, prev.tablePlay, prev.revolution);
        if (!check.ok) return prev;

        const playedIds = new Set(cards.map((c) => c.id));
        const nextRevolution = check.isBomb ? !prev.revolution : prev.revolution;
        const nextHands = prev.hands.map((hand, idx) => {
          const filtered = idx === seatIdx ? hand.filter((c) => !playedIds.has(c.id)) : hand;
          return check.isBomb ? sortHandForPresident(filtered, nextRevolution) : filtered;
        });

        const nextFinishOrder = [...prev.finishOrder];
        if (nextHands[seatIdx].length === 0 && !nextFinishOrder.includes(seatIdx)) {
          nextFinishOrder.push(seatIdx);
        }

        const seatName = activeSeats[seatIdx]?.name ?? `P${seatIdx + 1}`;
        const allHumansFinished = activeSeats.every(
          (s, idx) => s.isAi || nextHands[idx].length === 0,
        );
        const isFinished =
          nextFinishOrder.length >= seatCount - 1 ||
          (humanCount === 1 && nextHands[0].length === 0) ||
          allHumansFinished;

        const nextSeat = isFinished ? seatIdx : findNextActiveSeat(seatIdx, nextHands, seatCount);

        const actionText: LocalizedText = check.isBomb
          ? {
              'zh-TW': `⚡ ${seatName} 打出四條炸彈！革命發動，牌面強弱反轉！`,
              en: `⚡ ${seatName} dropped a 4-of-a-Kind Bomb! REVOLUTION — rank order inverted!`,
              ja: `⚡ ${seatName} がフォーカード革命を発動！強弱が逆転しました！`,
            }
          : {
              'zh-TW': `${seatName} 出牌 (${cards.length} 張)`,
              en: `${seatName} played ${cards.length} card(s)`,
              ja: `${seatName} が ${cards.length} 枚出しました`,
            };

        return {
          hands: nextHands,
          currentSeat: nextSeat,
          tablePlay: {
            seat: seatIdx,
            cards,
            effectiveRank: check.effectiveRank,
            count: cards.length,
          },
          passedSeats: [],
          revolution: nextRevolution,
          revolutionFlash: check.isBomb,
          finishOrder: nextFinishOrder,
          lastAction: actionText,
          finished: isFinished,
        };
      });

      setSelectedIds([]);
      if (cards.length === 4) {
        parlorAudio.playAlert();
      } else {
        parlorAudio.playCardSlide();
      }
    },
    [activeSeats, humanCount, seatCount],
  );

  const applyPass = useCallback(
    (seatIdx: number) => {
      parlorAudio.playUiClick();
      setState((prev) => {
        if (prev.finished || prev.currentSeat !== seatIdx || !prev.tablePlay) return prev;

        const seatName = activeSeats[seatIdx]?.name ?? `P${seatIdx + 1}`;
        const nextPassed = prev.passedSeats.includes(seatIdx)
          ? prev.passedSeats
          : [...prev.passedSeats, seatIdx];

        const activeIndices = prev.hands
          .map((h, idx) => (h.length > 0 ? idx : -1))
          .filter((idx) => idx >= 0);

        const leaderSeat = prev.tablePlay.seat;
        const leaderStillActive = prev.hands[leaderSeat].length > 0;
        const nextSeatCandidate = findNextActiveSeat(seatIdx, prev.hands, seatCount);

        const everyoneElsePassed = activeIndices.every(
          (idx) => idx === leaderSeat || nextPassed.includes(idx),
        );

        if (everyoneElsePassed || (leaderStillActive && nextSeatCandidate === leaderSeat)) {
          const freeLeader = leaderStillActive
            ? leaderSeat
            : findNextActiveSeat(leaderSeat, prev.hands, seatCount);
          const freeLeaderName = activeSeats[freeLeader]?.name ?? `P${freeLeader + 1}`;
          return {
            ...prev,
            currentSeat: freeLeader,
            tablePlay: null,
            passedSeats: [],
            revolutionFlash: false,
            lastAction: {
              'zh-TW': `${seatName} PASS — 場上清空！輪到 ${freeLeaderName} 自由領出。`,
              en: `${seatName} passed — Table cleared! ${freeLeaderName} leads freely.`,
              ja: `${seatName} がパス — 場が流れました！${freeLeaderName} の親番です。`,
            },
          };
        }

        return {
          ...prev,
          currentSeat: nextSeatCandidate,
          passedSeats: nextPassed,
          revolutionFlash: false,
          lastAction: {
            'zh-TW': `${seatName} 選擇 PASS`,
            en: `${seatName} passed`,
            ja: `${seatName} がパスしました`,
          },
        };
      });
      setSelectedIds([]);
    },
    [activeSeats, seatCount],
  );

  // AI turn automation (Host-only when online)
  useEffect(() => {
    if (state.finished) return;
    const seat = activeSeats[state.currentSeat];
    if (!seat || !sync.shouldRunAi(seat.isAi)) return;

    const timer = window.setTimeout(() => {
      const hand = state.hands[state.currentSeat];
      if (!hand || hand.length === 0) return;
      const move = pickAiPlay(hand, state.tablePlay, state.revolution);
      if (move) {
        applyPlay(state.currentSeat, move);
      } else {
        applyPass(state.currentSeat);
      }
    }, 620);

    return () => window.clearTimeout(timer);
  }, [state.finished, state.currentSeat, state.hands, state.tablePlay, state.revolution, activeSeats, applyPlay, applyPass, sync]);
  applyPlayRef.current = applyPlay;
  applyPassRef.current = applyPass;

  const currentHand = state.hands[viewingSeat] ?? [];
  const selectedCards = useMemo(
    () => currentHand.filter((c) => selectedIds.includes(c.id)),
    [currentHand, selectedIds],
  );
  const selectionCheck = useMemo(
    () => canBeatTable(selectedCards, state.tablePlay, state.revolution),
    [selectedCards, state.tablePlay, state.revolution],
  );

  const toggleCard = (cardId: string) => {
    if (!isHumanTurn || viewingSeat !== state.currentSeat) return;
    parlorAudio.playUiClick();
    setSelectedIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId],
    );
  };

  const handlePlaySelected = () => {
    if (!isHumanTurn || !selectionCheck.ok) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playCardSlide();
      sync.sendGameAction({
        kind: 'play',
        cardIds: selectedCards.map((c) => c.id),
        seatIndex: sync.mySeatIndex,
      });
      setSelectedIds([]);
      return;
    }
    applyPlay(state.currentSeat, selectedCards);
  };

  const handlePass = () => {
    if (!isHumanTurn || !state.tablePlay) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'pass', seatIndex: sync.mySeatIndex });
      setSelectedIds([]);
      return;
    }
    applyPass(state.currentSeat);
  };

  const otherSeats = activeSeats.filter((_, idx) => idx !== viewingSeat);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Status Bar */}
      <div className="pc-status-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span>{pick(state.lastAction)}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              padding: '3px 10px',
              borderRadius: 999,
              fontSize: '0.76rem',
              fontWeight: 800,
              background: state.revolution ? 'rgba(244, 63, 94, 0.25)' : 'rgba(226, 194, 125, 0.16)',
              border: `1px solid ${state.revolution ? '#fb7185' : 'rgba(226, 194, 125, 0.4)'}`,
              color: state.revolution ? '#fda4af' : '#fae3aa',
            }}
          >
            {state.revolution
              ? pick({ 'zh-TW': '⚡ 革命中 (3最大 → 2最小)', en: '⚡ REVOLUTION (3 High → 2 Low)', ja: '⚡ 革命中 (3最強 → 2最弱)' })
              : pick({ 'zh-TW': '順行 (3最小 → 2最大)', en: 'Normal (3 Low → 2 High)', ja: '通常 (3最弱 → 2最強)' })}
          </span>
        </div>
      </div>

      {/* Revolution Flash Banner */}
      {state.revolutionFlash && (
        <div
          className="pc-panel"
          style={{
            width: '100%',
            maxWidth: 720,
            textAlign: 'center',
            borderColor: '#fb7185',
            background: 'linear-gradient(135deg, rgba(159, 18, 57, 0.85), rgba(49, 16, 66, 0.92))',
            color: '#ffe4e6',
            fontWeight: 900,
            fontSize: '1.05rem',
            letterSpacing: '0.08em',
          }}
        >
          {pick({
            'zh-TW': '🔥 革命！強弱反轉！ (Joker 依舊最強) 🔥',
            en: '🔥 REVOLUTION! RANK HIERARCHY INVERTED! (Joker stays top) 🔥',
            ja: '🔥 革命発動！強弱逆転！(ジョーカーは最強) 🔥',
          })}
        </div>
      )}

      {/* Opponent Seats */}
      <div
        className="pc-seats-grid-3"
        style={{
          width: '100%',
          maxWidth: 880,
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 10,
        }}
      >
        {otherSeats.map((seat) => {
          const idx = seat.seatIndex;
          const handLen = state.hands[idx]?.length ?? 0;
          const finishPos = state.finishOrder.indexOf(idx);
          const isTurn = !state.finished && state.currentSeat === idx;
          const hasPassed = state.passedSeats.includes(idx);

          return (
            <div
              key={idx}
              className="pc-panel"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
                padding: '10px 12px',
                borderColor: isTurn ? '#fae3aa' : undefined,
              }}
            >
              <AvatarBadge
                avatarId={seat.avatarId}
                size="sm"
                active={isTurn}
                isAi={seat.isAi}
                mood={finishPos === 0 ? 'happy' : hasPassed ? 'sweat' : 'neutral'}
                label={seat.name}
                sublabel={
                  finishPos >= 0
                    ? `🏆 ${pick(RANK_TITLES[finishPos])}`
                    : `${handLen} ${pick({ 'zh-TW': '張', en: 'cards', ja: '枚' })}${hasPassed ? ' · PASS' : ''}`
                }
              />
              <div style={{ display: 'flex', justifyContent: 'center', minHeight: 42, maxWidth: '100%', overflow: 'hidden' }}>
                {handLen > 0 ? (
                  Array.from({ length: Math.min(handLen, 7) }).map((_, ci) => (
                    <div key={ci} style={{ marginLeft: ci === 0 ? 0 : -24 }}>
                      <PlayingCard faceDown size="xs" />
                    </div>
                  ))
                ) : (
                  <span style={{ fontSize: '0.78rem', color: '#fae3aa', fontWeight: 800 }}>
                    {pick({ 'zh-TW': '已完牌！', en: 'Finished!', ja: '上がり！' })}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Center Felt Play Pile */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 620,
          minHeight: 152,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          backgroundColor: '#0b4638',
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, rgba(18, 92, 74, 0.34) 0%, rgba(6, 26, 22, 0.66) 100%), var(--pc-tex-billiards-felt)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.38)',
          boxShadow:
            '0 14px 34px rgba(0, 0, 0, 0.62), 0 0 20px rgba(0, 245, 255, 0.14), inset 0 0 24px rgba(0, 0, 0, 0.45)',
        }}
      >
        {state.tablePlay ? (
          <>
            <div style={{ fontSize: '0.76rem', color: '#fae3aa', fontWeight: 700 }}>
              {pick({ 'zh-TW': '目前檯面 · 出牌者：', en: 'Current Table · Led by ', ja: '現在の場 · ' })}
              {activeSeats[state.tablePlay.seat]?.name}
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              {state.tablePlay.cards.map((card) => (
                <PlayingCard key={card.id} card={card} size="md" />
              ))}
            </div>
          </>
        ) : (
          <div style={{ color: 'rgba(248, 242, 230, 0.65)', fontSize: '0.9rem', fontWeight: 700 }}>
            {pick({
              'zh-TW': '✦ 檯面清空 — 可自由出單張、對子、三條或四條革命炸彈 ✦',
              en: '✦ Clear Table — Lead freely with Single, Pair, Trips, or 4-of-a-Kind Bomb ✦',
              ja: '✦ 場がクリア — 単騎・ペア・3枚・4枚革命を自由に出せます ✦',
            })}
          </div>
        )}
      </div>

      {/* Bottom Human Player Zone */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 920,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          borderColor: isHumanTurn ? '#fae3aa' : undefined,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <AvatarBadge
            avatarId={activeSeats[viewingSeat]?.avatarId ?? 'gemini'}
            size="sm"
            active={isHumanTurn}
            isAi={activeSeats[viewingSeat]?.isAi}
            label={activeSeats[viewingSeat]?.name}
            sublabel={`${currentHand.length} ${pick({ 'zh-TW': '張手牌', en: 'cards in hand', ja: '枚の手札' })}`}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="pc-btn pc-btn--gold"
              disabled={!isHumanTurn || !selectionCheck.ok}
              onClick={handlePlaySelected}
            >
              {selectionCheck.isBomb && selectionCheck.ok
                ? pick({ 'zh-TW': '⚡ 革命炸彈出牌！', en: '⚡ Drop Revolution Bomb!', ja: '⚡ 革命ボムを出す！' })
                : pick({ 'zh-TW': '出牌', en: 'Play Selected', ja: 'カードを出す' })}
              {selectedCards.length > 0 ? ` (${selectedCards.length})` : ''}
            </button>
            <button
              type="button"
              className="pc-btn"
              disabled={!isHumanTurn || !state.tablePlay}
              onClick={handlePass}
            >
              {pick({ 'zh-TW': '過牌 PASS', en: 'Pass', ja: 'パス' })}
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                className="pc-btn pc-btn--sm"
                onClick={() => setSelectedIds([])}
              >
                {pick({ 'zh-TW': '清除選擇', en: 'Clear', ja: '解除' })}
              </button>
            )}
          </div>
        </div>

        {/* Hand Fan */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 6,
            paddingTop: 10,
            paddingBottom: 4,
            minHeight: 110,
          }}
        >
          {currentHand.map((card) => {
            const isSel = selectedIds.includes(card.id);
            const singlePlayable =
              isHumanTurn &&
              selectedIds.length === 0 &&
              canBeatTable([card], state.tablePlay, state.revolution).ok;
            return (
              <PlayingCard
                key={card.id}
                card={card}
                size="md"
                selected={isSel}
                playable={singlePlayable}
                disabled={!isHumanTurn}
                onClick={() => toggleCard(card.id)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
