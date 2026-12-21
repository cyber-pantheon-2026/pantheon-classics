import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  Crown,
  Dices,
  Gamepad2,
  Lock,
  Play,
  Settings,
  Sparkles,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AVATAR_LIST, AVATAR_MAP } from '../data/avatars';
import { CATEGORY_LABELS, GAMES_CATALOG } from '../data/catalog';
import { useI18n } from '../i18n/I18nContext';
import { parlorAudio } from '../systems/audio';
import { isCloudConnected } from '../systems/save';
import type {
  AvatarId,
  ClassicsSaveData,
  GameCategory,
  GameId,
  Locale,
  MedalTier,
} from '../types/classics';
import { AvatarBadge } from './AvatarBadge';
import { CyberCafeCarousel3D } from './CyberCafeCarousel3D';
import { TalkingMascot, type LastMatchSummary } from './TalkingMascot';

export interface ParlorHubProps {
  save: ClassicsSaveData;
  lastMatch: LastMatchSummary | null;
  onSelectGame: (gameId: GameId) => void;
  onSetLocale: (loc: Locale) => void;
  onSetSeatAvatar: (seatIndex: number, avatarId: AvatarId) => void;
  onToggleMute: () => void;
  onOpenCloudModal: () => void;
}

const CATEGORY_TABS: Array<'all' | GameCategory> = [
  'all',
  'strategy',
  'cards',
  'tabletop',
  'arcade',
];

const MEDAL_DISPLAY: Record<MedalTier, string> = {
  none: '',
  bronze: '🥉',
  silver: '🥈',
  gold: '🥇',
};

