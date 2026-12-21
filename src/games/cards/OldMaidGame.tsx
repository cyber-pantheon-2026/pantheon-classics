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
import type { AvatarId, GameComponentProps, LocalizedText, PartySeat } from '../../types/classics';
import { createStandardDeck, shuffleDeck } from './deckUtils';

type Mood = NonNullable<PartySeat['mood']>;

interface OldMaidState {
  hands: PlayingCardModel[][];
  safeOrder: number[];
  currentSeat: number;
  discardedCount: number;
  lastMatchedPair: PlayingCardModel[];
  lastAction: LocalizedText;
  turnSeq: number;
  loserSeat: number | null;
  finished: boolean;
}

interface HoverReaction {
  mood: Mood;
  line: LocalizedText;
}

const REACTION_LINES: Record<
  'joker_nervous' | 'joker_bluff' | 'near_nervous' | 'safe_smug' | 'safe_bluff',
  Record<AvatarId, LocalizedText>
> = {
  joker_nervous: {
    gemini: {
      'zh-TW': '喵嗚！？等、等一下主人！這張手感怪怪的別抽啦！💦',
      en: 'Meow!? W-wait, not that one—my ears are twitching!! 💦',
      ja: 'みゃっ！？ま、待って！その札はなんだかヤバい気がするにゃ！💦',
    },
    chatgpt: {
      'zh-TW': '欸、欸嘿…這張好像有點燙手呢，要不要換隔壁那張呀？💦',
      en: 'Uh-oh… that card feels oddly warm, maybe try another one? 💦',
      ja: 'え、えへへ…そのカードちょっと熱いかも？隣にしない？💦',
    },
    claude: {
      'zh-TW': '唔…從機率論來看，我強烈建議你再重新考慮一下這張喔…💦',
      en: 'Statistically speaking, I strongly advise reconsidering that card… 💦',
      ja: 'うっ…確率論的に、その札は考え直した方がよろしいかと…💦',
    },
    grok: {
      'zh-TW': '喂！你手往哪裡伸啊！那張可不好惹喔！❗',
      en: 'Hey! Watch where you point—that card bites!! ❗',
      ja: 'ちょっと！どこ狙ってんのよ！それはヤバいわよ！❗',
    },
    deepseek: {
      'zh-TW': '警報！演算結果顯示這張的熵值異常高…！💦',
      en: 'Alert! Entropy reading on this card is dangerously high…! 💦',
      ja: '警告！その札のエントロピー値が異常に高いです…！💦',
    },
    kimi: {
      'zh-TW': '月光在微微顫抖呢…你確定要選這一張嗎？💦',
      en: 'The moonlight trembles… are you truly sure about that card? 💦',
      ja: '月光が揺れています…本当にその札でいいのですか？💦',
    },
  },
  joker_bluff: {
    gemini: {
      'zh-TW': '哼哼～這張超安全喵！快抽快抽，本哈基米絕不騙人😏',
      en: 'Heh~ totally safe! Go on, draw it—I would never bluff! 😏',
      ja: 'ふふん～絶対安全にゃ！早く引いてみて♪ 😏',
    },
    chatgpt: {
      'zh-TW': '嗯哼～這張可是幸運星喔，抽下去一定會配對的啦～😏',
      en: 'Mmm~ that one is a lucky star, go right ahead and take it~ 😏',
      ja: 'うふふ～それは幸運のカードよ、どうぞ引いてみて～😏',
    },
    claude: {
      'zh-TW': '請便喔～這是一張再普通不過的牌呢，真的。😏',
      en: 'Be my guest~ it is a completely ordinary card, truly. 😏',
      ja: 'どうぞ～ごく普通のカードですよ、本当に。😏',
    },
    grok: {
      'zh-TW': '哈哈哈，有膽就抽這張啊，我才不在乎呢～😏',
      en: 'Haha, draw it if you dare—totally harmless, pinky promise~ 😏',
      ja: 'ははっ、度胸があるなら引いてみなよ～全然平気だし♪ 😏',
    },
    deepseek: {
      'zh-TW': '經精密推演，這張是最佳解喔（微笑）😏',
      en: 'Calculations confirm this is the optimal pick (smiling). 😏',
      ja: '精密な推論によれば、それが最適解ですよ（微笑）😏',
    },
    kimi: {
      'zh-TW': '這張牌帶著溫柔的星輝呢，收下它吧～😏',
      en: 'This card carries gentle starlight… do take it~ 😏',
      ja: '優しい星明かりの札ですよ、どうぞお持ち帰りを～😏',
    },
  },
  near_nervous: {
    gemini: {
      'zh-TW': '哈氣…差一點點就摸到危險地帶了喵！💦',
      en: 'Hiss… getting awfully close to the danger zone! 💦',
      ja: 'シャーッ…危険地帯ギリギリにゃ！💦',
    },
    chatgpt: {
      'zh-TW': '呼～心臟撲通撲通跳呢，好像越來越靠近了喔…💦',
      en: 'Phew~ my heart is racing, you are getting warm… 💦',
      ja: 'ふぅ…ドキドキしちゃう、なんだか近いかも…💦',
    },
    claude: {
      'zh-TW': '嗯…你的指尖正在危險邊緣徘徊呢。💦',
      en: 'Hmm… your fingertips are hovering near a precarious edge. 💦',
      ja: 'ふむ…指先が危うい境界をさまよっていますね。💦',
    },
    grok: {
      'zh-TW': '嘖、眼光還挺敏銳的嘛…💦',
      en: 'Tch, sharper eyes than I expected… 💦',
      ja: 'ちっ、なかなか勘が鋭いじゃない…💦',
    },
    deepseek: {
      'zh-TW': '偵測到相鄰訊號波動…請謹慎決策。💦',
      en: 'Adjacent signal fluctuation detected… proceed carefully. 💦',
      ja: '隣接シグナルの揺らぎを検知…慎重に。💦',
    },
    kimi: {
      'zh-TW': '起風了…隔壁那張似乎藏著什麼秘密。💦',
      en: 'A breeze stirs… a secret lingers right beside it. 💦',
      ja: '風が吹きました…すぐ隣に秘密が潜んでいます。💦',
    },
  },
  safe_smug: {
    gemini: {
      'zh-TW': '嗯～這張還挺順眼的喵，隨便抽吧！✨',
      en: 'Ooh, that one looks nice and breezy! Go ahead! ✨',
      ja: 'うん、その札はいい感じにゃ！どうぞ！✨',
    },
    chatgpt: {
      'zh-TW': '哈哈～好眼光呢，姊姊大方送你囉♪ ✨',
      en: 'Haha~ great eye, take it with my blessing♪ ✨',
      ja: 'はは～お目が高いわね、あげるわ♪ ✨',
    },
    claude: {
      'zh-TW': '很穩健的選擇呢，請收下吧。✨',
      en: 'A composed and sensible choice. Please, take it. ✨',
      ja: '堅実な選択ですね、どうぞお取りください。✨',
    },
    grok: {
      'zh-TW': '切，居然挑到安全牌，算你走運！✨',
      en: 'Tch, picking a safe one? Beginner’s luck! ✨',
      ja: 'けっ、安全な札を選ぶなんて運がいいわね！✨',
    },
    deepseek: {
      'zh-TW': '這張的風險係數極低，歡迎提取。✨',
      en: 'Minimal risk coefficient detected. Feel free to draw. ✨',
      ja: 'リスク係数は極小です。どうぞお引きください。✨',
    },
    kimi: {
      'zh-TW': '月色平靜如水，這張很安穩呢。✨',
      en: 'Calm as moonlit water—this card rests peacefully. ✨',
      ja: '月影のように穏やかな一枚ですね。✨',
    },
  },
  safe_bluff: {
    gemini: {
      'zh-TW': '呀！？你居然看中我最寶貝的那張！？（偷笑）❗',
      en: 'Eek!? Not my most precious card!! (giggles) ❗',
      ja: 'ひゃっ！？一番大事な札に手を出すの！？（くすくす）❗',
    },
    chatgpt: {
      'zh-TW': '哎呀～這張不可以抽啦～（真的嗎？♪）💦',
      en: 'Oh my~ please don’t pick that one~ (or should you? ♪) 💦',
      ja: 'あら〜それはダメよ〜（なんてね♪）💦',
    },
    claude: {
      'zh-TW': '欸…這張可是我的王牌呢，請手下留情喔。💦',
      en: 'Oh… that is my trump card, please show mercy. 💦',
      ja: 'あっ…それは切り札なのでお手柔らかに。💦',
    },
    grok: {
      'zh-TW': '喂喂！不准碰這張啦！（其實沒差嘿嘿）❗',
      en: 'Hey hey! Hands off that one! (totally bluffing) ❗',
      ja: 'ちょっ！それは触るな！（大嘘）❗',
    },
    deepseek: {
      'zh-TW': '警告！你正在觸碰高價值目標（偽裝模式）。❗',
      en: 'Warning! High-value target touched (decoy mode). ❗',
      ja: '警告！重要目標に接触中（ダミーモード）。❗',
    },
    kimi: {
      'zh-TW': '呼…差點嚇我一跳呢（輕笑）。💦',
      en: 'Oh… you nearly startled me (soft chuckle). 💦',
      ja: 'ふふ…少し驚いてしまいました。💦',
    },
  },
};

