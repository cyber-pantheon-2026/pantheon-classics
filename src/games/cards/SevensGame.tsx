import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import {
  PlayingCard,
  rankLabel,
  SUIT_SYMBOL,
  type PlayingCardModel,
} from '../../components/PlayingCard';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useHostAuthoritativeSync } from '../../systems/multiplayer';
import type { GameComponentProps, LocalizedText, PartySeat } from '../../types/classics';
import { createStandardDeck, shuffleDeck, STANDARD_SUITS, SUIT_ORDER } from './deckUtils';

type StdSuit = (typeof STANDARD_SUITS)[number];

interface SuitRange {
  low: number;
  high: number;
}

type BoardState = Record<StdSuit, SuitRange | null>;

interface SevensState {
  hands: PlayingCardModel[][];
  covered: PlayingCardModel[][];
  penalties: number[];
  board: BoardState;
  currentSeat: number;
  spadeSevenPlayed: boolean;
  lastAction: LocalizedText;
  finished: boolean;
}

function sortSevensHand(hand: PlayingCardModel[]): PlayingCardModel[] {
  return [...hand].sort((a, b) => {
    const sd = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    if (sd !== 0) return sd;
    return a.rank - b.rank;
  });
}

function isCardPlayable(
  card: PlayingCardModel,
  board: BoardState,
  spadeSevenPlayed: boolean,
): boolean {
  if (card.suit === 'joker') return false;
  if (!spadeSevenPlayed) {
    return card.suit === 'spades' && card.rank === 7;
  }
  const range = board[card.suit];
  if (!range) {
    return card.rank === 7;
  }
  return card.rank === range.low - 1 || card.rank === range.high + 1;
}

