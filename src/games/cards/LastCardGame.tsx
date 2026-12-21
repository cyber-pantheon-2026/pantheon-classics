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

interface LastCardState {
  hands: PlayingCardModel[][];
  deck: PlayingCardModel[];
  discard: PlayingCardModel[];
  activeSuit: StdSuit;
  currentSeat: number;
  direction: 1 | -1;
  winnerSeat: number | null;
  lastAction: LocalizedText;
  finished: boolean;
}

const SUIT_LABEL: Record<StdSuit, LocalizedText> = {
  spades: { 'zh-TW': '黑桃 ♠', en: 'Spades ♠', ja: 'スペード ♠' },
  hearts: { 'zh-TW': '紅心 ♥', en: 'Hearts ♥', ja: 'ハート ♥' },
  diamonds: { 'zh-TW': '方塊 ♦', en: 'Diamonds ♦', ja: 'ダイヤ ♦' },
  clubs: { 'zh-TW': '梅花 ♣', en: 'Clubs ♣', ja: 'クラブ ♣' },
};

function sortLastCardHand(hand: PlayingCardModel[]): PlayingCardModel[] {
  return [...hand].sort((a, b) => {
    if (a.rank === 8 && b.rank !== 8) return 1;
    if (b.rank === 8 && a.rank !== 8) return -1;
    const sd = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    if (sd !== 0) return sd;
    return a.rank - b.rank;
  });
}

function drawCardsSafely(
  deckIn: PlayingCardModel[],
  discardIn: PlayingCardModel[],
  count: number,
): { drawn: PlayingCardModel[]; deck: PlayingCardModel[]; discard: PlayingCardModel[] } {
  let deck = [...deckIn];
  let discard = [...discardIn];
  const drawn: PlayingCardModel[] = [];

  for (let i = 0; i < count; i++) {
    if (deck.length === 0) {
      if (discard.length <= 1) break;
      const top = discard[discard.length - 1];
      const recyclable = discard.slice(0, discard.length - 1);
      deck = shuffleDeck(recyclable);
      discard = [top];
    }
    const card = deck.pop();
    if (card) drawn.push(card);
  }

  return { drawn, deck, discard };
}

function canPlayCard(
  card: PlayingCardModel,
  topDiscard: PlayingCardModel,
  activeSuit: StdSuit,
): boolean {
  if (card.rank === 8) return true;
  if (card.suit === activeSuit) return true;
  if (card.rank === topDiscard.rank) return true;
  return false;
}

function chooseBestAiSuit(hand: PlayingCardModel[]): StdSuit {
  const counts: Record<StdSuit, number> = {
    spades: 0,
    hearts: 0,
    diamonds: 0,
    clubs: 0,
  };
  for (const c of hand) {
    if (c.suit !== 'joker' && c.rank !== 8) {
      counts[c.suit] += 1;
    }
  }
  let best: StdSuit = 'spades';
  let bestVal = -1;
  for (const suit of STANDARD_SUITS) {
    if (counts[suit] > bestVal) {
      bestVal = counts[suit];
      best = suit;
    }
  }
  return best;
}

function pickAiPlay(
  hand: PlayingCardModel[],
  topDiscard: PlayingCardModel,
  activeSuit: StdSuit,
  nextOpponentCount: number,
): { card: PlayingCardModel; declaredSuit?: StdSuit } | null {
  const playable = hand.filter((c) => canPlayCard(c, topDiscard, activeSuit));
  if (playable.length === 0) return null;

  // Prefer non-8 cards first unless only 8 is playable
  const regulars = playable.filter((c) => c.rank !== 8);
  if (regulars.length > 0) {
    // If next player is low on cards, prioritize +2 or Skip (J) or Reverse (Q)
    if (nextOpponentCount <= 2) {
      const disrupt = regulars.find((c) => c.rank === 2 || c.rank === 11 || c.rank === 12);
      if (disrupt) return { card: disrupt };
    }
    // Otherwise pick card whose suit we hold plenty of (or action card)
    const suitCounts = new Map<string, number>();
    for (const c of hand) suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);
    regulars.sort((a, b) => (suitCounts.get(b.suit) ?? 0) - (suitCounts.get(a.suit) ?? 0));
    return { card: regulars[0] };
  }

  // Play Wild 8 and declare best suit
  const eight = playable[0];
  const remaining = hand.filter((c) => c.id !== eight.id);
  return { card: eight, declaredSuit: chooseBestAiSuit(remaining) };
}

