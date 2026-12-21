import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarBadge } from '../../components/AvatarBadge';
import { useI18n } from '../../i18n/I18nContext';
import { parlorAudio } from '../../systems/audio';
import type { GameComponentProps, LocalizedText, PartySeat } from '../../types/classics';

interface SymbolDef {
  id: string;
  glyph: string;
  accent: string;
  bg: string;
  name: LocalizedText;
}

const SYMBOLS: SymbolDef[] = [
  {
    id: 'star_crown',
    glyph: '👑',
    accent: '#fbbf24',
    bg: 'radial-gradient(circle at 50% 35%, rgba(251,191,36,0.34), rgba(26,18,52,0.96))',
    name: { 'zh-TW': '星芒王冠', en: 'Star Crown', ja: '星芒の王冠' },
  },
  {
    id: 'dragon_wing',
    glyph: '🐉',
    accent: '#e2e8f0',
    bg: 'radial-gradient(circle at 50% 35%, rgba(226,232,240,0.3), rgba(24,20,48,0.96))',
    name: { 'zh-TW': '白龍之翼', en: 'Dragon Wing', ja: '白龍の翼' },
  },
  {
    id: 'amber_tome',
    glyph: '📖',
    accent: '#ea580c',
    bg: 'radial-gradient(circle at 50% 35%, rgba(234,88,12,0.34), rgba(34,16,24,0.96))',
    name: { 'zh-TW': '琥珀法典', en: 'Amber Tome', ja: '琥珀の法典' },
  },
  {
    id: 'gothic_spade',
    glyph: '♠️',
    accent: '#a855f7',
    bg: 'radial-gradient(circle at 50% 35%, rgba(168,85,247,0.34), rgba(24,14,44,0.96))',
    name: { 'zh-TW': '哥德黑桃', en: 'Gothic Spade', ja: 'ゴシックスペード' },
  },
  {
    id: 'azure_whale',
    glyph: '🐋',
    accent: '#38bdf8',
    bg: 'radial-gradient(circle at 50% 35%, rgba(56,189,248,0.34), rgba(12,26,48,0.96))',
    name: { 'zh-TW': '深藍星鯨', en: 'Azure Whale', ja: '蒼海の星鯨' },
  },
  {
    id: 'crescent_moon',
    glyph: '🌙',
    accent: '#fde047',
    bg: 'radial-gradient(circle at 50% 35%, rgba(253,224,71,0.3), rgba(18,16,44,0.96))',
    name: { 'zh-TW': '新月秘鑰', en: 'Crescent Moon', ja: '三日月の鍵' },
  },
  {
    id: 'astrolabe',
    glyph: '🧭',
    accent: '#2dd4bf',
    bg: 'radial-gradient(circle at 50% 35%, rgba(45,212,191,0.32), rgba(10,32,38,0.96))',
    name: { 'zh-TW': '星盤儀', en: 'Astrolabe', ja: 'アストロラーベ' },
  },
  {
    id: 'crystal_dice',
    glyph: '🎲',
    accent: '#f472b6',
    bg: 'radial-gradient(circle at 50% 35%, rgba(244,114,182,0.34), rgba(38,14,40,0.96))',
    name: { 'zh-TW': '水晶骰子', en: 'Crystal Dice', ja: 'クリスタルダイス' },
  },
  {
    id: 'golden_chalice',
    glyph: '🏆',
    accent: '#f59e0b',
    bg: 'radial-gradient(circle at 50% 35%, rgba(245,158,11,0.34), rgba(36,22,18,0.96))',
    name: { 'zh-TW': '黃金聖杯', en: 'Golden Chalice', ja: '黄金の聖杯' },
  },
  {
    id: 'sakura_fan',
    glyph: '🪭',
    accent: '#fb7185',
    bg: 'radial-gradient(circle at 50% 35%, rgba(251,113,133,0.34), rgba(40,14,32,0.96))',
    name: { 'zh-TW': '櫻華摺扇', en: 'Sakura Fan', ja: '桜華の扇' },
  },
];

interface CardItem {
  uid: number;
  symbolId: string;
  matchedBy: number | null;
}

interface SparkleParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
}