export const ParlorHub: React.FC<ParlorHubProps> = ({
  save,
  lastMatch,
  onSelectGame,
  onSetLocale,
  onSetSeatAvatar,
  onToggleMute,
  onOpenCloudModal,
}) => {
  const { locale, pick } = useI18n();
  const [category, setCategory] = useState<'all' | GameCategory>('all');
  const [activeIndex, setActiveIndex] = useState<number>(2); // Start centered on Chess for iconic 3D showcase!
  const [charPickerOpen, setCharPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const filteredGames = useMemo(
    () =>
      category === 'all'
        ? GAMES_CATALOG
        : GAMES_CATALOG.filter((g) => g.category === category),
    [category],
  );

  const safeIndex = Math.max(0, Math.min(activeIndex, filteredGames.length - 1));
  const activeGame = filteredGames[safeIndex] ?? GAMES_CATALOG[0];

  // Reset to first game when switching categories cleanly
  const handleSelectCategory = (cat: 'all' | GameCategory) => {
    parlorAudio.unlock();
    parlorAudio.playUiClick();
    setCategory(cat);
    setActiveIndex(0);
  };

  const stepCarousel = useCallback(
    (delta: number) => {
      parlorAudio.unlock();
      parlorAudio.playUiClick();
      setActiveIndex((prev) => {
        const len = filteredGames.length;
        if (len <= 0) return 0;
        return (prev + delta + len) % len;
      });
    },
    [filteredGames.length],
  );

  const handleLaunch = useCallback(
    (gameId: GameId) => {
      parlorAudio.unlock();
      parlorAudio.playUiClick();
      onSelectGame(gameId);
    },
    [onSelectGame],
  );

  // Keyboard navigation: ArrowLeft / ArrowRight / Enter
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepCarousel(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepCarousel(1);
      } else if (e.key === 'Enter' && !charPickerOpen && !settingsOpen) {
        e.preventDefault();
        if (activeGame) handleLaunch(activeGame.id);
      } else if (e.key === 'Escape') {
        setCharPickerOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepCarousel, activeGame, handleLaunch, charPickerOpen, settingsOpen]);

  // Distinct locked 4-seat single-player party roster: P1 (YOU) + P2/P3/P4 (AI)
  const rosterSeats = useMemo(() => {
    const p1 = save.seatAvatars[0];
    const used = new Set<AvatarId>([p1]);
    const aiSeats: AvatarId[] = [];
    for (let i = 1; i < 4; i++) {
      const candidate = save.seatAvatars[i];
      if (!used.has(candidate)) {
        used.add(candidate);
        aiSeats.push(candidate);
      } else {
        const fallback = AVATAR_LIST.find((a) => !used.has(a.id))?.id ?? 'chatgpt';
        used.add(fallback);
        aiSeats.push(fallback);
      }
    }
    return [p1, ...aiSeats];
  }, [save.seatAvatars]);

  const medalStats = useMemo(() => {
    let total = 0;
    let wins = 0;
    for (const rec of Object.values(save.progress)) {
      if (!rec) continue;
      wins += rec.wins;
      if (rec.medal !== 'none') total += 1;
    }
    return { total, wins };
  }, [save.progress]);

  const activeRec = save.progress[activeGame.id];
  const activeMedal: MedalTier = activeRec?.medal ?? 'none';
  const p1Avatar = rosterSeats[0];
  const p1Def = AVATAR_MAP[p1Avatar];

  return (
    <div className="pc-cyber-hub">
      {/* Full-bleed Cyberpunk Neon Cafe Backdrop */}
      <div className="pc-cyber-backdrop" aria-hidden="true" />
      <div className="pc-cyber-vignette" aria-hidden="true" />

      {/* Full-screen Three.js 3D Cafe Counter & Floating Game Models */}
      <CyberCafeCarousel3D
        games={filteredGames}
        activeIndex={safeIndex}
        onSelectIndex={(idx) => {
          parlorAudio.unlock();
          parlorAudio.playUiClick();
          setActiveIndex(idx);
        }}
        onLaunchGame={handleLaunch}
      />

      {/* === TOP MINIMAL CYBERPUNK NAV BAR === */}
      <header className="pc-cyber-topbar">
        <div className="pc-cyber-topbar__left">
          <div className="pc-cyber-logo">
            <span className="pc-cyber-logo__mark">✦</span>
            <span className="pc-cyber-logo__text">PANTHEON CLASSICS</span>
          </div>

          <nav className="pc-cyber-cats" aria-label="Game Categories">
            {CATEGORY_TABS.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`pc-cyber-cat-btn ${category === cat ? 'pc-cyber-cat-btn--active' : ''}`}
                onClick={() => handleSelectCategory(cat)}
              >
                {cat === 'all' && <Sparkles size={13} />}
                {cat === 'strategy' && <Crown size={13} />}
                {cat === 'cards' && <Swords size={13} />}
                {cat === 'tabletop' && <Dices size={13} />}
                {cat === 'arcade' && <Gamepad2 size={13} />}
                <span>{pick(CATEGORY_LABELS[cat])}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="pc-cyber-topbar__right">
          {/* Character Switcher */}
          <div className="pc-nav-popover-anchor">
            <button
              type="button"
              className={`pc-cyber-nav-btn ${charPickerOpen ? 'pc-cyber-nav-btn--active' : ''}`}
              aria-label={pick(p1Def.name)}
              onClick={() => {
                parlorAudio.unlock();
                parlorAudio.playUiClick();
                setCharPickerOpen((v) => !v);
                setSettingsOpen(false);
              }}
            >
              <AvatarBadge avatarId={p1Avatar} size="sm" />
              <span className="pc-nav-label">{pick(p1Def.name)}</span>
            </button>

            {charPickerOpen && (
              <div className="pc-cyber-popover pc-cyber-popover--chars">
                <div className="pc-cyber-popover__title">
                  {pick({
                    'zh-TW': '切換主角看板娘 (P1)',
                    en: 'Switch Protagonist (P1)',
                    ja: 'メインキャラ変更 (P1)',
                  })}
                </div>
                <div className="pc-cyber-char-grid">
                  {AVATAR_LIST.map((av) => (
                    <button
                      key={av.id}
                      type="button"
                      className={`pc-cyber-char-opt ${p1Avatar === av.id ? 'pc-cyber-char-opt--selected' : ''}`}
                      onClick={() => {
                        parlorAudio.playUiClick();
                        onSetSeatAvatar(0, av.id);
                        setCharPickerOpen(false);
                      }}
                    >
                      <AvatarBadge avatarId={av.id} size="sm" label={pick(av.name)} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Cloud Save (Google Drive AppData) */}
          <button
            type="button"
            className={`pc-cyber-nav-btn ${isCloudConnected() ? 'pc-cyber-nav-btn--active' : ''}`}
            aria-label={pick({ 'zh-TW': '雲端存檔', en: 'Cloud Save', ja: 'クラウド' })}
            onClick={() => {
              parlorAudio.unlock();
              parlorAudio.playUiClick();
              setCharPickerOpen(false);
              setSettingsOpen(false);
              onOpenCloudModal();
            }}
          >
            <Cloud size={14} />
            <span className="pc-nav-label">{pick({ 'zh-TW': '雲端存檔', en: 'Cloud Save', ja: 'クラウド' })}</span>
          </button>

          {/* Account / Settings Popover (Audio + 3-Language i18n) */}
          <div className="pc-nav-popover-anchor">
            <button
              type="button"
              className={`pc-cyber-nav-btn ${settingsOpen ? 'pc-cyber-nav-btn--active' : ''}`}
              aria-label={pick({ 'zh-TW': '設定', en: 'Settings', ja: '設定' })}
              onClick={() => {
                parlorAudio.unlock();
                parlorAudio.playUiClick();
                setSettingsOpen((v) => !v);
                setCharPickerOpen(false);
              }}
            >
              <Settings size={14} />
              <span className="pc-nav-label">{pick({ 'zh-TW': '設定', en: 'Settings', ja: '設定' })}</span>
            </button>

            {settingsOpen && (
              <div className="pc-cyber-popover pc-cyber-popover--settings">
                <div className="pc-cyber-popover__title">
                  {pick({
                    'zh-TW': '帳號與沙龍設定',
                    en: 'Account & Salon Settings',
                    ja: 'アカウント・設定',
                  })}
                </div>

                <div className="pc-setting-row">
                  <span>{pick({ 'zh-TW': '顯示語言', en: 'Language', ja: '言語' })}</span>
                  <div className="pc-locale-group">
                    {(['zh-TW', 'en', 'ja'] as Locale[]).map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        className={`pc-locale-pill ${locale === loc ? 'pc-locale-pill--active' : ''}`}
                        onClick={() => {
                          parlorAudio.playUiClick();
                          onSetLocale(loc);
                        }}
                      >
                        {loc === 'zh-TW' ? '繁中' : loc === 'en' ? 'EN' : '日本語'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pc-setting-row">
                  <span>{pick({ 'zh-TW': '音樂音效', en: 'Master Audio', ja: 'サウンド' })}</span>
                  <button
                    type="button"
                    className="pc-cyber-nav-btn"
                    onClick={() => {
                      parlorAudio.unlock();
                      onToggleMute();
                    }}
                  >
                    {save.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                    <span>
                      {save.muted
                        ? pick({ 'zh-TW': '已靜音', en: 'Muted', ja: 'ミュート' })
                        : pick({ 'zh-TW': '開啟中', en: 'On', ja: 'オン' })}
                    </span>
                  </button>
                </div>

                <div className="pc-setting-row pc-setting-row--meta">
                  <Trophy size={13} />
                  <span>
                    {medalStats.total} / 24 {pick({ 'zh-TW': '獎章', en: 'Medals', ja: '勲章' })} ·{' '}
                    {medalStats.wins} {pick({ 'zh-TW': '勝', en: 'Wins', ja: '勝' })}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Disabled Multiplayer Setting [SOON] */}
          <button
            type="button"
            className="pc-cyber-nav-btn pc-cyber-nav-btn--disabled"
            disabled
            aria-label={pick({ 'zh-TW': '多人連線 (即將推出)', en: 'Multiplayer (Soon)', ja: 'マルチプレイ (近日公開)' })}
            title={pick({
              'zh-TW': 'Cloudflare Workers + Durable Objects 4 人即時連線房即將開放！',
              en: 'Cloudflare Workers + Durable Objects 4P Online Rooms coming soon!',
              ja: '4人オンラインルーム近日公開予定！',
            })}
          >
            <Lock size={13} />
            <span className="pc-nav-label">
              {pick({
                'zh-TW': '多人連線',
                en: 'Multiplayer',
                ja: 'マルチプレイ',
              })}
            </span>
            <span className="pc-soon-badge">SOON</span>
          </button>
        </div>
      </header>

      {/* === TOP-LEFT LOCKED VERTICAL PARTY ROSTER (P1 YOU + P2/P3/P4 AI) === */}
      <aside className="pc-party-roster-vertical" aria-label="Party Roster">
        <div className="pc-roster-heading">
          {pick({
            'zh-TW': 'PARTY · 單人對戰陣容',
            en: 'PARTY · SOLO VS AI',
            ja: 'PARTY · ソロ対戦編成',
          })}
        </div>
        {rosterSeats.map((avId, idx) => {
          const isPlayer = idx === 0;
          const def = AVATAR_MAP[avId];
          return (
            <div
              key={`${idx}-${avId}`}
              className={`pc-roster-strip ${isPlayer ? 'pc-roster-strip--you' : 'pc-roster-strip--ai'}`}
              style={{ ['--pc-seat-color' as string]: def.accentColor }}
            >
              <span className={`pc-roster-slot-tag ${isPlayer ? 'pc-roster-slot-tag--you' : ''}`}>
                {isPlayer ? 'P1 · YOU' : `P${idx + 1} · AI`}
              </span>
              <AvatarBadge avatarId={avId} size="sm" isAi={!isPlayer} />
              <span className="pc-roster-name">{pick(def.name)}</span>
            </div>
          );
        })}
      </aside>

      {/* === LEFT / RIGHT CAROUSEL ARROWS === */}
      <button
        type="button"
        className="pc-carousel-arrow pc-carousel-arrow--left"
        onClick={() => stepCarousel(-1)}
        aria-label="Previous Game"
      >
        <ChevronLeft size={30} />
      </button>

      <button
        type="button"
        className="pc-carousel-arrow pc-carousel-arrow--right"
        onClick={() => stepCarousel(1)}
        aria-label="Next Game"
      >
        <ChevronRight size={30} />
      </button>

      {/* === BOTTOM-CENTER NO-PANEL FLOATING NEON GAME INFO === */}
      <section className="pc-cyber-game-info" aria-live="polite">
        <div className="pc-cyber-game-meta">
          <span className="pc-cyber-meta-index pc-tabular">
            {String(safeIndex + 1).padStart(2, '0')} / {String(filteredGames.length).padStart(2, '0')}
          </span>
          <span className="pc-cyber-meta-sep">·</span>
          <span className="pc-cyber-meta-players">{activeGame.playersBadge}</span>
          {activeMedal !== 'none' && (
            <>
              <span className="pc-cyber-meta-sep">·</span>
              <span className="pc-cyber-meta-medal">{MEDAL_DISPLAY[activeMedal]}</span>
            </>
          )}
        </div>

        <h1 className="pc-cyber-game-title">{pick(activeGame.title)}</h1>
        <p className="pc-cyber-game-desc">{pick(activeGame.subtitle)}</p>

        <div className="pc-cyber-play-row">
          <button
            type="button"
            className="pc-cyber-play-btn"
            onClick={() => handleLaunch(activeGame.id)}
          >
            <Play size={17} fill="currentColor" />
            <span>{pick({ 'zh-TW': 'PLAY · 開始對局', en: 'PLAY NOW', ja: 'PLAY · プレイ' })}</span>
          </button>
          <span className="pc-cyber-key-hint">
            {pick({
              'zh-TW': '← → 或滾輪切換 · Enter 開玩',
              en: '← → / Scroll to browse · Enter to play',
              ja: '← → / ホイールで選択 · Enterで開始',
            })}
          </span>
        </div>
      </section>

      {/* === BOTTOM-LEFT 2D ANIMATED TALKING MASCOT === */}
      <TalkingMascot
        avatarId={p1Avatar}
        activeGame={activeGame}
        lastMatch={lastMatch}
      />
    </div>
  );
};
