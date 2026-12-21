import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { PlayingCard, type PlayingCardModel } from '../../components/PlayingCard';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import { useHostAuthoritativeSync } from '../../systems/multiplayer';
import type { GameComponentProps, LocalizedText, PartySeat } from '../../types/classics';
import {
  createStandardDeck,
  evaluateHoldemHand,
  holdemRankValue,
  shuffleDeck,
  type HoldemHandEval,
} from './deckUtils';

const STARTING_CHIPS = 1000;
const SMALL_BLIND = 20;
const BIG_BLIND = 40;
const MAX_HANDS = 5;

type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'hand_over' | 'finished';

interface HoldemPlayer {
  chips: number;
  hole: PlayingCardModel[];
  streetBet: number;
  totalBet: number;
  folded: boolean;
  allIn: boolean;
  busted: boolean;
  acted: boolean;
  lastTag: string;
  evalResult: HoldemHandEval | null;
}

interface HoldemState {
  handNumber: number;
  dealerSeat: number;
  street: Street;
  deck: PlayingCardModel[];
  community: PlayingCardModel[];
  pot: number;
  currentBet: number;
  raisesThisStreet: number;
  turnSeat: number;
  players: HoldemPlayer[];
  winners: number[];
  banner: LocalizedText;
}

function nextAliveIndex(from: number, players: HoldemPlayer[]): number {
  const n = players.length;
  for (let i = 1; i <= n; i++) {
    const idx = (from + i) % n;
    if (!players[idx].busted) return idx;
  }
  return from;
}

function nextActionableIndex(from: number, players: HoldemPlayer[]): number {
  const n = players.length;
  for (let i = 1; i <= n; i++) {
    const idx = (from + i) % n;
    const p = players[idx];
    if (!p.busted && !p.folded && !p.allIn) return idx;
  }
  return -1;
}

function estimatePreflopStrength(hole: PlayingCardModel[]): number {
  if (hole.length < 2) return 0.35;
  const v1 = holdemRankValue(hole[0].rank);
  const v2 = holdemRankValue(hole[1].rank);
  const hi = Math.max(v1, v2);
  const lo = Math.min(v1, v2);
  const suited = hole[0].suit === hole[1].suit;
  const gap = hi - lo;

  if (hi === lo) {
    return 0.56 + ((hi - 2) / 12) * 0.4; // 22 -> 0.56, AA -> 0.96
  }
  let score = (hi + lo) / 34; // max (14+13)/34 = 0.79
  if (suited) score += 0.08;
  if (gap === 1) score += 0.06;
  else if (gap === 2) score += 0.03;
  if (hi === 14 && lo >= 10) score += 0.1;
  return Math.max(0.18, Math.min(0.92, score));
}

function estimateHandStrength(hole: PlayingCardModel[], community: PlayingCardModel[]): number {
  if (community.length === 0) return estimatePreflopStrength(hole);
  const ev = evaluateHoldemHand([...hole, ...community]);
  const baseByCat = [0.28, 0.55, 0.76, 0.85, 0.9, 0.92, 0.96, 0.98, 0.99, 1.0];
  let s = baseByCat[ev.category] ?? 0.3;
  if (ev.category === 0 || ev.category === 1) {
    const hi = Math.max(...hole.map((c) => holdemRankValue(c.rank)));
    s += (hi - 7) * 0.015;
  }
  return Math.max(0.15, Math.min(0.99, s));
}