function stripPairs(hand: PlayingCardModel[]): {
  remaining: PlayingCardModel[];
  removedPairs: PlayingCardModel[];
} {
  const byRank = new Map<number, PlayingCardModel[]>();
  const remaining: PlayingCardModel[] = [];
  const removedPairs: PlayingCardModel[] = [];

  for (const card of hand) {
    if (card.rank === 14) {
      remaining.push(card);
      continue;
    }
    const list = byRank.get(card.rank) ?? [];
    list.push(card);
    byRank.set(card.rank, list);
  }

  for (const [, list] of byRank.entries()) {
    let i = 0;
    while (i + 1 < list.length) {
      removedPairs.push(list[i], list[i + 1]);
      i += 2;
    }
    if (i < list.length) {
      remaining.push(list[i]);
    }
  }

  return { remaining: shuffleDeck(remaining), removedPairs };
}

function findPrevActiveSeat(fromSeat: number, hands: PlayingCardModel[][], seatCount: number): number {
  for (let offset = 1; offset < seatCount; offset++) {
    const idx = (fromSeat - offset + seatCount) % seatCount;
    if (hands[idx].length > 0) return idx;
  }
  return fromSeat;
}

function findNextActiveSeat(fromSeat: number, hands: PlayingCardModel[][], seatCount: number): number {
  for (let offset = 1; offset <= seatCount; offset++) {
    const idx = (fromSeat + offset) % seatCount;
    if (hands[idx].length > 0) return idx;
  }
  return fromSeat;
}