function pickAiSevensMove(
  hand: PlayingCardModel[],
  board: BoardState,
  spadeSevenPlayed: boolean,
): { mode: 'play' | 'cover'; card: PlayingCardModel } {
  const playable = hand.filter((c) => isCardPlayable(c, board, spadeSevenPlayed));
  if (playable.length > 0) {
    // Score each playable card: prefer playing cards that unlock high-rank cards in our own hand
    const scored = playable.map((card) => {
      let score = 0;
      // High penalty risk cards (near K or A) are great to shed once unlocked
      if (card.rank > 7) score += card.rank * 1.4;
      if (card.rank < 7) score += (8 - card.rank) * 0.8;
      // Check how many cards we hold further down this branch
      const sameSuit = hand.filter((c) => c.suit === card.suit && c.id !== card.id);
      if (card.rank === 7) {
        score += sameSuit.length * 4;
      } else if (card.rank > 7) {
        const beyond = sameSuit.filter((c) => c.rank > card.rank);
        score += beyond.reduce((acc, c) => acc + c.rank * 0.9, 0);
      } else {
        const beyond = sameSuit.filter((c) => c.rank < card.rank);
        score += beyond.reduce((acc, c) => acc + c.rank * 0.7, 0);
      }
      return { card, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return { mode: 'play', card: scored[0].card };
  }

  // Must cover: pick lowest penalty (rank), slightly preferring cards that don't block our other high cards
  const coverScored = hand.map((card) => {
    let cost = card.rank * 10;
    const sameSuit = hand.filter((c) => c.suit === card.suit && c.id !== card.id);
    if (card.rank > 7) {
      cost += sameSuit.filter((c) => c.rank > card.rank).reduce((acc, c) => acc + c.rank * 3, 0);
    } else if (card.rank < 7) {
      cost += sameSuit.filter((c) => c.rank < card.rank).reduce((acc, c) => acc + c.rank * 2, 0);
    }
    return { card, cost };
  });
  coverScored.sort((a, b) => a.cost - b.cost);
  return { mode: 'cover', card: coverScored[0].card };
}

function createInitialState(seatCount: number): SevensState {
  const deck = shuffleDeck(createStandardDeck(false));
  const hands: PlayingCardModel[][] = Array.from({ length: seatCount }, () => []);
  deck.forEach((c, idx) => {
    hands[idx % seatCount].push(c);
  });

  let starter = 0;
  for (let i = 0; i < seatCount; i++) {
    if (hands[i].some((c) => c.suit === 'spades' && c.rank === 7)) {
      starter = i;
      break;
    }
  }

  return {
    hands: hands.map(sortSevensHand),
    covered: Array.from({ length: seatCount }, () => []),
    penalties: Array.from({ length: seatCount }, () => 0),
    board: {
      spades: null,
      hearts: null,
      diamonds: null,
      clubs: null,
    },
    currentSeat: starter,
    spadeSevenPlayed: false,
    lastAction: {
      'zh-TW': '排七開局！由持有 ♠7 的玩家率先打出黑桃 7！',
      en: 'Sevens started! The holder of ♠7 plays first!',
      ja: '七並べ開始！♠7 を持つプレイヤーからスタートです！',
    },
    finished: false,
  };
}

export const SevensGame: React.FC<GameComponentProps> = ({
  seats,
  onComplete,
}) => {
  const { pick } = useI18n();
  const activeSeats: PartySeat[] = useMemo(() => seats.slice(0, 4), [seats]);
  const seatCount = activeSeats.length;

  const [state, setState] = useState<SevensState>(() => createInitialState(seatCount));
  const completedRef = useRef(false);
  const applyCardActionRef = useRef<(seatIdx: number, card: PlayingCardModel, mode: 'play' | 'cover') => void>(() => {});
  const handsRef = useRef(state.hands);
  handsRef.current = state.hands;

  const sync = useHostAuthoritativeSync<SevensState>({
    gameId: 'sevens',
    state,
    setState,
    onHostAction: (payload, env) => {
      const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
      if (seatIdx < 0) return;
      if (
        (payload.mode === 'play' || payload.mode === 'cover') &&
        typeof payload.cardId === 'string'
      ) {
        const card = (handsRef.current[seatIdx] ?? []).find((c) => c.id === payload.cardId);
        if (card) applyCardActionRef.current(seatIdx, card, payload.mode);
      }
    },
  });

  // Report completion once
  useEffect(() => {
    if (!state.finished || completedRef.current) return;
    completedRef.current = true;

    const ranked = activeSeats
      .map((s, idx) => ({
        seat: s,
        idx,
        penalty: state.penalties[idx],
        coveredCount: state.covered[idx].length,
      }))
      .sort((a, b) => a.penalty - b.penalty || a.coveredCount - b.coveredCount);

    const winner = ranked[0];
    const isTie =
      ranked.length > 1 &&
      ranked[1].penalty === winner.penalty &&
      ranked[1].coveredCount === winner.coveredCount &&
      winner.seat.isAi !== ranked[1].seat.isAi;
    const humanWon = sync.isOnline ? winner.idx === sync.mySeatIndex : !winner.seat.isAi && !isTie;

    if (humanWon) parlorAudio.playWin();
    else if (!isTie) parlorAudio.playLose();

    const p1Penalty = state.penalties[sync.mySeatIndex] ?? state.penalties[0] ?? 0;
    onComplete({
      outcome: isTie ? 'draw' : humanWon ? 'win' : 'loss',
      score: Math.max(0, 200 - p1Penalty * 3),
      winnerSeat: winner.idx,
      winnerName: winner.seat.name,
      summary: {
        'zh-TW': `排七結束！${winner.seat.name} 以最低扣分 ${winner.penalty} 點奪冠！(P1 扣分：${p1Penalty})`,
        en: `Sevens complete! ${winner.seat.name} wins with only ${winner.penalty} penalty pts! (P1: ${p1Penalty})`,
        ja: `七並べ終了！${winner.seat.name} が最小失点 ${winner.penalty} 点で優勝！(P1: ${p1Penalty})`,
      },
    });
  }, [state.finished, state.penalties, state.covered, activeSeats, onComplete]);

  const applyCardAction = useCallback(
    (seatIdx: number, card: PlayingCardModel, mode: 'play' | 'cover') => {
      if (mode === 'play') parlorAudio.playCardSlide();
      else parlorAudio.playUiClick();

      setState((prev) => {
        if (prev.finished || prev.currentSeat !== seatIdx) return prev;
        const hand = prev.hands[seatIdx];
        if (!hand.some((c) => c.id === card.id)) return prev;

        const nextHands = prev.hands.map((h, i) =>
          i === seatIdx ? h.filter((c) => c.id !== card.id) : h,
        );
        const nextCovered = prev.covered.map((c, i) =>
          i === seatIdx && mode === 'cover' ? [...c, card] : c,
        );
        const nextPenalties = prev.penalties.map((p, i) =>
          i === seatIdx && mode === 'cover' ? p + card.rank : p,
        );
        const nextBoard: BoardState = { ...prev.board };
        let nextSpade7 = prev.spadeSevenPlayed;

        if (mode === 'play' && card.suit !== 'joker') {
          const curRange = nextBoard[card.suit];
          if (!curRange) {
            nextBoard[card.suit] = { low: card.rank, high: card.rank };
          } else {
            nextBoard[card.suit] = {
              low: Math.min(curRange.low, card.rank),
              high: Math.max(curRange.high, card.rank),
            };
          }
          if (card.suit === 'spades' && card.rank === 7) {
            nextSpade7 = true;
          }
        }

        const totalRemaining = nextHands.reduce((acc, h) => acc + h.length, 0);
        const isFinished = totalRemaining === 0;

        let nextSeat = seatIdx;
        if (!isFinished) {
          for (let offset = 1; offset <= seatCount; offset++) {
            const candidate = (seatIdx + offset) % seatCount;
            if (nextHands[candidate].length > 0) {
              nextSeat = candidate;
              break;
            }
          }
        }

        const actorName = activeSeats[seatIdx]?.name ?? `P${seatIdx + 1}`;
        const label = `${SUIT_SYMBOL[card.suit]}${rankLabel(card.rank)}`;
        const actionText: LocalizedText =
          mode === 'play'
            ? {
                'zh-TW': `${actorName} 接出了 ${label}`,
                en: `${actorName} played ${label}`,
                ja: `${actorName} が ${label} を出しました`,
              }
            : {
                'zh-TW': `${actorName} 無牌可出，蓋牌 1 張 (+${card.rank} 扣點)`,
                en: `${actorName} covered a card (+${card.rank} penalty)`,
                ja: `${actorName} がカードを伏せました (+${card.rank} 失点)`,
              };

        return {
          hands: nextHands,
          covered: nextCovered,
          penalties: nextPenalties,
          board: nextBoard,
          currentSeat: nextSeat,
          spadeSevenPlayed: nextSpade7,
          lastAction: actionText,
          finished: isFinished,
        };
      });
    },
    [activeSeats, seatCount],
  );

  // AI automation (Host-only when online)
  useEffect(() => {
    if (state.finished) return;
    const seat = activeSeats[state.currentSeat];
    if (!seat || !sync.shouldRunAi(seat.isAi)) return;

    const timer = window.setTimeout(() => {
      const hand = state.hands[state.currentSeat];
      if (!hand || hand.length === 0) return;
      const decision = pickAiSevensMove(hand, state.board, state.spadeSevenPlayed);
      applyCardAction(state.currentSeat, decision.card, decision.mode);
    }, 560);

    return () => window.clearTimeout(timer);
  }, [state.finished, state.currentSeat, state.hands, state.board, state.spadeSevenPlayed, activeSeats, applyCardAction, sync]);
  applyCardActionRef.current = applyCardAction;

  const viewingSeat = useMemo(() => {
    if (sync.isOnline) return Math.min(sync.mySeatIndex, activeSeats.length - 1);
    if (!activeSeats[state.currentSeat]?.isAi && state.hands[state.currentSeat]?.length > 0) {
      return state.currentSeat;
    }
    const firstHuman = activeSeats.findIndex((s, idx) => !s.isAi && state.hands[idx]?.length > 0);
    return firstHuman >= 0 ? firstHuman : 0;
  }, [activeSeats, state.currentSeat, state.hands, sync.isOnline, sync.mySeatIndex]);

  const isHumanTurn =
    !state.finished &&
    sync.canControlSeat(state.currentSeat, activeSeats[state.currentSeat]?.isAi ?? true) &&
    state.currentSeat === viewingSeat;

  const currentHand = state.hands[viewingSeat] ?? [];
  const playableIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of currentHand) {
      if (isCardPlayable(c, state.board, state.spadeSevenPlayed)) {
        ids.add(c.id);
      }
    }
    return ids;
  }, [currentHand, state.board, state.spadeSevenPlayed]);

  const mustCover = isHumanTurn && playableIds.size === 0 && currentHand.length > 0;

  const handleCardClick = (card: PlayingCardModel) => {
    if (!isHumanTurn) return;
    const mode: 'play' | 'cover' | null = playableIds.has(card.id)
      ? 'play'
      : mustCover
        ? 'cover'
        : null;
    if (!mode) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'sevens_move', cardId: card.id, mode, seatIndex: sync.mySeatIndex });
      return;
    }
    applyCardAction(viewingSeat, card, mode);
  };

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Top Status Bar */}
      <div className="pc-status-bar">
        <span>{pick(state.lastAction)}</span>
        <span className="pc-tabular" style={{ color: '#fae3aa', fontSize: '0.82rem' }}>
          {pick({ 'zh-TW': '最低扣點獲勝', en: 'Lowest penalty wins', ja: '最小失点が勝利' })}
        </span>
      </div>

      {/* 4 Seats Scoreboard Strip */}
      <div
        className="pc-seats-grid-4"
        style={{
          width: '100%',
          maxWidth: 960,
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 8,
        }}
      >
        {activeSeats.map((seat, idx) => {
          const isTurn = !state.finished && state.currentSeat === idx;
          return (
            <div
              key={idx}
              className="pc-panel"
              style={{
                padding: '8px 10px',
                borderColor: isTurn ? '#fae3aa' : undefined,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <AvatarBadge
                avatarId={seat.avatarId}
                size="sm"
                active={isTurn}
                isAi={seat.isAi}
                mood={state.penalties[idx] > 20 ? 'sweat' : 'neutral'}
                label={seat.name}
                sublabel={`${state.hands[idx].length} ${pick({ 'zh-TW': '張', en: 'left', ja: '枚' })}`}
              />
              <div
                className="pc-tabular"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.74rem',
                  color: state.penalties[idx] > 0 ? '#fda4af' : '#a7f3d0',
                  fontWeight: 800,
                }}
              >
                <span>
                  {pick({ 'zh-TW': '蓋牌', en: 'Cov', ja: '伏せ' })}: {state.covered[idx].length}
                </span>
                <span>
                  {pick({ 'zh-TW': '扣點', en: 'Pen', ja: '失点' })}: -{state.penalties[idx]}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* 4-Suit Felt Chain Board (A .. 7 .. K) */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 960,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          backgroundColor: '#0b4739',
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, rgba(18, 94, 76, 0.3) 0%, rgba(6, 26, 22, 0.68) 100%), var(--pc-tex-billiards-felt)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.36)',
          boxShadow:
            '0 14px 36px rgba(0, 0, 0, 0.62), 0 0 20px rgba(0, 245, 255, 0.14), inset 0 0 24px rgba(0, 0, 0, 0.45)',
          overflowX: 'auto',
        }}
      >
        {STANDARD_SUITS.map((suit) => {
          const range = state.board[suit];
          const isRed = suit === 'hearts' || suit === 'diamonds';
          return (
            <div
              key={suit}
              style={{
                display: 'grid',
                gridTemplateColumns: '34px repeat(13, minmax(44px, 1fr))',
                gap: 5,
                alignItems: 'center',
                minWidth: 660,
              }}
            >
              <div
                style={{
                  fontSize: '1.35rem',
                  textAlign: 'center',
                  color: isRed ? '#f87171' : '#f8f2e6',
                  fontWeight: 900,
                }}
              >
                {SUIT_SYMBOL[suit]}
              </div>
              {Array.from({ length: 13 }, (_, idx) => idx + 1).map((rank) => {
                const isPlaced = Boolean(range && rank >= range.low && rank <= range.high);
                const isOpenSlot = !state.spadeSevenPlayed
                  ? suit === 'spades' && rank === 7
                  : range
                    ? rank === range.low - 1 || rank === range.high + 1
                    : rank === 7;

                return (
                  <div
                    key={rank}
                    className="pc-tabular"
                    style={{
                      height: 46,
                      borderRadius: 7,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.82rem',
                      fontWeight: 900,
                      transition: 'all 140ms ease',
                      background: isPlaced
                        ? 'linear-gradient(165deg, #fffdf9, #f3eadb)'
                        : isOpenSlot
                          ? 'rgba(250, 227, 170, 0.14)'
                          : 'rgba(6, 18, 20, 0.45)',
                      color: isPlaced
                        ? isRed
                          ? '#dc2626'
                          : '#181825'
                        : isOpenSlot
                          ? '#fae3aa'
                          : 'rgba(248, 242, 230, 0.25)',
                      border: isPlaced
                        ? '1.5px solid #d4c4a2'
                        : isOpenSlot
                          ? '1.5px dashed rgba(250, 227, 170, 0.7)'
                          : '1px solid rgba(226, 194, 125, 0.14)',
                      boxShadow: isPlaced ? '0 3px 8px rgba(0,0,0,0.4)' : undefined,
                    }}
                  >
                    <span>{rankLabel(rank)}</span>
                    {isPlaced && <span style={{ fontSize: '0.7rem', lineHeight: 1 }}>{SUIT_SYMBOL[suit]}</span>}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Bottom Human Hand */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 960,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          borderColor: mustCover ? '#fb7185' : isHumanTurn ? '#fae3aa' : undefined,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontWeight: 800, fontSize: '0.88rem', color: mustCover ? '#fda4af' : '#fae3aa' }}>
            {mustCover
              ? pick({
                  'zh-TW': '⚠ 無牌可接！請點擊一張手牌蓋牌扣點 (A=1 .. K=13)',
                  en: '⚠ No playable card! Click any card to Cover (penalty = rank A=1..K=13)',
                  ja: '⚠ 出せる札がありません！伏せる札を1枚選んでください (A=1..K=13)',
                })
              : isHumanTurn
                ? pick({
                    'zh-TW': '✨ 輪到你！請點擊發光的可出牌',
                    en: '✨ Your turn! Click a glowing playable card',
                    ja: '✨ あなたの番！光っているカードを出してください',
                  })
                : pick({
                    'zh-TW': '等待其他玩家行動…',
                    en: 'Waiting for other seats…',
                    ja: '他プレイヤーの思考中…',
                  })}
          </span>
          <span className="pc-tabular" style={{ fontSize: '0.8rem', color: 'rgba(248, 242, 230, 0.72)' }}>
            {activeSeats[viewingSeat]?.name} · {currentHand.length} {pick({ 'zh-TW': '張', en: 'cards', ja: '枚' })}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 7, paddingTop: 6 }}>
          {currentHand.map((card) => {
            const canPlay = isHumanTurn && playableIds.has(card.id);
            const canCover = mustCover;
            return (
              <PlayingCard
                key={card.id}
                card={card}
                size="md"
                playable={canPlay}
                disabled={!canPlay && !canCover}
                onClick={canPlay || canCover ? () => handleCardClick(card) : undefined}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
