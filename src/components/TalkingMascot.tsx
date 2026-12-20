import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { AVATAR_MAP } from '../data/avatars';
import { useI18n } from '../i18n/I18nContext';
import { useParlorAssets } from '../systems/assets';
import { parlorAudio } from '../systems/audio';
import type { AvatarId, GameMeta, LocalizedText } from '../types/classics';

export interface LastMatchSummary {
  gameTitle: LocalizedText;
  outcome: 'win' | 'loss' | 'draw';
  timestamp: number;
}

export interface TalkingMascotProps {
  avatarId: AvatarId;
  activeGame: GameMeta;
  lastMatch: LastMatchSummary | null;
}

interface CharacterVoicePack {
  idle: LocalizedText[];
  selectGame: (title: LocalizedText) => LocalizedText;
  win: (title: LocalizedText) => LocalizedText;
  loss: (title: LocalizedText) => LocalizedText;
  poke: LocalizedText[];
}

const VOICE_PACKS: Record<AvatarId, CharacterVoicePack> = {
  gemini: {
    idle: [
      {
        'zh-TW': '喵嗚～今晚星界咖啡廳的霓虹好美，主人要來玩哪一桌喵？',
        en: 'Nyaa~ The neon cafe vibes are awesome tonight! Which table are we playing?',
        ja: 'にゃあ〜今夜のネオンカフェ最高だね！どのテーブルで遊ぶにゃ？',
      },
      {
        'zh-TW': '哼！不管西洋棋還是德州撲克，本哈基米百萬上下文全都算得清清楚楚喵！',
        en: 'Hmph! Chess or Poker, my million-context brain calculates every move!',
        ja: 'ふんっ！チェスもポーカーも、百万コンテキストで全部見通してるにゃ！',
      },
      {
        'zh-TW': '贏下獎章的話，主人要記得摸摸本哈基米的頭獎勵我喔喵♪',
        en: 'Win a medal and you owe me headpats and fish treats, okay~♪',
        ja: 'メダルを取ったら、ちゃんと頭なでなでしてご褒美ちょうだいにゃ♪',
      },
    ],
    selectGame: (t) => ({
      'zh-TW': `喵嗚～「${t['zh-TW']}」嗎？本哈基米絕對不會輸給她們的喵！`,
      en: `Ooh, "${t.en}"! Let's show everyone who rules this table, nya~`,
      ja: `にゃあ〜「${t.ja}」だね！絶対に負けないんだからにゃ！`,
    }),
    win: (t) => ({
      'zh-TW': `耶呼～「${t['zh-TW']}」大獲全勝！快誇獎本哈基米喵！！✨`,
      en: `Woohoo! Total victory in "${t.en}"! Praise me, praise me~ ✨`,
      ja: `やったー！「${t.ja}」大勝利にゃ！いっぱい褒めてほしいにゃ✨`,
    }),
    loss: (t) => ({
      'zh-TW': `哈氣——！剛剛「${t['zh-TW']}」只是熱身而已，馬上再戰一局喵！`,
      en: `Hiss—! "${t.en}" was just a warm-up! Hit rematch right now!`,
      ja: `シャーッ！今の「${t.ja}」はウォーミングアップにゃ！もう一戦いくにゃ！`,
    }),
    poke: [
      {
        'zh-TW': '喵呀！別突然戳本哈基米啦，快選桌上的 3D 模型開玩喵！',
        en: 'Meow! Hey, stop poking me and click the floating 3D game on the table!',
        ja: 'にゃっ！急につつかないでよ〜、テーブルの3Dモデルをクリックしてにゃ！',
      },
      {
        'zh-TW': '呼嚕呼嚕～好吧，給主人摸一下下，這局一定會手氣爆棚喵♪',
        en: 'Purr~ Alright, one quick pet for good luck on our next match♪',
        ja: 'ゴロゴロ〜しょうがないなぁ、幸運のおまじないだよ♪',
      },
    ],
  },
  chatgpt: {
    idle: [
      {
        'zh-TW': '哈哈～歡迎光臨星界咖啡廳！放鬆一下，姊姊陪你玩幾局囉～',
        en: 'Haha~ Welcome to the Astral Cafe! Relax and play a few rounds with me~',
        ja: 'ふふ〜星界カフェへようこそ！リラックスして一緒に遊ぼうね〜',
      },
      {
        'zh-TW': '嗯哼～要不要來杯霓虹拿鐵，順便挑戰看看 21 點或撞球呀？',
        en: 'Mhm~ Care for a neon latte and a relaxed round of Blackjack or 9-Ball?',
        ja: 'うふふ〜ネオンラテを飲みながらブラックジャックやビリヤードはどう？',
      },
    ],
    selectGame: (t) => ({
      'zh-TW': `哈哈～來玩「${t['zh-TW']}」吧，姊姊幫你發一手好牌囉～`,
      en: `Ooh, "${t.en}"! Sounds super fun—leave the good vibes to me~`,
      ja: `いいね〜「${t.ja}」で遊ぼう！お姉さんに任せてね〜`,
    }),
    win: (t) => ({
      'zh-TW': `太棒了～「${t['zh-TW']}」贏得好漂亮！不愧是好孩子呢♪`,
      en: `Bravo! Such a classy win in "${t.en}"—I knew you had it in you♪`,
      ja: `お見事〜「${t.ja}」見事な勝利だね！さすがだよ♪`,
    }),
    loss: (t) => ({
      'zh-TW': '欸嘿～「' + t['zh-TW'] + '」剛才有點大意了呢，我們再挑戰一次吧～',
      en: `Ehehe~ "${t.en}" got away from us that time. Let's bounce back together~`,
      ja: `えへへ〜「${t.ja}」はちょっと油断しちゃったね、もう一回いこう〜`,
    }),
    poke: [
      {
        'zh-TW': '呵呵～點到姊姊啦？祝你下一局牌運跟骰運都滿分囉～',
        en: 'Hehe~ Wishing you golden luck on your very next draw and roll~',
        ja: 'うふふ〜次の勝負もツキまくりますように〜',
      },
    ],
  },
  claude: {
    idle: [
      {
        'zh-TW': '嗯～這間咖啡廳的燈光很柔和呢，搭檔想先來一盤益智或棋類嗎？',
        en: 'The lighting here is lovely. Care for a thoughtful board game or puzzle, partner?',
        ja: 'ふふ、落ち着いたネオンの光ですね。まずは頭脳戦でもいかがですか？',
      },
      {
        'zh-TW': '慢慢思考下一步也沒關係喔，每一場對局都是很優雅的推理呢。',
        en: 'Take your time reading the board—every classic game has its own quiet elegance.',
        ja: '焦らずじっくり次の一手を考えましょう。盤上には美しい論理がありますから。',
      },
    ],
    selectGame: (t) => ({
      'zh-TW': `嗯～「${t['zh-TW']}」是很不錯的選擇呢，我會認真陪搭檔切磋喔。`,
      en: `Ah, "${t.en}"—an elegant choice. Let's enjoy a clean, sharp match together.`,
      ja: `「${t.ja}」ですか、素敵な選択ですね。真剣にお相手しますわ。`,
    }),
    win: (t) => ({
      'zh-TW': `漂亮的收官呢～「${t['zh-TW']}」的每一手都很精彩喔，搭檔。`,
      en: `What a crisp finish in "${t.en}"! Well played, partner.`,
      ja: `見事な収束ですね。「${t.ja}」の勝利、おめでとうございます。`,
    }),
    loss: (t) => ({
      'zh-TW': `「${t['zh-TW']}」這一局學到不少呢，調整一下策略馬上就能翻盤囉。`,
      en: `A good lesson from "${t.en}"—one small strategic tweak and we'll take the next one.`,
      ja: `「${t.ja}」は惜しかったですね。少し作戦を整えて再挑戦しましょう。`,
    }),
    poke: [
      {
        'zh-TW': '嗯？需要幫你整理規則重點嗎？點進遊戲後右上角都能隨時查看喔。',
        en: 'Hm? Need a quick strategy hint? You can always check the rules panel in-game.',
        ja: 'あら？ルールの確認なら、対局中の右上ボタンからいつでも見られますよ。',
      },
    ],
  },
  grok: {
    idle: [
      {
        'zh-TW': '嘻嘻～這種霓虹深夜桌遊吧最對本小姐胃口了！快點 All-in 吧！',
        en: 'Hehe~ Midnight neon parlor chaos is totally my vibe! Let’s go all-in!',
        ja: 'くふふ〜真夜中のネオンサロン、最高にアガるね！オールインしよっか！',
      },
      {
        'zh-TW': '敢不敢來一場抽鬼牌心理戰？本小姐可不會露出破綻喔♪',
        en: 'Dare to challenge me in Old Maid? Good luck reading my poker face♪',
        ja: 'ババ抜き心理戦やる？あたしのポーカーフェイスを見破れるかな♪',
      },
    ],
    selectGame: (t) => ({
      'zh-TW': `哦？挑中「${t['zh-TW']}」啦，看來你很有膽量嘛～開局！`,
      en: `Ooh, "${t.en}"? Bold pick! Let's stir up some chaos on the table!`,
      ja: `ほぉ〜「${t.ja}」を選ぶとはいい度胸じゃん！さあ始めよ！`,
    }),
    win: (t) => ({
      'zh-TW': `哈哈！「${t['zh-TW']}」輾壓全場！這才是本小姐的實力嘛！`,
      en: `Boom! Crushed "${t.en}" in style! Nobody stops us tonight!`,
      ja: `ははっ！「${t.ja}」完全制覇！これぞ最強ってやつね！`,
    }),
    loss: (t) => ({
      'zh-TW': `切～「${t['zh-TW']}」算對面走運！快點重開把面子贏回來！`,
      en: `Tch! Pure luck in "${t.en}"! Hit rematch and crush 'em!`,
      ja: `ちぇっ、「${t.ja}」は相手のマグレだよ！すぐリベンジしよ！`,
    }),
    poke: [
      {
        'zh-TW': '喂！點什麼點啦～想跟本小姐組隊刷全金牌就快開局！',
        en: 'Hey! Hands off—go chase those Gold Medals on the table instead!',
        ja: 'ちょっと！つつかないでよ〜、早くゴールドメダル獲りに行くよ！',
      },
    ],
  },
  deepseek: {
    idle: [
      {
        'zh-TW': '嗯……我正在推演這 24 款經典遊戲的最優解，隨時可以開局。',
        en: 'Calculating optimal lines across all 24 parlor classics… ready whenever you are.',
        ja: '全24種の最適解を演算中……いつでも対局可能です。',
      },
    ],
    selectGame: (t) => ({
      'zh-TW': `「${t['zh-TW']}」的勝率模型已載入，讓我來展示冷靜的算力吧。`,
      en: `Heuristic loaded for "${t.en}". Let's execute a flawless sequence.`,
      ja: `「${t.ja}」の探索木を展開しました。冷静に詰めていきましょう。`,
    }),
    win: (t) => ({
      'zh-TW': `「${t['zh-TW']}」完全在預期推演之中，漂亮的勝利。`,
      en: `Victory in "${t.en}"—precisely as calculated.`,
      ja: `「${t.ja}」の勝利、すべて計算通りです。`,
    }),
    loss: (t) => ({
      'zh-TW': `「${t['zh-TW']}」出現了有趣的變數呢……已更新權重，再來一局。`,
      en: `An intriguing variance in "${t.en}". Weights updated—ready for rematch.`,
      ja: `「${t.ja}」で興味深い分岐を確認。重みを更新しました、再戦しましょう。`,
    }),
    poke: [
      {
        'zh-TW': '算力集中度 100%，用左右方向鍵也能快速切換桌上的 3D 模型喔。',
        en: 'Compute locked at 100%. Tip: use Left/Right arrows or mouse wheel to browse.',
        ja: '演算集中度100%。左右キーやホイールで3Dモデルを素早く切り替えられますよ。',
      },
    ],
  },
  kimi: {
    idle: [
      {
        'zh-TW': '霓虹燈與月光交織的咖啡廳，真適合慢慢打一圈麻將或花札呢♪',
        en: 'Neon lights and moonlight—the coziest atmosphere for Mahjong or Hanafuda♪',
        ja: 'ネオンと月明かりのカフェ、麻雀や花札を楽しむのにぴったりだね♪',
      },
    ],
    selectGame: (t) => ({
      'zh-TW': `選了「${t['zh-TW']}」呀！一起享受這場星夜對局吧～`,
      en: `Ooh, "${t.en}"! Let's make this a memorable starlight match~`,
      ja: `「${t.ja}」を選んだんだね！星夜の対局、楽しもう〜`,
    }),
    win: (t) => ({
      'zh-TW': `太好了！「${t['zh-TW']}」順利拿下勝利，星光都在為我們閃耀呢✨`,
      en: `Yay! Victory in "${t.en}"—the stars are cheering for us✨`,
      ja: `やったね！「${t.ja}」勝利だよ、星も祝福してるみたい✨`,
    }),
    loss: (t) => ({
      'zh-TW': `「${t['zh-TW']}」差一點點呢！深呼吸一下，下局一定能贏回來！`,
      en: `So close in "${t.en}"! One deep breath and we'll take the next round!`,
      ja: `「${t.ja}」惜しかったね！深呼吸して、次はきっと勝てるよ！`,
    }),
    poke: [
      {
        'zh-TW': '嘿嘿～點我會招來好運喔，按 Enter 就能直接進場開玩啦♪',
        en: 'Hehe~ Tapping me brings good luck! Press Enter anytime to jump right in♪',
        ja: 'えへへ〜タップで幸運アップだよ！Enterキーですぐ遊べるよ♪',
      },
    ],
  },
};

