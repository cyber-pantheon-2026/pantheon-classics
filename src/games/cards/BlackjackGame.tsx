import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { PlayingCard, type PlayingCardModel } from '../../components/PlayingCard';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useHostAuthoritativeSync } from '../../systems/multiplayer';
import type { GameComponentProps, LocalizedText, PartySeat } from '../../types/classics';
import { createStandardDeck, shuffleDeck } from './deckUtils';

const TOTAL_ROUNDS = 5;
const STARTING_CHIPS = 1000;
const BET_PRESETS = [50, 100, 250, 500] as const;

type SeatHandStatus = 'betting' | 'playing' | 'stand' | 'bust' | 'blackjack' | 'out';
type RoundOutcomeTag = 'blackjack' | 'win' | 'push' | 'lose' | 'out' | null;

interface SeatState {
  chips: number;
  bet: number;
  hand: PlayingCardModel[];
  status: SeatHandStatus;
  outcome: RoundOutcomeTag;
  netDelta: number;
}

type Phase = 'betting' | 'playing' | 'dealer' | 'round_over' | 'finished';

interface BlackjackState {
  round: number;
  phase: Phase;
  shoe: PlayingCardModel[];
  dealerHand: PlayingCardModel[];
  dealerRevealed: boolean;
  seatStates: SeatState[];
  turnSeat: number;
  banner: LocalizedText;
}

function createShoe(): PlayingCardModel[] {
  const combined: PlayingCardModel[] = [];
  for (let d = 0; d < 4; d++) {
    const deck = createStandardDeck(false).map((c) => ({
      ...c,
      id: `d${d}-${c.id}`,
    }));
    combined.push(...deck);
  }
  return shuffleDeck(combined);
}

function evalBlackjackHand(cards: PlayingCardModel[]): {
  total: number;
  isSoft: boolean;
  isBlackjack: boolean;
  isBust: boolean;
} {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 1) {
      total += 11;
      aces += 1;
    } else if (c.rank >= 10) {
      total += 10;
    } else {
      total += c.rank;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return {
    total,
    isSoft: aces > 0 && total <= 21,
    isBlackjack: cards.length === 2 && total === 21,
    isBust: total > 21,
  };
}

function dealerUpValue(card: PlayingCardModel | undefined): number {
  if (!card) return 10;
  if (card.rank === 1) return 11;
  return Math.min(10, card.rank);
}