function createInitialState(seatCount: number): LastCardState {
  const deck = shuffleDeck(createStandardDeck(false));
  const hands: PlayingCardModel[][] = Array.from({ length: seatCount }, () => []);
  for (let c = 0; c < 7; c++) {
    for (let s = 0; s < seatCount; s++) {
      hands[s].push(deck.pop() as PlayingCardModel);
    }
  }

  // Pick a clean non-special starter card if available
  let startIdx = deck.findIndex((c) => c.rank !== 8 && c.rank !== 2 && c.rank !== 11 && c.rank !== 12);
  if (startIdx < 0) startIdx = deck.length - 1;
  const [starter] = deck.splice(startIdx, 1);

  return {
    hands: hands.map(sortLastCardHand),
    deck,
    discard: [starter],
    activeSuit: (starter.suit === 'joker' ? 'spades' : starter.suit) as StdSuit,
    currentSeat: 0,
    direction: 1,
    winnerSeat: null,
    lastAction: {
      'zh-TW': `發牌完成！請出同花色、同點數，或萬能 8 號牌！(2:+2 / J:跳過 / Q:反轉)`,
      en: `Cards dealt! Match suit or rank, or play Wild 8! (2: +2 / J: Skip / Q: Reverse)`,
      ja: `配札完了！同じスート・数字、またはワイルド8を出そう！(2:+2 / J:スキップ / Q:リバース)`,
    },
    finished: false,
  };
}