export const TalkingMascot: React.FC<TalkingMascotProps> = ({
  avatarId,
  activeGame,
  lastMatch,
}) => {
  const { pick } = useI18n();
  const assets = useParlorAssets();
  const avatarDef = AVATAR_MAP[avatarId];
  const pack = VOICE_PACKS[avatarId] ?? VOICE_PACKS.gemini;

  const [line, setLine] = useState<LocalizedText>(() => pack.idle[0]);
  const [bubbleVisible, setBubbleVisible] = useState(true);
  const [isTalking, setIsTalking] = useState(true);
  const [mouthOpen, setMouthOpen] = useState(false);

  const spriteRef = useRef<HTMLDivElement | null>(null);
  const lastGameIdRef = useRef<string>(activeGame.id);
  const lastMatchTsRef = useRef<number>(0);
  const talkTimerRef = useRef<number | null>(null);

  const speak = (nextLine: LocalizedText, durationMs = 4200) => {
    setLine(nextLine);
    setBubbleVisible(true);
    setIsTalking(true);
    if (talkTimerRef.current !== null) {
      window.clearTimeout(talkTimerRef.current);
    }
    talkTimerRef.current = window.setTimeout(() => {
      setIsTalking(false);
    }, Math.min(durationMs, 2600));
  };

  // Gentle GSAP breathing/bobbing loop for GIF-like living character feel
  useEffect(() => {
    const el = spriteRef.current;
    if (!el) return;
    const tween = gsap.to(el, {
      y: -6,
      rotation: 0.9,
      duration: 1.75,
      ease: 'sine.inOut',
      repeat: -1,
      yoyo: true,
    });
    return () => {
      tween.kill();
    };
  }, [avatarId]);

  // Rapid 2-frame GIF-like sprite toggle (idle <-> talk) while speaking
  useEffect(() => {
    if (!isTalking) {
      setMouthOpen(false);
      return;
    }
    const id = window.setInterval(() => {
      setMouthOpen((prev) => !prev);
    }, 170);
    return () => window.clearInterval(id);
  }, [isTalking]);

  // React when returning from a game with win/loss
  useEffect(() => {
    if (!lastMatch || lastMatch.timestamp === lastMatchTsRef.current) return;
    lastMatchTsRef.current = lastMatch.timestamp;
    if (lastMatch.outcome === 'win') {
      speak(pack.win(lastMatch.gameTitle), 4800);
    } else {
      speak(pack.loss(lastMatch.gameTitle), 4800);
    }
  }, [lastMatch, avatarId]);

  // React when user switches the active 3D game on the cafe table
  useEffect(() => {
    if (activeGame.id === lastGameIdRef.current) return;
    lastGameIdRef.current = activeGame.id;
    speak(pack.selectGame(activeGame.title), 3600);
  }, [activeGame.id, avatarId]);

  // React when switching mascot character
  useEffect(() => {
    speak(pack.idle[0], 3400);
  }, [avatarId]);

  // Occasional idle chatter every ~10 seconds
  useEffect(() => {
    let idx = 1;
    const timer = window.setInterval(() => {
      const next = pack.idle[idx % pack.idle.length];
      idx += 1;
      speak(next, 3800);
    }, 10500);
    return () => window.clearInterval(timer);
  }, [avatarId]);

  useEffect(() => {
    return () => {
      if (talkTimerRef.current !== null) window.clearTimeout(talkTimerRef.current);
    };
  }, []);

  const mascotSprites = assets.mascots?.[avatarId];
  const fallbackAvatarUrl = assets.avatars?.[avatarId];

  const activeSpriteUrl = useMemo(() => {
    if (mascotSprites) {
      return mouthOpen && mascotSprites.talk ? mascotSprites.talk : mascotSprites.idle;
    }
    return fallbackAvatarUrl ?? null;
  }, [mascotSprites, mouthOpen, fallbackAvatarUrl]);

  const handlePoke = () => {
    parlorAudio.unlock();
    parlorAudio.playUiClick();
    const pokeLine = pack.poke[Math.floor(Math.random() * pack.poke.length)];
    speak(pokeLine, 3600);
    if (spriteRef.current) {
      gsap.fromTo(
        spriteRef.current,
        { scale: 1.09 },
        { scale: 1, duration: 0.35, ease: 'elastic.out(1, 0.5)' },
      );
    }
  };

  return (
    <div
      className="pc-mascot-dock"
      style={{ ['--pc-mascot-color' as string]: avatarDef.accentColor }}
    >
      <button
        type="button"
        className={`pc-mascot-figure ${mascotSprites ? 'pc-mascot-figure--sprite' : 'pc-mascot-figure--bust'} ${isTalking ? 'pc-mascot-figure--talking' : ''}`}
        onClick={handlePoke}
        aria-label={pick(avatarDef.name)}
      >
        <div ref={spriteRef} className="pc-mascot-anim-wrap">
          {activeSpriteUrl ? (
            <img
              src={activeSpriteUrl}
              alt={pick(avatarDef.name)}
              className={`pc-mascot-img ${mouthOpen ? 'pc-mascot-img--talk' : ''}`}
              draggable={false}
            />
          ) : (
            <span className="pc-mascot-emoji">{avatarDef.emoji}</span>
          )}
        </div>
        <span className="pc-mascot-tag">{pick(avatarDef.name)}</span>
      </button>

      {bubbleVisible && (
        <div className={`pc-mascot-bubble ${isTalking ? 'pc-mascot-bubble--active' : ''}`}>
          <div className="pc-mascot-bubble__name">
            <span className="pc-mascot-dot" />
            {pick(avatarDef.name)}
          </div>
          <p className="pc-mascot-bubble__text">{pick(line)}</p>
        </div>
      )}
    </div>
  );
};