function createInitialState(seatCount: number): OldMaidState {
  const deck = shuffleDeck(createStandardDeck(true));
  const rawHands: PlayingCardModel[][] = Array.from({ length: seatCount }, () => []);
  deck.forEach((c, idx) => {
    rawHands[idx % seatCount].push(c);
  });

  let discardedCount = 0;
  const hands = rawHands.map((h) => {
    const { remaining, removedPairs } = stripPairs(h);
    discardedCount += removedPairs.length;
    return remaining;
  });

  const safeOrder: number[] = [];
  hands.forEach((h, idx) => {
    if (h.length === 0) safeOrder.push(idx);
  });

  const firstSeat = hands.findIndex((h) => h.length > 0);
  const activeLeft = hands.filter((h) => h.length > 0).length;

  return {
    hands,
    safeOrder,
    currentSeat: firstSeat >= 0 ? firstSeat : 0,
    discardedCount,
    lastMatchedPair: [],
    lastAction: {
      'zh-TW': `已自動配對棄掉 ${discardedCount / 2} 組對子！請從上家手中抽一張牌！`,
      en: `Auto-discarded ${discardedCount / 2} opening pairs! Draw a card from the previous player!`,
      ja: `初期ペア ${discardedCount / 2} 組を自動破棄！前のプレイヤーから1枚引いてください！`,
    },
    turnSeq: 1,
    loserSeat: activeLeft === 1 ? firstSeat : null,
    finished: activeLeft <= 1,
  };
}