function decideAiAction(
  seat: SeatState,
  dealerUp: PlayingCardModel | undefined,
): 'hit' | 'stand' | 'double' {
  const ev = evalBlackjackHand(seat.hand);
  const d = dealerUpValue(dealerUp);
  const canDouble = seat.hand.length === 2 && seat.chips >= seat.bet && seat.bet > 0;

  if (canDouble) {
    if (ev.total === 11) return 'double';
    if (ev.total === 10 && d <= 9) return 'double';
    if (ev.total === 9 && d >= 3 && d <= 6) return 'double';
  }

  if (ev.isSoft) {
    if (ev.total <= 17) return 'hit';
    if (ev.total === 18) return d >= 9 ? 'hit' : 'stand';
    return 'stand';
  }

  if (ev.total >= 17) return 'stand';
  if (ev.total >= 13 && ev.total <= 16) return d <= 6 ? 'stand' : 'hit';
  if (ev.total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
  return 'hit';
}

function findNextPlayingSeat(seatStates: SeatState[], startFrom: number): number {
  for (let i = startFrom; i < seatStates.length; i++) {
    if (seatStates[i].status === 'playing') return i;
  }
  return -1;
}

function createInitialState(seats: PartySeat[]): BlackjackState {
  return {
    round: 1,
    phase: 'betting',
    shoe: createShoe(),
    dealerHand: [],
    dealerRevealed: false,
    seatStates: seats.map(() => ({
      chips: STARTING_CHIPS,
      bet: 100,
      hand: [],
      status: 'betting',
      outcome: null,
      netDelta: 0,
    })),
    turnSeat: 0,
    banner: {
      'zh-TW': '第 1 / 5 回合 — 請選擇籌碼下注並按下發牌！',
      en: 'Round 1 / 5 — Choose your wager and deal!',
      ja: 'ラウンド 1 / 5 — ベット額を選んでディールしてください！',
    },
  };
}

export const BlackjackGame: React.FC<GameComponentProps> = ({
  seats,
  onComplete,
}) => {
  const { pick } = useI18n();
  const activeSeats = useMemo(() => seats.slice(0, 4), [seats]);
  const [state, setState] = useState<BlackjackState>(() => createInitialState(activeSeats));
  const completedRef = useRef(false);
  const setBetHostRef = useRef<(seatIdx: number, amount: number) => void>(() => {});
  const dealHostRef = useRef<() => void>(() => {});
  const applyActionHostRef = useRef<(seatIdx: number, action: 'hit' | 'stand' | 'double') => void>(() => {});
  const nextRoundHostRef = useRef<() => void>(() => {});

  const sync = useHostAuthoritativeSync<BlackjackState>({
    gameId: 'blackjack',
    state,
    setState,
    onHostAction: (payload, env) => {
      const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
      if (payload.kind === 'bet' && seatIdx >= 0 && typeof payload.amount === 'number') {
        setBetHostRef.current(seatIdx, payload.amount);
      } else if (payload.kind === 'deal') {
        dealHostRef.current();
      } else if (payload.kind === 'bj_action' && seatIdx >= 0 && typeof payload.action === 'string') {
        applyActionHostRef.current(seatIdx, payload.action as 'hit' | 'stand' | 'double');
      } else if (payload.kind === 'next_round') {
        nextRoundHostRef.current();
      }
    },
  });

  // Report completion once
  useEffect(() => {
    if (state.phase !== 'finished' || completedRef.current) return;
    completedRef.current = true;

    if (activeSeats.length === 1) {
      const p1Chips = state.seatStates[0]?.chips ?? 0;
      const outcome: 'win' | 'loss' | 'draw' =
        p1Chips > STARTING_CHIPS ? 'win' : p1Chips === STARTING_CHIPS ? 'draw' : 'loss';
      if (outcome === 'win') parlorAudio.playWin();
      else parlorAudio.playLose();

      onComplete({
        outcome,
        score: p1Chips,
        winnerSeat: outcome === 'win' ? 0 : undefined,
        winnerName: outcome === 'win' ? activeSeats[0].name : 'Astral Dealer',
        summary: {
          'zh-TW': `5 回合結束！最終籌碼 ${p1Chips.toLocaleString()} (初始 1,000)`,
          en: `5 rounds complete! Final bankroll: ${p1Chips.toLocaleString()} chips (started at 1,000)`,
          ja: `5ラウンド終了！最終チップ：${p1Chips.toLocaleString()}（開始時 1,000）`,
        },
      });
      return;
    }

    const ranked = activeSeats
      .map((s, idx) => ({ seat: s, idx, chips: state.seatStates[idx]?.chips ?? 0 }))
      .sort((a, b) => b.chips - a.chips);

    const top = ranked[0];
    const isTie = ranked.length > 1 && ranked[1].chips === top.chips && top.seat.isAi !== ranked[1].seat.isAi;
    const humanWon = sync.isOnline ? top.idx === sync.mySeatIndex : !top.seat.isAi && !isTie;

    if (humanWon) parlorAudio.playWin();
    else if (!isTie) parlorAudio.playLose();

    onComplete({
      outcome: isTie ? 'draw' : humanWon ? 'win' : 'loss',
      score: state.seatStates[sync.mySeatIndex]?.chips ?? state.seatStates[0]?.chips ?? 0,
      winnerSeat: top.idx,
      winnerName: top.seat.name,
      summary: {
        'zh-TW': `5 回合沙龍戰結束！${top.seat.name} 以 ${top.chips.toLocaleString()} 籌碼奪冠！`,
        en: `5-round salon complete! ${top.seat.name} wins with ${top.chips.toLocaleString()} chips!`,
        ja: `5ラウンド終了！${top.seat.name} が ${top.chips.toLocaleString()} チップで優勝！`,
      },
    });
  }, [state.phase, state.seatStates, activeSeats, onComplete]);

  const setHumanBetLocal = (seatIdx: number, amount: number) => {
    parlorAudio.playUiClick();
    setState((prev) => {
      if (prev.phase !== 'betting') return prev;
      const nextSeats = prev.seatStates.map((st, idx) => {
        if (idx !== seatIdx || st.chips <= 0) return st;
        return { ...st, bet: Math.min(amount, st.chips) };
      });
      return { ...prev, seatStates: nextSeats };
    });
  };
  setBetHostRef.current = setHumanBetLocal;

  const setHumanBet = (seatIdx: number, amount: number) => {
    if (!sync.canControlSeat(seatIdx, activeSeats[seatIdx]?.isAi ?? true)) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'bet', amount, seatIndex: seatIdx });
      return;
    }
    setHumanBetLocal(seatIdx, amount);
  };

  const handleDealLocal = () => {
    parlorAudio.playCardFlip();
    setState((prev) => {
      if (prev.phase !== 'betting') return prev;
      let shoe = prev.shoe.length < 40 ? createShoe() : [...prev.shoe];
      const draw = () => {
        if (shoe.length === 0) shoe = createShoe();
        return shoe.pop() as PlayingCardModel;
      };

      const nextSeats: SeatState[] = prev.seatStates.map((st, idx) => {
        if (st.chips <= 0) {
          return { ...st, bet: 0, hand: [], status: 'out', outcome: 'out', netDelta: 0 };
        }
        const aiTarget = st.chips >= 1400 ? 250 : st.chips >= 700 ? 100 : 50;
        const chosenBet = activeSeats[idx].isAi
          ? Math.min(aiTarget, st.chips)
          : Math.max(1, Math.min(st.bet || 50, st.chips));

        const hand = [draw(), draw()];
        const ev = evalBlackjackHand(hand);
        return {
          chips: st.chips - chosenBet,
          bet: chosenBet,
          hand,
          status: ev.isBlackjack ? 'blackjack' : 'playing',
          outcome: null,
          netDelta: 0,
        };
      });

      const dealerHand = [draw(), draw()];
      const firstTurn = findNextPlayingSeat(nextSeats, 0);

      if (firstTurn === -1) {
        return {
          ...prev,
          shoe,
          dealerHand,
          dealerRevealed: true,
          seatStates: nextSeats,
          phase: 'dealer',
          turnSeat: -1,
          banner: {
            'zh-TW': '天牌 21 點！星界莊家翻開底牌…',
            en: 'Natural Blackjack! Astral Dealer reveals hole card…',
            ja: 'ブラックジャック！ディーラーが伏せ札を公開…',
          },
        };
      }

      const firstName = activeSeats[firstTurn]?.name ?? `P${firstTurn + 1}`;
      return {
        ...prev,
        shoe,
        dealerHand,
        dealerRevealed: false,
        seatStates: nextSeats,
        phase: 'playing',
        turnSeat: firstTurn,
        banner: {
          'zh-TW': `輪到 ${firstName} 行動 — 要牌、停牌或加倍下注`,
          en: `${firstName}'s turn — Hit, Stand, or Double Down`,
          ja: `${firstName} のターン — ヒット・スタンド・ダブルダウン`,
        },
      };
    });
  };
  dealHostRef.current = handleDealLocal;

  const handleDeal = () => {
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'deal' });
      return;
    }
    handleDealLocal();
  };

  const applyAction = useCallback(
    (seatIdx: number, action: 'hit' | 'stand' | 'double') => {
      if (action === 'stand') parlorAudio.playUiClick();
      else parlorAudio.playCardFlip();

      setState((prev) => {
        if (prev.phase !== 'playing' || prev.turnSeat !== seatIdx) return prev;
        let shoe = [...prev.shoe];
        const draw = () => {
          if (shoe.length === 0) shoe = createShoe();
          return shoe.pop() as PlayingCardModel;
        };

        const cur = prev.seatStates[seatIdx];
        if (!cur || cur.status !== 'playing') return prev;

        let updatedSeat: SeatState = cur;
        let moveNext = false;

        if (action === 'stand') {
          updatedSeat = { ...cur, status: 'stand' };
          moveNext = true;
        } else if (action === 'hit') {
          const nextHand = [...cur.hand, draw()];
          const ev = evalBlackjackHand(nextHand);
          const nextStatus: SeatHandStatus = ev.isBust ? 'bust' : ev.total === 21 ? 'stand' : 'playing';
          updatedSeat = { ...cur, hand: nextHand, status: nextStatus };
          moveNext = nextStatus !== 'playing';
        } else if (action === 'double') {
          if (cur.hand.length !== 2 || cur.chips < cur.bet) return prev;
          const extra = cur.bet;
          const nextHand = [...cur.hand, draw()];
          const ev = evalBlackjackHand(nextHand);
          updatedSeat = {
            ...cur,
            chips: cur.chips - extra,
            bet: cur.bet + extra,
            hand: nextHand,
            status: ev.isBust ? 'bust' : 'stand',
          };
          moveNext = true;
        }

        const nextSeats = prev.seatStates.map((s, idx) => (idx === seatIdx ? updatedSeat : s));
        const seatName = activeSeats[seatIdx]?.name ?? `P${seatIdx + 1}`;

        if (!moveNext) {
          return {
            ...prev,
            shoe,
            seatStates: nextSeats,
            banner: {
              'zh-TW': `${seatName} 要牌！目前 ${evalBlackjackHand(updatedSeat.hand).total} 點`,
              en: `${seatName} hits! Total: ${evalBlackjackHand(updatedSeat.hand).total}`,
              ja: `${seatName} がヒット！合計 ${evalBlackjackHand(updatedSeat.hand).total}`,
            },
          };
        }

        const nextTurn = findNextPlayingSeat(nextSeats, seatIdx + 1);
        if (nextTurn === -1) {
          return {
            ...prev,
            shoe,
            seatStates: nextSeats,
            phase: 'dealer',
            dealerRevealed: true,
            turnSeat: -1,
            banner: {
              'zh-TW': '所有玩家行動完成，星界莊家開牌！',
              en: 'All seats acted — Astral Dealer reveals!',
              ja: '全員のアクション終了！ディーラーがオープンします！',
            },
          };
        }

        const nextName = activeSeats[nextTurn]?.name ?? `P${nextTurn + 1}`;
        return {
          ...prev,
          shoe,
          seatStates: nextSeats,
          turnSeat: nextTurn,
          banner: {
            'zh-TW': `輪到 ${nextName} 行動`,
            en: `${nextName}'s turn`,
            ja: `${nextName} のターン`,
          },
        };
      });
    },
    [activeSeats],
  );

  // AI player turn automation (Host-only when online)
  useEffect(() => {
    if (state.phase !== 'playing') return;
    const seat = activeSeats[state.turnSeat];
    if (!seat || !sync.shouldRunAi(seat.isAi)) return;

    const timer = window.setTimeout(() => {
      const seatState = state.seatStates[state.turnSeat];
      if (!seatState || seatState.status !== 'playing') return;
      const action = decideAiAction(seatState, state.dealerHand[0]);
      applyAction(state.turnSeat, action);
    }, 620);

    return () => window.clearTimeout(timer);
  }, [state.phase, state.turnSeat, state.seatStates, state.dealerHand, activeSeats, applyAction, sync]);
  applyActionHostRef.current = applyAction;

  // Dealer turn & settlement automation (Host-only when online)
  useEffect(() => {
    if (state.phase !== 'dealer') return;
    if (sync.isOnline && !sync.isHost) return;

    const timer = window.setTimeout(() => {
      setState((prev) => {
        if (prev.phase !== 'dealer') return prev;
        const anyAlive = prev.seatStates.some(
          (s) => s.status === 'stand' || s.status === 'blackjack',
        );
        const dealerEv = evalBlackjackHand(prev.dealerHand);

        if (anyAlive && dealerEv.total < 17) {
          parlorAudio.playCardFlip();
          let shoe = [...prev.shoe];
          if (shoe.length === 0) shoe = createShoe();
          const card = shoe.pop() as PlayingCardModel;
          const nextDealer = [...prev.dealerHand, card];
          const nextEv = evalBlackjackHand(nextDealer);
          return {
            ...prev,
            shoe,
            dealerHand: nextDealer,
            dealerRevealed: true,
            banner: {
              'zh-TW': `星界莊家補牌 (${nextEv.total} 點)…`,
              en: `Astral Dealer draws (${nextEv.total})…`,
              ja: `ディーラーがドロー (${nextEv.total})…`,
            },
          };
        }

        // Settle all hands
        const dEv = evalBlackjackHand(prev.dealerHand);
        const settledSeats: SeatState[] = prev.seatStates.map((st) => {
          if (st.status === 'out' || st.bet <= 0) {
            return { ...st, outcome: 'out', netDelta: 0 };
          }
          const pEv = evalBlackjackHand(st.hand);
          if (pEv.isBust) {
            return { ...st, outcome: 'lose', netDelta: -st.bet };
          }
          if (pEv.isBlackjack && !dEv.isBlackjack) {
            const profit = Math.floor(st.bet * 1.5);
            return {
              ...st,
              chips: st.chips + st.bet + profit,
              outcome: 'blackjack',
              netDelta: profit,
            };
          }
          if (dEv.isBlackjack && !pEv.isBlackjack) {
            return { ...st, outcome: 'lose', netDelta: -st.bet };
          }
          if (dEv.isBust || pEv.total > dEv.total) {
            return {
              ...st,
              chips: st.chips + st.bet * 2,
              outcome: 'win',
              netDelta: st.bet,
            };
          }
          if (pEv.total === dEv.total) {
            return {
              ...st,
              chips: st.chips + st.bet,
              outcome: 'push',
              netDelta: 0,
            };
          }
          return { ...st, outcome: 'lose', netDelta: -st.bet };
        });

        const allBroke = settledSeats.every((s) => s.chips <= 0);
        const isFinal = prev.round >= TOTAL_ROUNDS || allBroke;
        if (settledSeats[0]?.outcome === 'blackjack' || settledSeats[0]?.outcome === 'win') {
          parlorAudio.playAlert();
        } else {
          parlorAudio.playCardSlide();
        }

        return {
          ...prev,
          dealerRevealed: true,
          seatStates: settledSeats,
          phase: isFinal ? 'finished' : 'round_over',
          banner: {
            'zh-TW': `第 ${prev.round} 回合結算！莊家點數：${dEv.isBust ? '爆牌' : `${dEv.total} 點`}`,
            en: `Round ${prev.round} settled! Dealer: ${dEv.isBust ? 'BUST' : dEv.total}`,
            ja: `ラウンド ${prev.round} 精算！ディーラー：${dEv.isBust ? 'バースト' : dEv.total}`,
          },
        };
      });
    }, 620);

    return () => window.clearTimeout(timer);
  }, [state.phase, state.dealerHand]);

  const handleNextRoundLocal = () => {
    parlorAudio.playUiClick();
    setState((prev) => {
      if (prev.phase !== 'round_over') return prev;
      const nextRound = prev.round + 1;
      return {
        ...prev,
        round: nextRound,
        phase: 'betting',
        dealerHand: [],
        dealerRevealed: false,
        turnSeat: 0,
        seatStates: prev.seatStates.map((st) => ({
          ...st,
          bet: st.chips > 0 ? Math.min(Math.max(50, st.bet), st.chips) : 0,
          hand: [],
          status: st.chips > 0 ? 'betting' : 'out',
          outcome: null,
          netDelta: 0,
        })),
        banner: {
          'zh-TW': `第 ${nextRound} / ${TOTAL_ROUNDS} 回合 — 請下注並發牌！`,
          en: `Round ${nextRound} / ${TOTAL_ROUNDS} — Place bets and deal!`,
          ja: `ラウンド ${nextRound} / ${TOTAL_ROUNDS} — ベットしてディール！`,
        },
      };
    });
  };
  nextRoundHostRef.current = handleNextRoundLocal;

  const handleNextRound = () => {
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'next_round' });
      return;
    }
    handleNextRoundLocal();
  };

  const dispatchBjAction = (action: 'hit' | 'stand' | 'double') => {
    if (!activeHumanTurn) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'bj_action', action, seatIndex: sync.mySeatIndex });
      return;
    }
    applyAction(state.turnSeat, action);
  };

  const dealerEval = evalBlackjackHand(state.dealerHand);
  const activeHumanTurn =
    state.phase === 'playing' &&
    sync.canControlSeat(state.turnSeat, activeSeats[state.turnSeat]?.isAi ?? true);
  const activeTurnSeatState = state.seatStates[state.turnSeat];
  const canDoubleNow =
    activeHumanTurn &&
    Boolean(activeTurnSeatState) &&
    activeTurnSeatState.hand.length === 2 &&
    activeTurnSeatState.chips >= activeTurnSeatState.bet;

  const outcomeBadgeText = (tag: RoundOutcomeTag): { text: string; color: string } | null => {
    if (tag === 'blackjack') {
      return { text: pick({ 'zh-TW': '✨ BLACKJACK 3:2', en: '✨ BLACKJACK 3:2', ja: '✨ ブラックジャック 3:2' }), color: '#fde047' };
    }
    if (tag === 'win') {
      return { text: pick({ 'zh-TW': '勝利 WIN', en: 'WIN', ja: '勝利' }), color: '#4ade80' };
    }
    if (tag === 'push') {
      return { text: pick({ 'zh-TW': '平手 PUSH', en: 'PUSH', ja: '引き分け' }), color: '#93c5fd' };
    }
    if (tag === 'lose') {
      return { text: pick({ 'zh-TW': '落敗 LOSE', en: 'LOSE', ja: '敗北' }), color: '#fb7185' };
    }
    if (tag === 'out') {
      return { text: pick({ 'zh-TW': '籌碼耗盡', en: 'BUSTED OUT', ja: '破産' }), color: '#94a3b8' };
    }
    return null;
  };

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Top Status Bar */}
      <div className="pc-status-bar">
        <span>{pick(state.banner)}</span>
        <span className="pc-tabular" style={{ color: '#fae3aa' }}>
          {pick({ 'zh-TW': '回合', en: 'Round', ja: 'ラウンド' })} {state.round} / {TOTAL_ROUNDS}
        </span>
      </div>

      {/* Astral Dealer Panel */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 680,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
          backgroundColor: '#0a4437',
          backgroundImage:
            'radial-gradient(circle at 50% 0%, rgba(124, 58, 237, 0.28) 0%, rgba(7, 36, 30, 0.56) 62%, rgba(5, 22, 20, 0.78) 100%), var(--pc-tex-billiards-felt)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.36)',
          boxShadow:
            '0 14px 34px rgba(0, 0, 0, 0.62), 0 0 20px rgba(0, 245, 255, 0.14), inset 0 0 24px rgba(0, 0, 0, 0.44)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontWeight: 800, color: '#fae3aa', letterSpacing: '0.08em' }}>
            ✦ {pick({ 'zh-TW': '星界莊家 · ASTRAL DEALER', en: 'ASTRAL DEALER', ja: 'アストラル・ディーラー' })} ✦
          </span>
          {state.dealerHand.length > 0 && (
            <span
              className="pc-tabular"
              style={{
                padding: '2px 10px',
                borderRadius: 999,
                background: 'rgba(250, 227, 170, 0.16)',
                border: '1px solid rgba(250, 227, 170, 0.45)',
                fontSize: '0.82rem',
                fontWeight: 800,
              }}
            >
              {state.dealerRevealed
                ? dealerEval.isBust
                  ? `${dealerEval.total} BUST`
                  : dealerEval.isBlackjack
                    ? '21 BJ!'
                    : `${dealerEval.total}`
                : `${dealerUpValue(state.dealerHand[0])} + ?`}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, minHeight: 98, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
          {state.dealerHand.length > 0 ? (
            state.dealerHand.map((card, idx) => (
              <PlayingCard
                key={card.id}
                card={card}
                faceDown={idx === 1 && !state.dealerRevealed}
                size="md"
              />
            ))
          ) : (
            <span style={{ color: 'rgba(248, 242, 230, 0.5)', fontSize: '0.85rem' }}>
              {pick({
                'zh-TW': '莊家需補牌至 17 點以上 · Blackjack 賠率 3:2',
                en: 'Dealer stands on all 17s · Blackjack pays 3:2',
                ja: 'ディーラーは17以上でスタンド · ブラックジャックは3:2配当',
              })}
            </span>
          )}
        </div>
      </div>

      {/* Player Seats Grid */}
      <div
        className="pc-grid-2-mobile-1"
        style={{
          width: '100%',
          maxWidth: 960,
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.min(activeSeats.length, 2)}, minmax(0, 1fr))`,
          gap: 12,
        }}
      >
        {activeSeats.map((seat, idx) => {
          const st = state.seatStates[idx];
          const ev = evalBlackjackHand(st.hand);
          const isTurn = state.phase === 'playing' && state.turnSeat === idx;
          const badge = outcomeBadgeText(st.outcome);

          return (
            <div
              key={idx}
              className="pc-panel"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                backgroundColor: '#0b4235',
                backgroundImage:
                  'radial-gradient(ellipse at 50% 45%, rgba(16, 86, 68, 0.28) 0%, rgba(6, 26, 22, 0.72) 100%), var(--pc-tex-billiards-felt)',
                backgroundSize: 'cover, 320px 320px',
                borderColor: isTurn ? '#fae3aa' : 'rgba(226, 194, 125, 0.36)',
                boxShadow: isTurn
                  ? '0 0 22px rgba(250, 227, 170, 0.28), 0 0 14px rgba(0, 245, 255, 0.16), inset 0 0 20px rgba(0, 0, 0, 0.38)'
                  : 'inset 0 0 20px rgba(0, 0, 0, 0.42)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <AvatarBadge
                  avatarId={seat.avatarId}
                  size="sm"
                  active={isTurn}
                  isAi={seat.isAi}
                  mood={st.outcome === 'blackjack' || st.outcome === 'win' ? 'happy' : st.outcome === 'lose' ? 'sweat' : 'neutral'}
                  label={seat.name}
                  sublabel={`🪙 ${st.chips.toLocaleString()}`}
                />
                <div style={{ textAlign: 'right' }}>
                  <div className="pc-tabular" style={{ fontSize: '0.78rem', color: '#fae3aa', fontWeight: 700 }}>
                    {pick({ 'zh-TW': '下注', en: 'Bet', ja: 'ベット' })}: {st.bet}
                  </div>
                  {st.hand.length > 0 && (
                    <div className="pc-tabular" style={{ fontSize: '0.88rem', fontWeight: 900, color: ev.isBust ? '#fb7185' : '#f8f2e6' }}>
                      {ev.total} {ev.isBust ? 'BUST' : ev.isBlackjack ? 'BJ!' : ev.isSoft ? '(Soft)' : ''}
                    </div>
                  )}
                </div>
              </div>

              {/* Cards */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minHeight: 80, alignItems: 'center', justifyContent: 'center' }}>
                {st.hand.length > 0 ? (
                  st.hand.map((card) => <PlayingCard key={card.id} card={card} size="sm" />)
                ) : state.phase === 'betting' && sync.canControlSeat(idx, seat.isAi) && st.chips > 0 ? (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                    {BET_PRESETS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        className={`pc-btn pc-btn--sm ${st.bet === Math.min(amt, st.chips) ? 'pc-btn--active' : ''}`}
                        disabled={st.chips < amt && amt !== 50}
                        onClick={() => setHumanBet(idx, amt)}
                      >
                        🪙 {amt}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span style={{ fontSize: '0.78rem', color: 'rgba(248, 242, 230, 0.5)' }}>
                    {st.chips <= 0
                      ? pick({ 'zh-TW': '籌碼已歸零', en: 'Out of chips', ja: 'チップ切れ' })
                      : pick({ 'zh-TW': '準備下注中…', en: 'Ready to bet…', ja: 'ベット準備中…' })}
                  </span>
                )}
              </div>

              {/* Round Outcome Tag */}
              {badge && (
                <div
                  className="pc-tabular"
                  style={{
                    textAlign: 'center',
                    fontSize: '0.82rem',
                    fontWeight: 900,
                    color: badge.color,
                  }}
                >
                  {badge.text}{' '}
                  {st.netDelta !== 0 ? `(${st.netDelta > 0 ? '+' : ''}${st.netDelta})` : ''}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Action Bar */}
      <div className="pc-panel" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
        {state.phase === 'betting' && (
          <button type="button" className="pc-btn pc-btn--gold" onClick={handleDeal}>
            🃏 {pick({ 'zh-TW': '發牌開始 (Deal)', en: 'Deal Cards', ja: 'ディール開始' })}
          </button>
        )}

        {state.phase === 'playing' && (
          <>
            <button
              type="button"
              className="pc-btn pc-btn--gold"
              disabled={!activeHumanTurn}
              onClick={() => dispatchBjAction('hit')}
            >
              {pick({ 'zh-TW': '要牌 (Hit)', en: 'Hit', ja: 'ヒット' })}
            </button>
            <button
              type="button"
              className="pc-btn"
              disabled={!activeHumanTurn}
              onClick={() => dispatchBjAction('stand')}
            >
              {pick({ 'zh-TW': '停牌 (Stand)', en: 'Stand', ja: 'スタンド' })}
            </button>
            <button
              type="button"
              className="pc-btn pc-btn--active"
              disabled={!canDoubleNow}
              onClick={() => dispatchBjAction('double')}
            >
              {pick({ 'zh-TW': '加倍 (Double Down)', en: 'Double Down', ja: 'ダブルダウン' })}
            </button>
          </>
        )}

        {state.phase === 'dealer' && (
          <span style={{ color: '#fae3aa', fontWeight: 700, fontSize: '0.88rem' }}>
            ✨ {pick({ 'zh-TW': '星界莊家開牌結算中…', en: 'Astral Dealer resolving…', ja: 'ディーラー進行中…' })}
          </span>
        )}

        {state.phase === 'round_over' && (
          <button type="button" className="pc-btn pc-btn--gold" onClick={handleNextRound}>
            ▶ {pick({ 'zh-TW': `進入第 ${state.round + 1} 回合`, en: `Start Round ${state.round + 1}`, ja: `ラウンド ${state.round + 1} へ` })}
          </button>
        )}
      </div>
    </div>
  );
};