function resolveShowdown(
  state: HoldemState,
  seats: PartySeat[],
): HoldemState {
  const deck = [...state.deck];
  const community = [...state.community];
  while (community.length < 5 && deck.length > 0) {
    community.push(deck.pop() as PlayingCardModel);
  }

  const evaluated = state.players.map((p) => {
    if (p.busted || p.folded) return { ...p, evalResult: null };
    return { ...p, evalResult: evaluateHoldemHand([...p.hole, ...community]) };
  });

  const contenders = evaluated
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => !p.busted && !p.folded && p.evalResult !== null);

  let bestScore = -1;
  for (const c of contenders) {
    if ((c.p.evalResult?.score ?? -1) > bestScore) {
      bestScore = c.p.evalResult?.score ?? -1;
    }
  }
  const winners = contenders
    .filter((c) => (c.p.evalResult?.score ?? -1) === bestScore)
    .map((c) => c.idx);

  const share = winners.length > 0 ? Math.floor(state.pot / winners.length) : 0;
  const remainder = winners.length > 0 ? state.pot - share * winners.length : 0;

  const finalPlayers = evaluated.map((p, idx) => {
    const winPos = winners.indexOf(idx);
    if (winPos === -1) return { ...p, streetBet: 0 };
    return {
      ...p,
      chips: p.chips + share + (winPos === 0 ? remainder : 0),
      streetBet: 0,
    };
  });

  const aliveCount = finalPlayers.filter((p) => p.chips > 0).length;
  const isMatchOver = state.handNumber >= MAX_HANDS || aliveCount <= 1;
  const leadWinner = winners[0] ?? 0;
  const winEval = finalPlayers[leadWinner]?.evalResult;
  const winNames = winners.map((i) => seats[i]?.name ?? `P${i + 1}`).join(' & ');

  if (winners.includes(0)) parlorAudio.playAlert();
  else parlorAudio.playCardSlide();

  return {
    ...state,
    deck,
    community,
    street: isMatchOver ? 'finished' : 'hand_over',
    turnSeat: -1,
    players: finalPlayers,
    winners,
    banner: {
      'zh-TW': `攤牌！${winNames} 以【${winEval?.name['zh-TW'] ?? ''}】贏得 ${state.pot} 底池！`,
      en: `Showdown! ${winNames} wins ${state.pot} pot with ${winEval?.name.en ?? ''}!`,
      ja: `ショーダウン！${winNames} が【${winEval?.name.ja ?? ''}】で ${state.pot} ポット獲得！`,
    },
  };
}

function buildHandState(
  handNumber: number,
  prevDealer: number,
  chipStack: number[],
  seats: PartySeat[],
): HoldemState {
  const deck = shuffleDeck(createStandardDeck(false));
  const players: HoldemPlayer[] = chipStack.map((chips) => ({
    chips,
    hole: [],
    streetBet: 0,
    totalBet: 0,
    folded: chips <= 0,
    allIn: false,
    busted: chips <= 0,
    acted: false,
    lastTag: '',
    evalResult: null,
  }));

  const aliveIndices = players
    .map((p, i) => (!p.busted ? i : -1))
    .filter((i) => i >= 0);

  if (aliveIndices.length <= 1) {
    return {
      handNumber,
      dealerSeat: aliveIndices[0] ?? 0,
      street: 'finished',
      deck,
      community: [],
      pot: 0,
      currentBet: 0,
      raisesThisStreet: 0,
      turnSeat: -1,
      players,
      winners: aliveIndices,
      banner: {
        'zh-TW': '錦標賽結束！',
        en: 'Championship complete!',
        ja: 'チャンピオンシップ終了！',
      },
    };
  }

  const dealerSeat = handNumber === 1 ? 0 : nextAliveIndex(prevDealer, players);
  for (const idx of aliveIndices) {
    players[idx].hole = [deck.pop() as PlayingCardModel, deck.pop() as PlayingCardModel];
  }

  const sbSeat =
    aliveIndices.length === 2 ? dealerSeat : nextAliveIndex(dealerSeat, players);
  const bbSeat = nextAliveIndex(sbSeat, players);

  const sbAmt = Math.min(SMALL_BLIND, players[sbSeat].chips);
  players[sbSeat].chips -= sbAmt;
  players[sbSeat].streetBet = sbAmt;
  players[sbSeat].totalBet = sbAmt;
  players[sbSeat].lastTag = `SB ${sbAmt}`;
  if (players[sbSeat].chips === 0) players[sbSeat].allIn = true;

  const bbAmt = Math.min(BIG_BLIND, players[bbSeat].chips);
  players[bbSeat].chips -= bbAmt;
  players[bbSeat].streetBet = bbAmt;
  players[bbSeat].totalBet = bbAmt;
  players[bbSeat].lastTag = `BB ${bbAmt}`;
  if (players[bbSeat].chips === 0) players[bbSeat].allIn = true;

  const pot = sbAmt + bbAmt;
  const currentBet = Math.max(sbAmt, bbAmt);
  const firstTurn = nextActionableIndex(bbSeat, players);

  const initial: HoldemState = {
    handNumber,
    dealerSeat,
    street: 'preflop',
    deck,
    community: [],
    pot,
    currentBet,
    raisesThisStreet: 0,
    turnSeat: firstTurn,
    players,
    winners: [],
    banner: {
      'zh-TW': `第 ${handNumber} / ${MAX_HANDS} 手 — 盲注 ${SMALL_BLIND}/${BIG_BLIND}，翻前下注開始！`,
      en: `Hand ${handNumber} / ${MAX_HANDS} — Blinds ${SMALL_BLIND}/${BIG_BLIND}, Pre-Flop action!`,
      ja: `第 ${handNumber} / ${MAX_HANDS} ハンド — ブラインド ${SMALL_BLIND}/${BIG_BLIND}、プリフロップ開始！`,
    },
  };

  const actionableCount = players.filter((p) => !p.busted && !p.folded && !p.allIn).length;
  if (actionableCount <= 1 && players.every((p) => p.busted || p.folded || p.allIn || p.streetBet >= currentBet)) {
    return resolveShowdown(initial, seats);
  }

  return initial;
}