export const LastCardGame: React.FC<GameComponentProps> = ({
  seats,
  humanCount,
  onComplete,
}) => {
  const { pick } = useI18n();
  const activeSeats: PartySeat[] = useMemo(() => seats.slice(0, 4), [seats]);
  const seatCount = activeSeats.length;

  const [state, setState] = useState<LastCardState>(() => createInitialState(seatCount));
  const [pendingWildCard, setPendingWildCard] = useState<PlayingCardModel | null>(null);
  const completedRef = useRef(false);
  const applyPlayRef = useRef<(seatIdx: number, card: PlayingCardModel, chosenSuit?: StdSuit) => void>(() => {});
  const applyDrawRef = useRef<(seatIdx: number) => void>(() => {});
  const handsRef = useRef(state.hands);
  handsRef.current = state.hands;

  const sync = useHostAuthoritativeSync<LastCardState>({
    gameId: 'last_card',
    state,
    setState,
    onHostAction: (payload, env) => {
      const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
      if (seatIdx < 0) return;
      if (payload.kind === 'play' && typeof payload.cardId === 'string') {
        const card = (handsRef.current[seatIdx] ?? []).find((c) => c.id === payload.cardId);
        if (card) {
          applyPlayRef.current(
            seatIdx,
            card,
            typeof payload.chosenSuit === 'string' ? (payload.chosenSuit as StdSuit) : undefined,
          );
        }
      } else if (payload.kind === 'draw') {
        applyDrawRef.current(seatIdx);
      }
    },
  });

  // Report completion once
  useEffect(() => {
    if (!state.finished || state.winnerSeat === null || completedRef.current) return;
    completedRef.current = true;

    const winnerIdx = state.winnerSeat;
    const winner = activeSeats[winnerIdx];
    const humanWon = sync.isOnline
      ? winnerIdx === sync.mySeatIndex
      : humanCount === 1
        ? winnerIdx === 0
        : !winner.isAi;

    if (humanWon) parlorAudio.playWin();
    else parlorAudio.playLose();

    const leftoverScore = state.hands.reduce((acc, h, idx) => (idx === winnerIdx ? acc : acc + h.length * 40), 0);

    onComplete({
      outcome: humanWon ? 'win' : 'loss',
      score: humanWon ? 500 + leftoverScore : Math.max(0, 200 - state.hands[0].length * 25),
      winnerSeat: winnerIdx,
      winnerName: winner?.name,
      summary: {
        'zh-TW': `🎉 ${winner?.name} 率先出完手牌，贏得瘋狂八點勝利！`,
        en: `🎉 ${winner?.name} emptied their hand first to win Last Card!`,
        ja: `🎉 ${winner?.name} が手札を出し切って勝利しました！`,
      },
    });
  }, [state.finished, state.winnerSeat, state.hands, activeSeats, humanCount, onComplete]);

  const applyPlay = useCallback(
    (seatIdx: number, card: PlayingCardModel, chosenSuit?: StdSuit) => {
      setPendingWildCard(null);
      setState((prev) => {
        if (prev.finished || prev.currentSeat !== seatIdx) return prev;
        const top = prev.discard[prev.discard.length - 1];
        if (!top || !canPlayCard(card, top, prev.activeSuit)) return prev;

        const nextHands = prev.hands.map((h, i) =>
          i === seatIdx ? h.filter((c) => c.id !== card.id) : [...h],
        );
        let deck = [...prev.deck];
        let discard = [...prev.discard, card];
        const actorName = activeSeats[seatIdx]?.name ?? `P${seatIdx + 1}`;
        const cardTag = `${SUIT_SYMBOL[card.suit]}${rankLabel(card.rank)}`;

        // Immediate win check!
        if (nextHands[seatIdx].length === 0) {
          parlorAudio.playAlert();
          return {
            ...prev,
            hands: nextHands,
            deck,
            discard,
            activeSuit:
              card.rank === 8
                ? (chosenSuit ?? prev.activeSuit)
                : ((card.suit === 'joker' ? prev.activeSuit : card.suit) as StdSuit),
            winnerSeat: seatIdx,
            finished: true,
            lastAction: {
              'zh-TW': `🏆 ${actorName} 打出最後一張 ${cardTag} 獲勝！`,
              en: `🏆 ${actorName} played their last card ${cardTag} and won!`,
              ja: `🏆 ${actorName} が最後の ${cardTag} を出して勝利！`,
            },
          };
        }

        let direction: 1 | -1 = prev.direction;
        let nextSuit: StdSuit =
          card.rank === 8
            ? (chosenSuit ?? 'spades')
            : ((card.suit === 'joker' ? prev.activeSuit : card.suit) as StdSuit);
        let step = 1;
        let actionText: LocalizedText = {
          'zh-TW': `${actorName} 打出 ${cardTag}`,
          en: `${actorName} played ${cardTag}`,
          ja: `${actorName} が ${cardTag} を出しました`,
        };

        if (card.rank === 8) {
          parlorAudio.playAlert();
          actionText = {
            'zh-TW': `🌈 ${actorName} 打出萬能 8！指定新花色：${SUIT_LABEL[nextSuit]['zh-TW']}`,
            en: `🌈 ${actorName} played Wild 8! Declared suit: ${SUIT_LABEL[nextSuit].en}`,
            ja: `🌈 ${actorName} がワイルド8！スート指定：${SUIT_LABEL[nextSuit].ja}`,
          };
        } else if (card.rank === 12) {
          // Queen = Reverse
          direction = (prev.direction * -1) as 1 | -1;
          parlorAudio.playAlert();
          actionText = {
            'zh-TW': `🔄 ${actorName} 打出 ${cardTag}！出牌方向反轉！`,
            en: `🔄 ${actorName} played ${cardTag}! Turn direction reversed!`,
            ja: `🔄 ${actorName} が ${cardTag}！順番リバース！`,
          };
        } else if (card.rank === 11) {
          // Jack = Skip
          const skippedIdx = (seatIdx + direction + seatCount) % seatCount;
          const skippedName = activeSeats[skippedIdx]?.name ?? `P${skippedIdx + 1}`;
          step = 2;
          parlorAudio.playAlert();
          actionText = {
            'zh-TW': `⏭ ${actorName} 打出 ${cardTag}！跳過 ${skippedName} 的回合！`,
            en: `⏭ ${actorName} played ${cardTag}! Skipped ${skippedName}!`,
            ja: `⏭ ${actorName} が ${cardTag}！${skippedName} をスキップ！`,
          };
        } else if (card.rank === 2) {
          // 2 = Next player draws +2 and loses turn
          const victimIdx = (seatIdx + direction + seatCount) % seatCount;
          const victimName = activeSeats[victimIdx]?.name ?? `P${victimIdx + 1}`;
          const res = drawCardsSafely(deck, discard, 2);
          deck = res.deck;
          discard = res.discard;
          nextHands[victimIdx] = sortLastCardHand([...nextHands[victimIdx], ...res.drawn]);
          step = 2;
          parlorAudio.playAlert();
          actionText = {
            'zh-TW': `💥 ${actorName} 打出 ${cardTag}！${victimName} 罰抽 +2 張並跳過！`,
            en: `💥 ${actorName} played ${cardTag}! ${victimName} draws +2 and is skipped!`,
            ja: `💥 ${actorName} が ${cardTag}！${victimName} は+2枚ドロー＆スキップ！`,
          };
        } else {
          parlorAudio.playCardSlide();
        }

        const nextSeat = (seatIdx + direction * step + seatCount * 2) % seatCount;
        return {
          hands: nextHands,
          deck,
          discard,
          activeSuit: nextSuit,
          currentSeat: nextSeat,
          direction,
          winnerSeat: null,
          lastAction: actionText,
          finished: false,
        };
      });
    },
    [activeSeats, seatCount],
  );

  const applyDraw = useCallback(
    (seatIdx: number) => {
      parlorAudio.playCardFlip();
      setPendingWildCard(null);
      setState((prev) => {
        if (prev.finished || prev.currentSeat !== seatIdx) return prev;
        const res = drawCardsSafely(prev.deck, prev.discard, 1);
        const nextHands = prev.hands.map((h, i) =>
          i === seatIdx ? sortLastCardHand([...h, ...res.drawn]) : h,
        );
        const actorName = activeSeats[seatIdx]?.name ?? `P${seatIdx + 1}`;
        const nextSeat = (seatIdx + prev.direction + seatCount) % seatCount;

        return {
          ...prev,
          hands: nextHands,
          deck: res.deck,
          discard: res.discard,
          currentSeat: nextSeat,
          lastAction: {
            'zh-TW': `${actorName} 無牌可出，從牌庫抽了 1 張牌`,
            en: `${actorName} drew 1 card from the deck`,
            ja: `${actorName} が山札から1枚引きました`,
          },
        };
      });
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
      const top = state.discard[state.discard.length - 1];
      if (!hand || !top) return;
      const nextIdx = (state.currentSeat + state.direction + seatCount) % seatCount;
      const move = pickAiPlay(hand, top, state.activeSuit, state.hands[nextIdx]?.length ?? 7);
      if (move) {
        applyPlay(state.currentSeat, move.card, move.declaredSuit);
      } else {
        applyDraw(state.currentSeat);
      }
    }, 640);

    return () => window.clearTimeout(timer);
  }, [state.finished, state.currentSeat, state.hands, state.discard, state.activeSuit, state.direction, activeSeats, seatCount, applyPlay, applyDraw, sync]);
  applyPlayRef.current = applyPlay;
  applyDrawRef.current = applyDraw;

  const viewingSeat = useMemo(() => {
    if (sync.isOnline) return Math.min(sync.mySeatIndex, activeSeats.length - 1);
    if (!activeSeats[state.currentSeat]?.isAi) return state.currentSeat;
    const firstHuman = activeSeats.findIndex((s) => !s.isAi);
    return firstHuman >= 0 ? firstHuman : 0;
  }, [activeSeats, state.currentSeat, sync.isOnline, sync.mySeatIndex]);

  const isHumanTurn =
    !state.finished &&
    sync.canControlSeat(state.currentSeat, activeSeats[state.currentSeat]?.isAi ?? true) &&
    state.currentSeat === viewingSeat;

  const dispatchPlay = (card: PlayingCardModel, suit?: StdSuit) => {
    setPendingWildCard(null);
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playCardSlide();
      sync.sendGameAction({ kind: 'play', cardId: card.id, chosenSuit: suit, seatIndex: sync.mySeatIndex });
      return;
    }
    applyPlay(viewingSeat, card, suit);
  };

  const dispatchDraw = () => {
    if (!isHumanTurn) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playCardFlip();
      sync.sendGameAction({ kind: 'draw', seatIndex: sync.mySeatIndex });
      return;
    }
    applyDraw(viewingSeat);
  };

  const topDiscard = state.discard[state.discard.length - 1];
  const currentHand = state.hands[viewingSeat] ?? [];
  const hasPlayable = useMemo(
    () => Boolean(topDiscard && currentHand.some((c) => canPlayCard(c, topDiscard, state.activeSuit))),
    [currentHand, topDiscard, state.activeSuit],
  );

  const handleCardClick = (card: PlayingCardModel) => {
    if (!isHumanTurn || !topDiscard) return;
    if (!canPlayCard(card, topDiscard, state.activeSuit)) return;

    if (card.rank === 8 && currentHand.length > 1) {
      parlorAudio.playUiClick();
      setPendingWildCard(card);
      return;
    }
    dispatchPlay(card, state.activeSuit);
  };

  const isRedSuit = state.activeSuit === 'hearts' || state.activeSuit === 'diamonds';
  const opponents = activeSeats.filter((_, idx) => idx !== viewingSeat);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Status Bar */}
      <div className="pc-status-bar">
        <span>{pick(state.lastAction)}</span>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span
            style={{
              padding: '3px 10px',
              borderRadius: 999,
              fontSize: '0.76rem',
              fontWeight: 800,
              background: 'rgba(226, 194, 125, 0.16)',
              border: '1px solid rgba(226, 194, 125, 0.4)',
              color: '#fae3aa',
            }}
          >
            {state.direction === 1
              ? pick({ 'zh-TW': '↻ 順時針', en: '↻ Clockwise', ja: '↻ 時計回り' })
              : pick({ 'zh-TW': '↺ 逆時針', en: '↺ Counter-CW', ja: '↺ 反時計回り' })}
          </span>
        </div>
      </div>

      {/* Opponents Strip */}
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
        {opponents.map((seat) => {
          const idx = seat.seatIndex;
          const handLen = state.hands[idx]?.length ?? 0;
          const isTurn = !state.finished && state.currentSeat === idx;
          const isLastCard = handLen === 1;

          return (
            <div
              key={idx}
              className="pc-panel"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
                padding: '10px 10px',
                borderColor: isLastCard ? '#fb7185' : isTurn ? '#fae3aa' : undefined,
              }}
            >
              <AvatarBadge
                avatarId={seat.avatarId}
                size="sm"
                active={isTurn}
                isAi={seat.isAi}
                mood={isLastCard ? 'smug' : handLen >= 9 ? 'sweat' : 'neutral'}
                label={seat.name}
                sublabel={
                  isLastCard
                    ? '🔥 LAST CARD!'
                    : `${handLen} ${pick({ 'zh-TW': '張', en: 'cards', ja: '枚' })}`
                }
              />
              <div style={{ display: 'flex', justifyContent: 'center', minHeight: 42, maxWidth: '100%', overflow: 'hidden' }}>
                {Array.from({ length: Math.min(handLen, 7) }).map((_, ci) => (
                  <div key={ci} style={{ marginLeft: ci === 0 ? 0 : -24 }}>
                    <PlayingCard faceDown size="xs" />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Center Deck & Discard Pile + Active Suit */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 660,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          backgroundColor: '#0b4739',
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, rgba(18, 94, 76, 0.32) 0%, rgba(6, 26, 22, 0.68) 100%), var(--pc-tex-billiards-felt)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.38)',
          boxShadow:
            '0 14px 36px rgba(0, 0, 0, 0.62), 0 0 20px rgba(0, 245, 255, 0.15), inset 0 0 24px rgba(0, 0, 0, 0.45)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 28, flexWrap: 'wrap' }}>
          {/* Draw Deck */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <PlayingCard
              faceDown
              size="lg"
              playable={isHumanTurn && !hasPlayable && !pendingWildCard}
              disabled={!isHumanTurn || Boolean(pendingWildCard)}
              onClick={dispatchDraw}
            />
            <span className="pc-tabular" style={{ fontSize: '0.76rem', color: '#fae3aa', fontWeight: 700 }}>
              {pick({ 'zh-TW': '抽牌堆', en: 'Deck', ja: '山札' })} ({state.deck.length})
            </span>
          </div>

          {/* Active Suit Indicator */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              padding: '10px 16px',
              borderRadius: 12,
              border: '1px solid rgba(250, 227, 170, 0.45)',
              background: 'rgba(12, 8, 26, 0.78)',
            }}
          >
            <span style={{ fontSize: '0.7rem', color: 'rgba(248,242,230,0.7)', fontWeight: 700 }}>
              {pick({ 'zh-TW': '當前花色', en: 'ACTIVE SUIT', ja: '現在のスート' })}
            </span>
            <span
              style={{
                fontSize: '2rem',
                lineHeight: 1.1,
                color: isRedSuit ? '#f87171' : '#f8f2e6',
              }}
            >
              {SUIT_SYMBOL[state.activeSuit]}
            </span>
            <span style={{ fontSize: '0.72rem', color: '#fae3aa', fontWeight: 800 }}>
              {pick(SUIT_LABEL[state.activeSuit])}
            </span>
          </div>

          {/* Top Discard */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            {topDiscard && <PlayingCard card={topDiscard} size="lg" />}
            <span className="pc-tabular" style={{ fontSize: '0.76rem', color: 'rgba(248,242,230,0.75)', fontWeight: 700 }}>
              {pick({ 'zh-TW': '棄牌堆', en: 'Discard', ja: '捨て札' })} ({state.discard.length})
            </span>
          </div>
        </div>

        {/* Wild 8 Suit Selector */}
        {pendingWildCard && (
          <div
            style={{
              width: '100%',
              padding: '10px 14px',
              borderRadius: 12,
              border: '1.5px solid #fae3aa',
              background: 'rgba(20, 13, 44, 0.94)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#fae3aa' }}>
              🌈 {pick({ 'zh-TW': '萬能 8 號牌！請指定下一個花色：', en: 'Wild 8! Choose the next active suit:', ja: 'ワイルド8！次のスートを選んでください：' })}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              {STANDARD_SUITS.map((suit) => (
                <button
                  key={suit}
                  type="button"
                  className="pc-btn pc-btn--gold"
                  onClick={() => dispatchPlay(pendingWildCard, suit)}
                >
                  {pick(SUIT_LABEL[suit])}
                </button>
              ))}
              <button
                type="button"
                className="pc-btn pc-btn--sm"
                onClick={() => setPendingWildCard(null)}
              >
                {pick({ 'zh-TW': '取消', en: 'Cancel', ja: 'キャンセル' })}
              </button>
            </div>
          </div>
        )}

        {/* Quick Legend */}
        <div style={{ fontSize: '0.74rem', color: 'rgba(248, 242, 230, 0.68)', textAlign: 'center' }}>
          {pick({
            'zh-TW': '特殊規則：8 = 萬能變色 · 2 = 下家 +2 · J = 跳過下家 · Q = 方向反轉',
            en: 'Action Cards: 8 = Wild Suit · 2 = Next +2 · J = Skip · Q = Reverse',
            ja: '特殊カード：8 = スート変更 · 2 = 次+2枚 · J = スキップ · Q = リバース',
          })}
        </div>
      </div>

      {/* Bottom Human Hand */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 920,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          borderColor: isHumanTurn ? '#fae3aa' : undefined,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <AvatarBadge
            avatarId={activeSeats[viewingSeat]?.avatarId ?? 'gemini'}
            size="sm"
            active={isHumanTurn}
            isAi={activeSeats[viewingSeat]?.isAi}
            label={activeSeats[viewingSeat]?.name}
            sublabel={
              currentHand.length === 1
                ? '🔥 LAST CARD!'
                : `${currentHand.length} ${pick({ 'zh-TW': '張手牌', en: 'cards', ja: '枚' })}`
            }
          />
          <button
            type="button"
            className={`pc-btn ${isHumanTurn && !hasPlayable ? 'pc-btn--gold' : ''}`}
            disabled={!isHumanTurn || Boolean(pendingWildCard)}
            onClick={dispatchDraw}
          >
            🃏 {pick({ 'zh-TW': '抽一張牌 (Draw)', en: 'Draw 1 Card', ja: '山札から1枚引く' })}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 7, paddingTop: 6, minHeight: 104 }}>
          {currentHand.map((card) => {
            const playable = Boolean(
              isHumanTurn && !pendingWildCard && topDiscard && canPlayCard(card, topDiscard, state.activeSuit),
            );
            return (
              <PlayingCard
                key={card.id}
                card={card}
                size="md"
                playable={playable}
                disabled={!playable}
                onClick={playable ? () => handleCardClick(card) : undefined}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};