function buildShuffledDeck(): CardItem[] {
  const deck: CardItem[] = [];
  let uid = 0;
  for (const sym of SYMBOLS) {
    deck.push({ uid: uid++, symbolId: sym.id, matchedBy: null });
    deck.push({ uid: uid++, symbolId: sym.id, matchedBy: null });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

export const MemoryMatchGame: React.FC<GameComponentProps> = ({
  seats,
  onComplete,
  onRequestRestart,
}) => {
  const { pick } = useI18n();
  const activeSeats: PartySeat[] = useMemo(
    () =>
      seats.length > 0
        ? seats.slice(0, 4)
        : [{ seatIndex: 0, name: 'P1', avatarId: 'gemini', isAi: false }],
    [seats],
  );

  const [cards, setCards] = useState<CardItem[]>(() => buildShuffledDeck());
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [scores, setScores] = useState<number[]>(() => activeSeats.map(() => 0));
  const [currentPlayer, setCurrentPlayer] = useState<number>(0);
  const [combo, setCombo] = useState<number>(1);
  const [resolving, setResolving] = useState<boolean>(false);
  const [finished, setFinished] = useState<boolean>(false);
  const [winnerIdx, setWinnerIdx] = useState<number | null>(null);
  const [bannerMsg, setBannerMsg] = useState<LocalizedText>({
    'zh-TW': '翻開兩張相同的神殿徽記卡牌即可得分並獲得額外回合！',
    en: 'Flip two matching Cyber Pantheon emblems to score (+100 × combo) and earn an extra turn!',
    ja: '同じ紋章カードを2枚揃えると得点（+100×コンボ）＆連続ターン！',
  });

  // AI memory: cardIndex -> { symbolId, seenAtTurn }
  const aiMemoryRef = useRef<Map<number, string>>(new Map());
  const completedRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  // 60 FPS celebration sparkle Canvas overlay
  const fxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<SparkleParticle[]>([]);

  const spawnCelebrationBurst = useCallback((color: string, count = 26) => {
    const canvas = fxCanvasRef.current;
    const w = canvas ? canvas.width : 640;
    const h = canvas ? canvas.height : 420;
    const cx = w * (0.25 + Math.random() * 0.5);
    const cy = h * (0.25 + Math.random() * 0.5);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 210;
      const maxLife = 0.45 + Math.random() * 0.45;
      particlesRef.current.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 2.5 + Math.random() * 3.5,
        life: maxLife,
        maxLife,
        color: i % 3 === 0 ? '#fae3aa' : color,
      });
    }
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const renderFx = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const canvas = fxCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          const list = particlesRef.current;
          for (let i = list.length - 1; i >= 0; i--) {
            const p = list[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vy += 240 * dt;
            p.life -= dt;
            if (p.life <= 0) {
              list.splice(i, 1);
              continue;
            }
            const alpha = Math.max(0, p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.shadowColor = p.color;
            ctx.shadowBlur = 10;
            // 4-point star sparkle
            ctx.translate(p.x, p.y);
            ctx.beginPath();
            ctx.moveTo(0, -p.size * 1.4);
            ctx.lineTo(p.size * 0.45, -p.size * 0.45);
            ctx.lineTo(p.size * 1.4, 0);
            ctx.lineTo(p.size * 0.45, p.size * 0.45);
            ctx.lineTo(0, p.size * 1.4);
            ctx.lineTo(-p.size * 0.45, p.size * 0.45);
            ctx.lineTo(-p.size * 1.4, 0);
            ctx.lineTo(-p.size * 0.45, -p.size * 0.45);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }
      }
      rafId = requestAnimationFrame(renderFx);
    };

    rafId = requestAnimationFrame(renderFx);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const clearPendingTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearPendingTimers();
  }, [clearPendingTimers]);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
  }, []);

  const resetGame = useCallback(() => {
    clearPendingTimers();
    aiMemoryRef.current.clear();
    completedRef.current = false;
    setCards(buildShuffledDeck());
    setFlippedIndices([]);
    setScores(activeSeats.map(() => 0));
    setCurrentPlayer(0);
    setCombo(1);
    setResolving(false);
    setFinished(false);
    setWinnerIdx(null);
    setBannerMsg({
      'zh-TW': '牌組已重新洗牌！翻開相同徽記獲得連擊加分！',
      en: 'Deck reshuffled! Match pairs for combo multipliers and bonus turns!',
      ja: 'シャッフル完了！ペアを揃えてコンボボーナスを狙おう！',
    });
    parlorAudio.playUiClick();
  }, [activeSeats, clearPendingTimers]);

  const flipCardAt = useCallback(
    (cardIndex: number, isAiTrigger = false) => {
      if (finished || resolving) return;
      if (!isAiTrigger && activeSeats[currentPlayer]?.isAi) return;
      const card = cards[cardIndex];
      if (!card || card.matchedBy !== null) return;
      if (flippedIndices.includes(cardIndex)) return;

      parlorAudio.unlock();
      parlorAudio.playCardFlip();

      // Record card in AI memory with realistic human-like retention (~75%)
      if (Math.random() < 0.76) {
        aiMemoryRef.current.set(cardIndex, card.symbolId);
      }

      const nextFlipped = [...flippedIndices, cardIndex];
      setFlippedIndices(nextFlipped);

      if (nextFlipped.length < 2) return;

      // Resolve pair
      setResolving(true);
      const [i1, i2] = nextFlipped;
      const c1 = cards[i1];
      const c2 = cards[i2];
      const isMatch = c1.symbolId === c2.symbolId;
      const sym = SYMBOLS.find((s) => s.id === c1.symbolId) ?? SYMBOLS[0];
      const seat = activeSeats[currentPlayer];

      if (isMatch) {
        const gained = 100 * combo;
        schedule(() => {
          parlorAudio.playAlert();
          spawnCelebrationBurst(sym.accent, 28);

          aiMemoryRef.current.delete(i1);
          aiMemoryRef.current.delete(i2);

          const nextCards = cards.map((item, idx) =>
            idx === i1 || idx === i2 ? { ...item, matchedBy: currentPlayer } : item,
          );
          const nextScores = scores.map((s, idx) => (idx === currentPlayer ? s + gained : s));
          const allMatched = nextCards.every((item) => item.matchedBy !== null);

          setCards(nextCards);
          setScores(nextScores);
          setFlippedIndices([]);
          setCombo((c) => c + 1);
          setResolving(false);

          if (allMatched) {
            setFinished(true);
            let bestIdx = 0;
            for (let i = 1; i < nextScores.length; i++) {
              if (nextScores[i] > nextScores[bestIdx]) bestIdx = i;
            }
            const topScore = nextScores[bestIdx];
            const isTie = nextScores.filter((s) => s === topScore).length > 1;
            setWinnerIdx(bestIdx);
            const winSeat = activeSeats[bestIdx];
            const humanWon = !winSeat.isAi;
            setBannerMsg(
              isTie
                ? {
                    'zh-TW': `翻牌記憶對決平手！最高分 ${topScore} 分！`,
                    en: `Memory Match ended in a tie at ${topScore} pts!`,
                    ja: `神経衰弱バトル引き分け！最高スコア ${topScore} 点！`,
                  }
                : {
                    'zh-TW': `${winSeat.name} 以 ${topScore} 分奪得翻牌記憶冠軍！`,
                    en: `${winSeat.name} wins Memory Match with ${topScore} pts!`,
                    ja: `${winSeat.name} が ${topScore} 点で優勝！`,
                  },
            );

            if (!completedRef.current) {
              completedRef.current = true;
              if (humanWon || isTie) parlorAudio.playWin();
              else parlorAudio.playLose();

              onComplete({
                outcome: isTie ? 'draw' : humanWon ? 'win' : 'loss',
                score: nextScores[0] ?? topScore,
                winnerSeat: winSeat.seatIndex,
                winnerName: winSeat.name,
                summary: isTie
                  ? {
                      'zh-TW': `翻牌記憶對決平手！最高分 ${topScore} 分！`,
                      en: `Memory Match ended in a tie at ${topScore} points!`,
                      ja: `神経衰弱バトル引き分け！${topScore} 点！`,
                    }
                  : {
                      'zh-TW': `${winSeat.name} 以 ${topScore} 分贏得翻牌記憶對決！`,
                      en: `${winSeat.name} wins Memory Match with ${topScore} points!`,
                      ja: `${winSeat.name} が ${topScore} 点で勝利！`,
                    },
              });
            }
          } else {
            setBannerMsg({
              'zh-TW': `✨ ${seat.name} 配對「${sym.name['zh-TW']}」成功！+${gained} 分（${combo}x 連擊），再翻一次！`,
              en: `✨ ${seat.name} matched ${sym.name.en}! +${gained} pts (${combo}x combo) — Extra Turn!`,
              ja: `✨ ${seat.name}「${sym.name.ja}」一致！+${gained}点 (${combo}xコンボ) 連続ターン！`,
            });
          }
        }, 560);
      } else {
        schedule(() => {
          const nextPlayer = (currentPlayer + 1) % activeSeats.length;
          setFlippedIndices([]);
          setCombo(1);
          setCurrentPlayer(nextPlayer);
          setResolving(false);
          setBannerMsg({
            'zh-TW': `未配對，輪到 ${activeSeats[nextPlayer].name} 翻牌！`,
            en: `No match! ${activeSeats[nextPlayer].name}'s turn.`,
            ja: `ハズレ！${activeSeats[nextPlayer].name} のターンです。`,
          });
        }, 840);
      }
    },
    [activeSeats, cards, combo, currentPlayer, finished, flippedIndices, onComplete, resolving, schedule, scores, spawnCelebrationBurst],
  );

  // Smart Fair AI turn controller
  useEffect(() => {
    if (finished || resolving) return;
    const seat = activeSeats[currentPlayer];
    if (!seat?.isAi) return;

    const unmatched = cards
      .map((c, idx) => (c.matchedBy === null ? idx : -1))
      .filter((idx) => idx >= 0);

    if (unmatched.length < 2) return;

    if (flippedIndices.length === 0) {
      // Pick first card: check if AI remembers a complete matching pair!
      const mem = aiMemoryRef.current;
      const bySymbol = new Map<string, number[]>();
      for (const idx of unmatched) {
        const symId = mem.get(idx);
        if (symId) {
          const arr = bySymbol.get(symId) ?? [];
          arr.push(idx);
          bySymbol.set(symId, arr);
        }
      }

      let knownPairFirst: number | null = null;
      for (const indices of bySymbol.values()) {
        if (indices.length >= 2) {
          knownPairFirst = indices[0];
          break;
        }
      }

      const pickIdx =
        knownPairFirst !== null
          ? knownPairFirst
          : (() => {
              const unseen = unmatched.filter((idx) => !mem.has(idx));
              const pool = unseen.length > 0 ? unseen : unmatched;
              return pool[Math.floor(Math.random() * pool.length)];
            })();

      schedule(() => flipCardAt(pickIdx, true), 520);
    } else if (flippedIndices.length === 1) {
      const firstIdx = flippedIndices[0];
      const firstSym = cards[firstIdx].symbolId;
      const mem = aiMemoryRef.current;

      // Look for known partner in AI memory
      let partnerIdx: number | null = null;
      for (const idx of unmatched) {
        if (idx !== firstIdx && mem.get(idx) === firstSym) {
          partnerIdx = idx;
          break;
        }
      }

      const pool = unmatched.filter((idx) => idx !== firstIdx);
      const pickIdx =
        partnerIdx !== null
          ? partnerIdx
          : pool[Math.floor(Math.random() * pool.length)];

      schedule(() => flipCardAt(pickIdx, true), 620);
    }
  }, [activeSeats, cards, currentPlayer, finished, flipCardAt, flippedIndices, resolving, schedule]);

  const matchedPairs = cards.filter((c) => c.matchedBy !== null).length / 2;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: '100%' }}>
      {/* Player Scores Strip */}
      <div
        className="pc-seats-grid-4"
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.min(activeSeats.length, 4)}, minmax(0, 1fr))`,
          gap: 8,
          width: '100%',
          maxWidth: 740,
        }}
      >
        {activeSeats.map((seat, idx) => {
          const isTurn = idx === currentPlayer && !finished;
          return (
            <div
              key={seat.seatIndex}
              className="pc-panel"
              style={{
                padding: '8px 10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                borderColor: isTurn ? '#fae3aa' : undefined,
                boxShadow: isTurn ? '0 0 18px rgba(250, 227, 170, 0.25)' : undefined,
              }}
            >
              <AvatarBadge
                avatarId={seat.avatarId}
                size="sm"
                active={isTurn || winnerIdx === idx}
                isAi={seat.isAi}
                label={seat.name}
                sublabel={
                  isTurn && combo > 1
                    ? `${combo}x COMBO!`
                    : undefined
                }
              />
              <span className="pc-tabular" style={{ fontSize: '1.08rem', fontWeight: 900, color: '#fae3aa' }}>
                {scores[idx]}
              </span>
            </div>
          );
        })}
      </div>

      {/* Status Bar */}
      <div className="pc-status-bar" style={{ maxWidth: 740 }}>
        <span style={{ color: '#fae3aa', fontSize: '0.84rem' }}>{pick(bannerMsg)}</span>
        <span className="pc-players-pill pc-tabular">
          {matchedPairs} / {SYMBOLS.length} {pick({ 'zh-TW': '對', en: 'Pairs', ja: 'ペア' })}
        </span>
      </div>

      {/* 5x4 Ornate 3D Flip Card Grid + 60 FPS Sparkle Overlay */}
      <div
        className="pc-panel"
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: 740,
          padding: 14,
          backgroundColor: '#0a3335',
          backgroundImage:
            'radial-gradient(ellipse at 50% 45%, rgba(14, 71, 66, 0.34) 0%, rgba(7, 20, 32, 0.72) 100%), var(--pc-tex-mahjong-mat)',
          backgroundSize: 'cover, 320px 320px',
          border: '1.5px solid rgba(0, 245, 255, 0.36)',
          boxShadow:
            '0 16px 40px rgba(0, 0, 0, 0.66), 0 0 22px rgba(0, 245, 255, 0.14), inset 0 0 26px rgba(0, 0, 0, 0.45)',
        }}
      >
        <div
          className="pc-memory-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
            gap: 10,
            width: '100%',
          }}
        >
          {cards.map((card, idx) => {
            const isMatched = card.matchedBy !== null;
            const isFlipped = isMatched || flippedIndices.includes(idx);
            const sym = SYMBOLS.find((s) => s.id === card.symbolId) ?? SYMBOLS[0];
            const clickable =
              !finished &&
              !resolving &&
              !isFlipped &&
              !activeSeats[currentPlayer]?.isAi;

            return (
              <button
                key={card.uid}
                type="button"
                disabled={!clickable}
                onClick={() => flipCardAt(idx, false)}
                aria-label={isFlipped ? pick(sym.name) : `Card ${idx + 1}`}
                style={{
                  position: 'relative',
                  width: '100%',
                  aspectRatio: '3 / 4',
                  perspective: '900px',
                  padding: 0,
                  cursor: clickable ? 'pointer' : 'default',
                }}
              >
                <div
                  style={{
                    position: 'relative',
                    width: '100%',
                    height: '100%',
                    transformStyle: 'preserve-3d',
                    transition: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
                    transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
                  }}
                >
                  {/* Card Back (Cyber Pantheon Starlight Filigree) */}
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      backfaceVisibility: 'hidden',
                      borderRadius: 12,
                      border: '1.5px solid rgba(226, 194, 125, 0.65)',
                      background:
                        'radial-gradient(circle at 50% 45%, rgba(124, 58, 237, 0.35), rgba(16, 11, 36, 0.98))',
                      boxShadow: '0 8px 18px rgba(0,0,0,0.45)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: '80%',
                        height: '84%',
                        borderRadius: 8,
                        border: '1px solid rgba(250, 227, 170, 0.48)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 'clamp(1.1rem, 2.5vw, 1.7rem)',
                        color: '#fae3aa',
                        textShadow: '0 0 12px rgba(250,227,170,0.7)',
                      }}
                    >
                      ✦
                    </div>
                  </div>

                  {/* Card Front (Bespoke Symbol Crest) */}
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      backfaceVisibility: 'hidden',
                      transform: 'rotateY(180deg)',
                      borderRadius: 12,
                      border: `2px solid ${isMatched ? '#34d399' : sym.accent}`,
                      background: sym.bg,
                      boxShadow: isMatched
                        ? '0 0 16px rgba(52, 211, 153, 0.35)'
                        : `0 0 18px ${sym.accent}44`,
                      opacity: isMatched ? 0.86 : 1,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                      padding: 6,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 'clamp(1.6rem, 3.8vw, 2.4rem)',
                        filter: `drop-shadow(0 0 10px ${sym.accent})`,
                      }}
                    >
                      {sym.glyph}
                    </span>
                    <span
                      style={{
                        fontSize: 'clamp(0.58rem, 1.3vw, 0.74rem)',
                        fontWeight: 800,
                        color: '#f8f2e6',
                        textAlign: 'center',
                        lineHeight: 1.15,
                      }}
                    >
                      {pick(sym.name)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* 60 FPS Sparkle Overlay Canvas */}
        <canvas
          ref={fxCanvasRef}
          width={740}
          height={520}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        />
      </div>

      {/* Footer Actions */}
      <div
        className="pc-panel"
        style={{
          width: '100%',
          maxWidth: 740,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: '0.78rem', color: 'rgba(248, 242, 230, 0.72)' }}>
          {pick({
            'zh-TW': '連續配對成功將觸發連擊倍率（+100 × Combo）並繼續翻牌！',
            en: 'Consecutive matches build your Combo multiplier (+100 × Combo) and keep your turn!',
            ja: '連続一致でコンボ倍率（+100×Combo）がアップし、連続でめくれます！',
          })}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="pc-btn pc-btn--sm" onClick={resetGame}>
            {pick({ 'zh-TW': '重新洗牌', en: 'Reshuffle', ja: 'シャッフル' })}
          </button>
          {finished && (
            <button type="button" className="pc-btn pc-btn--sm pc-btn--gold" onClick={onRequestRestart}>
              {pick({ 'zh-TW': '再來一局', en: 'Play Again', ja: 'もう一度' })}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