export const TexasHoldemGame: React.FC<GameComponentProps> = ({
  seats,
  onComplete,
}) => {
  const { pick } = useI18n();
  const activeSeats = useMemo(() => seats.slice(0, 4), [seats]);
  const [state, setState] = useState<HoldemState>(() =>
    buildHandState(
      1,
      0,
      activeSeats.map(() => STARTING_CHIPS),
      activeSeats,
    ),
  );
  const completedRef = useRef(false);
  const applyActionRef = useRef<(seatIdx: number, action: 'fold' | 'check_call' | 'raise40' | 'raise100' | 'allin') => void>(() => {});
  const nextHandRef = useRef<() => void>(() => {});

  const sync = useHostAuthoritativeSync<HoldemState>({
    gameId: 'texas_holdem',
    state,
    setState,
    onHostAction: (payload, env) => {
      if (payload.kind === 'poker_action' && typeof payload.action === 'string') {
        const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
        if (seatIdx >= 0) {
          applyActionRef.current(
            seatIdx,
            payload.action as 'fold' | 'check_call' | 'raise40' | 'raise100' | 'allin',
          );
        }
      } else if (payload.kind === 'next_hand') {
        nextHandRef.current();
      }
    },
  });

  // Report final championship winner once
  useEffect(() => {
    if (state.street !== 'finished' || completedRef.current) return;
    completedRef.current = true;

    const ranked = activeSeats
      .map((s, idx) => ({ seat: s, idx, chips: state.players[idx]?.chips ?? 0 }))
      .sort((a, b) => b.chips - a.chips);

    const champ = ranked[0];
    const isTie = ranked.length > 1 && ranked[1].chips === champ.chips && champ.seat.isAi !== ranked[1].seat.isAi;
    const humanWon = sync.isOnline ? champ.idx === sync.mySeatIndex : !champ.seat.isAi && !isTie;

    if (humanWon) parlorAudio.playWin();
    else if (!isTie) parlorAudio.playLose();

    onComplete({
      outcome: isTie ? 'draw' : humanWon ? 'win' : 'loss',
      score: state.players[sync.mySeatIndex]?.chips ?? state.players[0]?.chips ?? 0,
      winnerSeat: champ.idx,
      winnerName: champ.seat.name,
      summary: {
        'zh-TW': `${champ.seat.name} 以 ${champ.chips.toLocaleString()} 籌碼奪得星界撲克冠軍！`,
        en: `${champ.seat.name} won the Hold'em Championship with ${champ.chips.toLocaleString()} chips!`,
        ja: `${champ.seat.name} が ${champ.chips.toLocaleString()} チップで優勝しました！`,
      },
    });
  }, [state.street, state.players, activeSeats, onComplete]);

  const applyPokerAction = useCallback(
    (
      seatIdx: number,
      action: 'fold' | 'check_call' | 'raise40' | 'raise100' | 'allin',
    ) => {
      if (action === 'fold') parlorAudio.playUiClick();
      else parlorAudio.playCardSlide();

      setState((prev) => {
        if (
          prev.street === 'showdown' ||
          prev.street === 'hand_over' ||
          prev.street === 'finished' ||
          prev.turnSeat !== seatIdx
        ) {
          return prev;
        }

        const players = prev.players.map((p) => ({ ...p }));
        const actor = players[seatIdx];
        if (!actor || actor.busted || actor.folded || actor.allIn) return prev;

        const actorName = activeSeats[seatIdx]?.name ?? `P${seatIdx + 1}`;
        let pot = prev.pot;
        let currentBet = prev.currentBet;
        let raisesThisStreet = prev.raisesThisStreet;
        let raised = false;
        let actionBanner: LocalizedText = prev.banner;

        const toCall = Math.max(0, currentBet - actor.streetBet);

        if (action === 'fold') {
          actor.folded = true;
          actor.acted = true;
          actor.lastTag = 'FOLD';
          actionBanner = {
            'zh-TW': `${actorName} 蓋牌棄權 (Fold)`,
            en: `${actorName} folded`,
            ja: `${actorName} がフォールド`,
          };
        } else if (action === 'check_call') {
          const pay = Math.min(toCall, actor.chips);
          actor.chips -= pay;
          actor.streetBet += pay;
          actor.totalBet += pay;
          pot += pay;
          actor.acted = true;
          if (actor.chips === 0 && pay > 0) {
            actor.allIn = true;
            actor.lastTag = 'ALL-IN';
          } else {
            actor.lastTag = pay === 0 ? 'CHECK' : `CALL ${pay}`;
          }
          actionBanner =
            pay === 0
              ? {
                  'zh-TW': `${actorName} 過牌 (Check)`,
                  en: `${actorName} checked`,
                  ja: `${actorName} がチェック`,
                }
              : {
                  'zh-TW': `${actorName} 跟注 ${pay} (Call)`,
                  en: `${actorName} called ${pay}`,
                  ja: `${actorName} が ${pay} コール`,
                };
        } else {
          const desiredRaise =
            action === 'allin'
              ? actor.chips
              : toCall + (action === 'raise100' ? 100 : 40);
          const pay = Math.min(desiredRaise, actor.chips);
          actor.chips -= pay;
          actor.streetBet += pay;
          actor.totalBet += pay;
          pot += pay;
          actor.acted = true;

          if (actor.chips === 0) {
            actor.allIn = true;
          }
          if (actor.streetBet > currentBet) {
            currentBet = actor.streetBet;
            raised = true;
            raisesThisStreet += 1;
          }
          actor.lastTag = actor.allIn ? `ALL-IN ${actor.streetBet}` : `RAISE ${actor.streetBet}`;
          actionBanner = actor.allIn
            ? {
                'zh-TW': `🔥 ${actorName} 全下 ALL-IN！(總注 ${actor.streetBet})`,
                en: `🔥 ${actorName} goes ALL-IN! (${actor.streetBet})`,
                ja: `🔥 ${actorName} がオールイン！(${actor.streetBet})`,
              }
            : {
                'zh-TW': `${actorName} 加注至 ${actor.streetBet}`,
                en: `${actorName} raised to ${actor.streetBet}`,
                ja: `${actorName} が ${actor.streetBet} にレイズ`,
              };
        }

        if (raised) {
          for (let i = 0; i < players.length; i++) {
            if (i !== seatIdx && !players[i].busted && !players[i].folded && !players[i].allIn) {
              players[i].acted = false;
            }
          }
        }

        // Check if everyone else folded
        const standing = players
          .map((p, idx) => (!p.busted && !p.folded ? idx : -1))
          .filter((idx) => idx >= 0);

        if (standing.length === 1) {
          const winIdx = standing[0];
          players[winIdx].chips += pot;
          players.forEach((p) => {
            p.streetBet = 0;
          });
          const aliveCount = players.filter((p) => p.chips > 0).length;
          const isMatchOver = prev.handNumber >= MAX_HANDS || aliveCount <= 1;
          const wName = activeSeats[winIdx]?.name ?? `P${winIdx + 1}`;
          if (winIdx === 0) parlorAudio.playAlert();
          return {
            ...prev,
            pot,
            currentBet: 0,
            street: isMatchOver ? 'finished' : 'hand_over',
            turnSeat: -1,
            players,
            winners: [winIdx],
            banner: {
              'zh-TW': `其餘玩家全數蓋牌！${wName} 不戰而勝收下 ${pot} 底池！`,
              en: `Everyone else folded! ${wName} takes the ${pot} pot!`,
              ja: `全員フォールド！${wName} が ${pot} ポットを獲得！`,
            },
          };
        }

        // Check if street is done
        const actionable = players.filter((p) => !p.busted && !p.folded && !p.allIn);
        const streetComplete =
          actionable.length === 0 ||
          actionable.every((p) => p.acted && p.streetBet === currentBet) ||
          (actionable.length === 1 && actionable[0].streetBet >= currentBet);

        if (!streetComplete) {
          const nextTurn = nextActionableIndex(seatIdx, players);
          return {
            ...prev,
            pot,
            currentBet,
            raisesThisStreet,
            turnSeat: nextTurn,
            players,
            banner: actionBanner,
          };
        }

        // Advance to next street
        const deck = [...prev.deck];
        const community = [...prev.community];
        let nextStreet: Street = prev.street;

        if (prev.street === 'preflop') {
          community.push(
            deck.pop() as PlayingCardModel,
            deck.pop() as PlayingCardModel,
            deck.pop() as PlayingCardModel,
          );
          nextStreet = 'flop';
        } else if (prev.street === 'flop') {
          community.push(deck.pop() as PlayingCardModel);
          nextStreet = 'turn';
        } else if (prev.street === 'turn') {
          community.push(deck.pop() as PlayingCardModel);
          nextStreet = 'river';
        } else {
          return resolveShowdown({ ...prev, pot, players, deck, community }, activeSeats);
        }

        players.forEach((p) => {
          p.streetBet = 0;
          p.acted = false;
          if (!p.folded && !p.allIn && !p.busted) p.lastTag = '';
        });

        const nextState: HoldemState = {
          ...prev,
          street: nextStreet,
          deck,
          community,
          pot,
          currentBet: 0,
          raisesThisStreet: 0,
          players,
          turnSeat: nextActionableIndex(prev.dealerSeat, players),
          banner: {
            'zh-TW':
              nextStreet === 'flop'
                ? '翻牌圈 (Flop) — 亮出 3 張公共牌！'
                : nextStreet === 'turn'
                  ? '轉牌圈 (Turn) — 亮出第 4 張公共牌！'
                  : '河牌圈 (River) — 亮出最後一張公共牌！',
            en:
              nextStreet === 'flop'
                ? 'Flop dealt — 3 community cards revealed!'
                : nextStreet === 'turn'
                  ? 'Turn dealt — 4th community card revealed!'
                  : 'River dealt — Final community card revealed!',
            ja:
              nextStreet === 'flop'
                ? 'フロップ — コミュニティカード3枚公開！'
                : nextStreet === 'turn'
                  ? 'ターン — 4枚目のコミュニティカード公開！'
                  : 'リバー — 最後のコミュニティカード公開！',
          },
        };

        parlorAudio.playCardFlip();
        if (actionable.length <= 1) {
          return resolveShowdown(nextState, activeSeats);
        }
        return nextState;
      });
    },
    [activeSeats],
  );

  // AI decision engine (Host-only when online)
  useEffect(() => {
    if (
      state.street === 'hand_over' ||
      state.street === 'finished' ||
      state.street === 'showdown'
    ) {
      return;
    }
    const seat = activeSeats[state.turnSeat];
    if (!seat || !sync.shouldRunAi(seat.isAi)) return;

    const timer = window.setTimeout(() => {
      const p = state.players[state.turnSeat];
      if (!p || p.folded || p.allIn || p.busted) return;

      const strength = estimateHandStrength(p.hole, state.community);
      const toCall = Math.max(0, state.currentBet - p.streetBet);
      const potOdds = toCall > 0 ? toCall / Math.max(1, state.pot + toCall) : 0;
      const noise = (Math.random() - 0.5) * 0.14;
      const perceived = strength + noise;

      if (toCall === 0) {
        if (perceived > 0.72 && state.raisesThisStreet < 2 && p.chips > 40) {
          applyPokerAction(state.turnSeat, perceived > 0.88 && p.chips >= 100 ? 'raise100' : 'raise40');
        } else {
          applyPokerAction(state.turnSeat, 'check_call');
        }
        return;
      }

      if (perceived < potOdds - 0.08 && toCall > BIG_BLIND * 0.5) {
        applyPokerAction(state.turnSeat, 'fold');
      } else if (perceived > 0.8 && state.raisesThisStreet < 2 && p.chips > toCall + 40) {
        applyPokerAction(state.turnSeat, perceived > 0.92 && p.chips <= toCall + 140 ? 'allin' : 'raise40');
      } else if (perceived < 0.34 && toCall > p.chips * 0.45) {
        applyPokerAction(state.turnSeat, 'fold');
      } else {
        applyPokerAction(state.turnSeat, 'check_call');
      }
    }, 650);

    return () => window.clearTimeout(timer);
  }, [state.street, state.turnSeat, state.players, state.community, state.currentBet, state.pot, state.raisesThisStreet, activeSeats, applyPokerAction]);

  applyActionRef.current = applyPokerAction;

  const dispatchPokerAction = (action: 'fold' | 'check_call' | 'raise40' | 'raise100' | 'allin') => {
    if (!isHumanTurn) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'poker_action', action, seatIndex: sync.mySeatIndex });
      return;
    }
    applyPokerAction(state.turnSeat, action);
  };

  const handleNextHand = () => {
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playUiClick();
      sync.sendGameAction({ kind: 'next_hand' });
      return;
    }
    parlorAudio.playCardFlip();
    setState((prev) =>
      buildHandState(
        prev.handNumber + 1,
        prev.dealerSeat,
        prev.players.map((p) => p.chips),
        activeSeats,
      ),
    );
  };
  nextHandRef.current = () => {
    parlorAudio.playCardFlip();
    setState((prev) =>
      buildHandState(
        prev.handNumber + 1,
        prev.dealerSeat,
        prev.players.map((p) => p.chips),
        activeSeats,
      ),
    );
  };

  // Determine which human seat's cards to show face-up (strictly private per player when online)
  const viewingSeat = useMemo(() => {
    if (sync.isOnline) {
      return Math.min(sync.mySeatIndex, activeSeats.length - 1);
    }
    if (
      state.turnSeat >= 0 &&
      !activeSeats[state.turnSeat]?.isAi &&
      !state.players[state.turnSeat]?.folded
    ) {
      return state.turnSeat;
    }
    const firstHuman = activeSeats.findIndex((s) => !s.isAi);
    return firstHuman >= 0 ? firstHuman : 0;
  }, [activeSeats, state.turnSeat, state.players, sync.isOnline, sync.mySeatIndex]);

  const isHumanTurn =
    state.turnSeat >= 0 &&
    sync.canControlSeat(state.turnSeat, activeSeats[state.turnSeat]?.isAi ?? true) &&
    state.street !== 'hand_over' &&
    state.street !== 'finished';

  const activePlayer = state.players[state.turnSeat];
  const toCall = activePlayer ? Math.max(0, state.currentBet - activePlayer.streetBet) : 0;
  const showAllHoles = state.street === 'hand_over' || state.street === 'finished';

  const viewingEval = useMemo(() => {
    const p = state.players[viewingSeat];
    if (!p || p.hole.length < 2 || state.community.length < 3) return null;
    return evaluateHoldemHand([...p.hole, ...state.community]);
  }, [state.players, state.community, viewingSeat]);

  const opponents = activeSeats.filter((_, idx) => idx !== viewingSeat);

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Top Status Bar */}
      <div className="pc-status-bar">
        <span>{pick(state.banner)}</span>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }} className="pc-tabular">
          <span style={{ color: '#fae3aa' }}>
            {pick({ 'zh-TW': '手數', en: 'Hand', ja: 'ハンド' })} {state.handNumber}/{MAX_HANDS}
          </span>
          <span
            style={{
              padding: '2px 10px',
              borderRadius: 999,
              background: 'rgba(250, 227, 170, 0.2)',
              border: '1px solid rgba(250, 227, 170, 0.5)',
              color: '#fde047',
            }}
          >
            🪙 POT {state.pot}
          </span>
        </div>
      </div>

      {/* Opponents Row */}
      <div
        className="pc-seats-grid-3"
        style={{
          width: '100%',
          maxWidth: 940,
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: 10,
        }}
      >
        {opponents.map((seat) => {
          const idx = seat.seatIndex;
          const p = state.players[idx];
          const isTurn = state.turnSeat === idx && !showAllHoles;
          const isWinner = state.winners.includes(idx);
          const revealCards = showAllHoles && !p.folded && !p.busted;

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
                opacity: p.folded || p.busted ? 0.55 : 1,
                borderColor: isWinner ? '#fde047' : isTurn ? '#fae3aa' : undefined,
              }}
            >
              <AvatarBadge
                avatarId={seat.avatarId}
                size="sm"
                active={isTurn || isWinner}
                isAi={seat.isAi}
                mood={isWinner ? 'happy' : p.allIn ? 'smug' : p.folded ? 'sweat' : 'neutral'}
                label={`${seat.name}${state.dealerSeat === idx ? ' Ⓓ' : ''}`}
                sublabel={`🪙 ${p.chips}${p.lastTag ? ` · ${p.lastTag}` : ''}`}
              />
              <div style={{ display: 'flex', gap: 6, minHeight: 76, alignItems: 'center' }}>
                {p.hole.length > 0 ? (
                  p.hole.map((card) => (
                    <PlayingCard key={card.id} card={card} faceDown={!revealCards} size="sm" />
                  ))
                ) : (
                  <span style={{ fontSize: '0.75rem', color: 'rgba(248,242,230,0.45)' }}>
                    {pick({ 'zh-TW': '已出局', en: 'Busted', ja: '敗退' })}
                  </span>
                )}
              </div>
              {revealCards && p.evalResult && (
                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#fae3aa' }}>
                  {pick(p.evalResult.name)}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Community Board */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 680,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
          backgroundColor: '#0a483a',
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, rgba(18, 98, 78, 0.32) 0%, rgba(6, 26, 22, 0.68) 100%), var(--pc-tex-billiards-felt)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.38)',
          boxShadow:
            '0 16px 38px rgba(0, 0, 0, 0.65), 0 0 22px rgba(0, 245, 255, 0.16), inset 0 0 26px rgba(0, 0, 0, 0.46)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: '0.82rem', fontWeight: 800 }}>
          <span style={{ color: '#fae3aa' }}>
            {pick({ 'zh-TW': '公共牌 COMMUNITY', en: 'COMMUNITY BOARD', ja: 'コミュニティカード' })}
          </span>
          <span className="pc-tabular" style={{ color: '#fde047' }}>
            POT: {state.pot}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', minHeight: 98 }}>
          {Array.from({ length: 5 }).map((_, i) => {
            const card = state.community[i];
            return card ? (
              <PlayingCard key={card.id} card={card} size="md" />
            ) : (
              <div
                key={`slot-${i}`}
                className="pc-card-slot-md"
                style={{
                  borderRadius: 9,
                  border: '1.5px dashed rgba(226, 194, 125, 0.35)',
                  background: 'rgba(6, 18, 20, 0.45)',
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Bottom Human Seat + Controls */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 820,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          borderColor: state.winners.includes(viewingSeat)
            ? '#fde047'
            : isHumanTurn
              ? '#fae3aa'
              : undefined,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AvatarBadge
              avatarId={activeSeats[viewingSeat]?.avatarId ?? 'gemini'}
              size="md"
              active={isHumanTurn}
              isAi={activeSeats[viewingSeat]?.isAi}
              label={`${activeSeats[viewingSeat]?.name}${state.dealerSeat === viewingSeat ? ' Ⓓ' : ''}`}
              sublabel={`🪙 ${state.players[viewingSeat]?.chips ?? 0}${
                state.players[viewingSeat]?.streetBet
                  ? ` · Bet ${state.players[viewingSeat].streetBet}`
                  : ''
              }`}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              {(state.players[viewingSeat]?.hole ?? []).map((card) => (
                <PlayingCard key={card.id} card={card} size="md" />
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
            {viewingEval && (
              <span
                style={{
                  padding: '3px 10px',
                  borderRadius: 999,
                  background: 'rgba(56, 189, 248, 0.16)',
                  border: '1px solid rgba(56, 189, 248, 0.5)',
                  color: '#bae6fd',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                }}
              >
                {pick({ 'zh-TW': '目前牌型：', en: 'Hand: ', ja: '現在の役：' })}
                {pick(viewingEval.name)}
              </span>
            )}
            {state.players[viewingSeat]?.lastTag && (
              <span className="pc-tabular" style={{ fontSize: '0.76rem', color: '#fae3aa' }}>
                {state.players[viewingSeat].lastTag}
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          {state.street === 'hand_over' ? (
            <button type="button" className="pc-btn pc-btn--gold" onClick={handleNextHand}>
              ▶ {pick({ 'zh-TW': `發第 ${state.handNumber + 1} 手牌`, en: `Deal Hand ${state.handNumber + 1}`, ja: `第 ${state.handNumber + 1} ハンドへ` })}
            </button>
          ) : state.street === 'finished' ? (
            <span style={{ color: '#fae3aa', fontWeight: 800 }}>
              🏆 {pick({ 'zh-TW': '錦標賽已分出勝負！', en: 'Championship Complete!', ja: '決着！' })}
            </span>
          ) : (
            <>
              <button
                type="button"
                className="pc-btn pc-btn--danger"
                disabled={!isHumanTurn}
                onClick={() => dispatchPokerAction('fold')}
              >
                {pick({ 'zh-TW': '棄牌 Fold', en: 'Fold', ja: 'フォールド' })}
              </button>
              <button
                type="button"
                className="pc-btn pc-btn--gold"
                disabled={!isHumanTurn}
                onClick={() => dispatchPokerAction('check_call')}
              >
                {toCall === 0
                  ? pick({ 'zh-TW': '過牌 Check', en: 'Check', ja: 'チェック' })
                  : `${pick({ 'zh-TW': '跟注 Call', en: 'Call', ja: 'コール' })} ${Math.min(toCall, activePlayer?.chips ?? 0)}`}
              </button>
              <button
                type="button"
                className="pc-btn"
                disabled={!isHumanTurn || !activePlayer || activePlayer.chips <= toCall}
                onClick={() => dispatchPokerAction('raise40')}
              >
                {pick({ 'zh-TW': '加注 +40', en: 'Raise +40', ja: 'レイズ +40' })}
              </button>
              <button
                type="button"
                className="pc-btn"
                disabled={!isHumanTurn || !activePlayer || activePlayer.chips <= toCall + 40}
                onClick={() => dispatchPokerAction('raise100')}
              >
                {pick({ 'zh-TW': '加注 +100', en: 'Raise +100', ja: 'レイズ +100' })}
              </button>
              <button
                type="button"
                className="pc-btn pc-btn--active"
                disabled={!isHumanTurn || !activePlayer || activePlayer.chips <= 0}
                onClick={() => dispatchPokerAction('allin')}
              >
                🔥 ALL-IN ({activePlayer?.chips ?? 0})
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