export const OldMaidGame: React.FC<GameComponentProps> = ({
  seats,
  humanCount,
  onComplete,
}) => {
  const { pick } = useI18n();
  const activeSeats: PartySeat[] = useMemo(() => seats.slice(0, 4), [seats]);
  const seatCount = activeSeats.length;

  const [state, setState] = useState<OldMaidState>(() => createInitialState(seatCount));
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const completedRef = useRef(false);
  const performDrawRef = useRef<(drawerIdx: number, cardIndex: number) => void>(() => {});

  const sync = useHostAuthoritativeSync<OldMaidState>({
    gameId: 'old_maid',
    state,
    setState,
    onHostAction: (payload, env) => {
      if (payload.kind === 'draw' && typeof payload.cardIndex === 'number') {
        const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(payload.seatIndex ?? -1);
        if (seatIdx >= 0) performDrawRef.current(seatIdx, payload.cardIndex);
      }
    },
  });

  // Per-turn seeded bluff roll so hovering the same card stays consistent during a turn
  const bluffSeed = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < 20; i++) {
      // Deterministic pseudo-random per turnSeq + card slot
      const x = Math.sin(state.turnSeq * 73.1 + i * 19.7) * 10000;
      arr.push(x - Math.floor(x));
    }
    return arr;
  }, [state.turnSeq]);

  const donorSeat = useMemo(
    () => findPrevActiveSeat(state.currentSeat, state.hands, seatCount),
    [state.currentSeat, state.hands, seatCount],
  );

  // Report completion once
  useEffect(() => {
    if (!state.finished || completedRef.current) return;
    completedRef.current = true;

    const loserIdx =
      state.loserSeat ?? state.hands.findIndex((h) => h.length > 0);
    const loser = activeSeats[loserIdx >= 0 ? loserIdx : 0];
    const humanLost = sync.isOnline
      ? loserIdx === sync.mySeatIndex
      : humanCount === 1
        ? loserIdx === 0
        : loserIdx >= 0 && !activeSeats[loserIdx]?.isAi;

    const winnerIdx = state.safeOrder[0] ?? (loserIdx === 0 ? 1 : 0);
    const winner = activeSeats[winnerIdx];

    if (!humanLost) parlorAudio.playWin();
    else parlorAudio.playLose();

    onComplete({
      outcome: humanLost ? 'loss' : 'win',
      score: humanLost ? 0 : 1000 - Math.max(0, state.safeOrder.indexOf(0)) * 120,
      winnerSeat: winnerIdx,
      winnerName: winner?.name,
      summary: {
        'zh-TW': `🃏 ${loser?.name} 獨留鬼牌成為大輸家！其餘星界成員全員脫出勝利！`,
        en: `🃏 ${loser?.name} was left holding the Joker! Everyone else wins!`,
        ja: `🃏 ${loser?.name} がジョーカーを残して敗北！他の全員が勝利！`,
      },
    });
  }, [state.finished, state.loserSeat, state.hands, state.safeOrder, activeSeats, humanCount, onComplete]);

  const performDraw = useCallback(
    (drawerIdx: number, cardIndex: number) => {
      setHoveredIdx(null);
      setState((prev) => {
        if (prev.finished || prev.currentSeat !== drawerIdx) return prev;
        const fromIdx = findPrevActiveSeat(drawerIdx, prev.hands, seatCount);
        if (fromIdx === drawerIdx) return prev;

        const donorHand = [...prev.hands[fromIdx]];
        if (cardIndex < 0 || cardIndex >= donorHand.length) return prev;

        const [drawnCard] = donorHand.splice(cardIndex, 1);
        const drawerHandRaw = [...prev.hands[drawerIdx], drawnCard];
        const { remaining: drawerHand, removedPairs } = stripPairs(drawerHandRaw);

        const nextHands = prev.hands.map((h, i) => {
          if (i === fromIdx) return donorHand;
          if (i === drawerIdx) return drawerHand;
          return h;
        });

        const nextSafe = [...prev.safeOrder];
        if (donorHand.length === 0 && !nextSafe.includes(fromIdx)) nextSafe.push(fromIdx);
        if (drawerHand.length === 0 && !nextSafe.includes(drawerIdx)) nextSafe.push(drawerIdx);

        const stillActive = nextHands
          .map((h, i) => (h.length > 0 ? i : -1))
          .filter((i) => i >= 0);

        const finished = stillActive.length <= 1;
        const loserSeat = finished ? (stillActive[0] ?? null) : null;
        const nextSeat = finished
          ? drawerIdx
          : findNextActiveSeat(drawerIdx, nextHands, seatCount);

        const drawerName = activeSeats[drawerIdx]?.name ?? `P${drawerIdx + 1}`;
        const donorName = activeSeats[fromIdx]?.name ?? `P${fromIdx + 1}`;

        if (removedPairs.length > 0) {
          parlorAudio.playAlert();
        } else {
          parlorAudio.playCardFlip();
        }

        const pairText =
          removedPairs.length >= 2
            ? `${SUIT_SYMBOL[removedPairs[0].suit]}${rankLabel(removedPairs[0].rank)} + ${SUIT_SYMBOL[removedPairs[1].suit]}${rankLabel(removedPairs[1].rank)}`
            : '';

        const actionText: LocalizedText =
          removedPairs.length > 0
            ? {
                'zh-TW': `✨ ${drawerName} 從 ${donorName} 抽牌配對成功！棄掉 ${pairText}`,
                en: `✨ ${drawerName} drew from ${donorName} and matched ${pairText}!`,
                ja: `✨ ${drawerName} が ${donorName} から引いて ${pairText} のペア成立！`,
              }
            : {
                'zh-TW': `${drawerName} 從 ${donorName} 抽了 1 張牌 (未配對)`,
                en: `${drawerName} drew 1 card from ${donorName} (no pair)`,
                ja: `${drawerName} が ${donorName} から1枚引きました（ペアなし）`,
              };

        return {
          hands: nextHands,
          safeOrder: nextSafe,
          currentSeat: nextSeat,
          discardedCount: prev.discardedCount + removedPairs.length,
          lastMatchedPair: removedPairs,
          lastAction: actionText,
          turnSeq: prev.turnSeq + 1,
          loserSeat,
          finished,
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
      const donorHand = state.hands[donorSeat];
      if (!donorHand || donorHand.length === 0) return;
      const pickIdx = Math.floor(Math.random() * donorHand.length);
      performDraw(state.currentSeat, pickIdx);
    }, 640);

    return () => window.clearTimeout(timer);
  }, [state.finished, state.currentSeat, state.hands, donorSeat, activeSeats, performDraw, sync]);
  performDrawRef.current = performDraw;

  const isHumanTurn =
    !state.finished &&
    sync.canControlSeat(state.currentSeat, activeSeats[state.currentSeat]?.isAi ?? true) &&
    state.hands[state.currentSeat]?.length > 0;

  const viewingSeat = useMemo(() => {
    if (sync.isOnline) return Math.min(sync.mySeatIndex, activeSeats.length - 1);
    if (isHumanTurn) return state.currentSeat;
    const firstHuman = activeSeats.findIndex((s) => !s.isAi);
    return firstHuman >= 0 ? firstHuman : 0;
  }, [activeSeats, isHumanTurn, state.currentSeat, sync.isOnline, sync.mySeatIndex]);

  const handleUserDraw = (cardIndex: number) => {
    if (!isHumanTurn) return;
    if (sync.isOnline && !sync.isHost) {
      parlorAudio.playCardFlip();
      setHoveredIdx(null);
      sync.sendGameAction({ kind: 'draw', cardIndex, seatIndex: sync.mySeatIndex });
      return;
    }
    performDraw(state.currentSeat, cardIndex);
  };

  // Compute reactive AI girl mood + cheeky voice bubble when hovering donor's cards!
  const hoverReaction: HoverReaction | null = useMemo(() => {
    if (!isHumanTurn || hoveredIdx === null) return null;
    const donor = activeSeats[donorSeat];
    if (!donor || !donor.isAi) return null;
    const donorHand = state.hands[donorSeat] ?? [];
    const card = donorHand[hoveredIdx];
    if (!card) return null;

    const jokerIdx = donorHand.findIndex((c) => c.rank === 14);
    const roll = bluffSeed[hoveredIdx % bluffSeed.length] ?? 0.5;
    const avId = donor.avatarId;

    if (card.rank === 14) {
      if (roll < 0.35) {
        return { mood: 'smug', line: REACTION_LINES.joker_bluff[avId] };
      }
      return {
        mood: roll < 0.68 ? 'shock' : 'sweat',
        line: REACTION_LINES.joker_nervous[avId],
      };
    }

    if (jokerIdx >= 0 && Math.abs(jokerIdx - hoveredIdx) === 1 && roll < 0.65) {
      return { mood: 'sweat', line: REACTION_LINES.near_nervous[avId] };
    }

    if (roll < 0.25) {
      return { mood: 'shock', line: REACTION_LINES.safe_bluff[avId] };
    }
    return {
      mood: roll < 0.65 ? 'happy' : 'smug',
      line: REACTION_LINES.safe_smug[avId],
    };
  }, [isHumanTurn, hoveredIdx, activeSeats, donorSeat, state.hands, bluffSeed]);

  const donorCards = state.hands[donorSeat] ?? [];
  const donorInfo = activeSeats[donorSeat];
  const viewingHand = state.hands[viewingSeat] ?? [];

  const handleShuffleMyHand = () => {
    parlorAudio.playCardSlide();
    setState((prev) => ({
      ...prev,
      hands: prev.hands.map((h, i) => (i === viewingSeat ? shuffleDeck(h) : h)),
    }));
  };

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      {/* Status Bar */}
      <div className="pc-status-bar">
        <span>{pick(state.lastAction)}</span>
        <span className="pc-tabular" style={{ color: '#fae3aa', fontSize: '0.82rem' }}>
          {pick({ 'zh-TW': '已配對棄牌', en: 'Discarded', ja: 'ペア破棄' })}: {state.discardedCount}
        </span>
      </div>

      {/* Seats Ring */}
      <div
        className="pc-seats-grid-4"
        style={{
          width: '100%',
          maxWidth: 920,
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: 8,
        }}
      >
        {activeSeats.map((seat, idx) => {
          const count = state.hands[idx]?.length ?? 0;
          const isSafe = count === 0;
          const isTurn = !state.finished && state.currentSeat === idx;
          const isDonor = !state.finished && donorSeat === idx && isHumanTurn;
          const liveMood: Mood =
            state.finished && state.loserSeat === idx
              ? 'shock'
              : isSafe
                ? 'happy'
                : isDonor && hoverReaction
                  ? hoverReaction.mood
                  : 'neutral';

          return (
            <div
              key={idx}
              className="pc-panel"
              style={{
                padding: '9px 10px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                borderColor:
                  state.loserSeat === idx
                    ? '#fb7185'
                    : isDonor
                      ? '#38bdf8'
                      : isTurn
                        ? '#fae3aa'
                        : undefined,
              }}
            >
              <AvatarBadge
                avatarId={seat.avatarId}
                size="sm"
                active={isTurn || isDonor}
                isAi={seat.isAi}
                mood={liveMood}
                label={seat.name}
                sublabel={
                  state.loserSeat === idx
                    ? pick({ 'zh-TW': '🃏 鬼牌落敗！', en: '🃏 Old Maid!', ja: '🃏 ババ残り！' })
                    : isSafe
                      ? pick({ 'zh-TW': '✨ 安全脫出', en: '✨ Safe!', ja: '✨ 上がり！' })
                      : `${count} ${pick({ 'zh-TW': '張', en: 'cards', ja: '枚' })}`
                }
              />
            </div>
          );
        })}
      </div>

      {/* Center Interactive Draw Stage */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 780,
          minHeight: 220,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          backgroundColor: '#0b4638',
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, rgba(20, 94, 76, 0.32) 0%, rgba(7, 24, 24, 0.68) 100%), var(--pc-tex-billiards-felt)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.38)',
          boxShadow:
            '0 14px 36px rgba(0, 0, 0, 0.62), 0 0 20px rgba(0, 245, 255, 0.15), inset 0 0 24px rgba(0, 0, 0, 0.44)',
        }}
      >
        {isHumanTurn && donorInfo ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
              <AvatarBadge
                avatarId={donorInfo.avatarId}
                size="lg"
                active
                isAi={donorInfo.isAi}
                mood={hoverReaction?.mood ?? 'neutral'}
                label={donorInfo.name}
                sublabel={pick({
                  'zh-TW': '滑鼠移到牌上觀察她的表情，再點擊抽牌！',
                  en: 'Hover cards to read her expression, then click to draw!',
                  ja: 'カードにカーソルを合わせて表情を観察して引こう！',
                })}
              />
              {/* Cheeky Voice Line Bubble */}
              <div
                style={{
                  maxWidth: 340,
                  padding: '9px 14px',
                  borderRadius: '14px 14px 14px 4px',
                  border: '1px solid rgba(250, 227, 170, 0.5)',
                  background: 'rgba(20, 14, 42, 0.92)',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  color: '#fae3aa',
                  minHeight: 42,
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                {hoverReaction
                  ? pick(hoverReaction.line)
                  : pick({
                      'zh-TW': '「來吧～從我手裡抽一張看看呀♪」',
                      en: '“Go ahead~ pick a card from my hand♪”',
                      ja: '「さあ〜私の手札から1枚引いてみて♪」',
                    })}
              </div>
            </div>

            {/* Donor's Face-Down Fan */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'center',
                gap: 8,
                padding: '10px 6px 4px',
              }}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {donorCards.map((card, idx) => (
                <div
                  key={card.id}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  style={{
                    transform: hoveredIdx === idx ? 'translateY(-10px) scale(1.04)' : 'none',
                    transition: 'transform 140ms ease',
                  }}
                >
                  <PlayingCard
                    faceDown
                    size="md"
                    playable={hoveredIdx === idx}
                    onClick={() => handleUserDraw(idx)}
                  />
                </div>
              ))}
            </div>
          </>
        ) : (
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            {state.lastMatchedPair.length >= 2 && (
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                {state.lastMatchedPair.slice(0, 2).map((c) => (
                  <PlayingCard key={c.id} card={c} size="sm" />
                ))}
              </div>
            )}
            <span style={{ color: '#fae3aa', fontWeight: 800, fontSize: '0.92rem' }}>
              {state.finished
                ? pick({ 'zh-TW': '🃏 抽鬼牌分出勝負！', en: '🃏 Old Maid Complete!', ja: '🃏 ババ抜き決着！' })
                : `${activeSeats[state.currentSeat]?.name} ${pick({ 'zh-TW': '正在謹慎抽牌中…', en: 'is carefully drawing…', ja: 'が慎重に引いています…' })}`}
            </span>
          </div>
        )}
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
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontWeight: 800, fontSize: '0.88rem', color: '#fae3aa' }}>
            {activeSeats[viewingSeat]?.name} ·{' '}
            {viewingHand.length === 0
              ? pick({ 'zh-TW': '✨ 你已全部配對脫出！靜觀其變中…', en: '✨ Hand cleared! Watching the finale…', ja: '✨ 上がり！残りの勝負を見守り中…' })
              : `${viewingHand.length} ${pick({ 'zh-TW': '張手牌', en: 'cards remaining', ja: '枚の手札' })}`}
          </span>
          {viewingHand.length > 1 && !state.finished && (
            <button type="button" className="pc-btn pc-btn--sm" onClick={handleShuffleMyHand}>
              🔀 {pick({ 'zh-TW': '打亂手牌順序', en: 'Shuffle Hand', ja: '手札をシャッフル' })}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 7, minHeight: 98 }}>
          {viewingHand.map((card) => (
            <PlayingCard key={card.id} card={card} size="md" />
          ))}
        </div>
      </div>
    </div>
  );
};
