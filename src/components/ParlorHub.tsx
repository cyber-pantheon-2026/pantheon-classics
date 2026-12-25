import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  Crown,
  Dices,
  Gamepad2,
  Play,
  Radio,
  Settings,
  Sparkles,
  Swords,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { AVATAR_LIST, AVATAR_MAP } from '../data/avatars';
import { CATEGORY_LABELS, GAMES_CATALOG, GAME_MAP } from '../data/catalog';
import { useI18n } from '../i18n/I18nContext';
import { parlorAudio } from '../systems/audio';
import { sanitizeAvatarId, useClassicsMultiplayer } from '../systems/multiplayer';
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
import { MultiplayerModal } from './MultiplayerModal';
import { TalkingMascot, type LastMatchSummary } from './TalkingMascot';

export interface ParlorHubProps {
  save: ClassicsSaveData;
  lastMatch: LastMatchSummary | null;
  selectedCategory: 'all' | GameCategory;
  selectedGameId: GameId;
  onChangeCategory: (cat: 'all' | GameCategory) => void;
  onChangeSelectedGame: (gameId: GameId) => void;
  onSelectGame: (gameId: GameId) => void;
  onSetLocale: (loc: Locale) => void;
  onSetSeatAvatar: (seatIndex: number, avatarId: AvatarId) => void;
  onSetPlayerName: (name: string) => void;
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
  selectedCategory,
  selectedGameId,
  onChangeCategory,
  onChangeSelectedGame,
  onSelectGame,
  onSetLocale,
  onSetSeatAvatar,
  onSetPlayerName,
  onToggleMute,
  onOpenCloudModal,
}) => {
  const { locale, pick } = useI18n();
  const mp = useClassicsMultiplayer();

  const [charPickerOpen, setCharPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mpModalOpen, setMpModalOpen] = useState(false);

  const filteredGames = useMemo(
    () =>
      selectedCategory === 'all'
        ? GAMES_CATALOG
        : GAMES_CATALOG.filter((g) => g.category === selectedCategory),
    [selectedCategory],
  );

  const matchedIndex = filteredGames.findIndex((g) => g.id === selectedGameId);
  const safeIndex = matchedIndex >= 0 ? matchedIndex : 0;
  const activeGame = filteredGames[safeIndex] ?? filteredGames[0] ?? GAMES_CATALOG[0];

  // Track last synced game to prevent feedback loops
  const lastSyncedGameRef = useRef<GameId | null>(null);

  const jumpCarouselToGame = useCallback(
    (targetGameId: GameId) => {
      if (!GAME_MAP[targetGameId]) return;
      const inCurrent = filteredGames.some((g) => g.id === targetGameId);
      if (!inCurrent) {
        onChangeCategory('all');
      }
      onChangeSelectedGame(targetGameId);
    },
    [filteredGames, onChangeCategory, onChangeSelectedGame],
  );

  // Host broadcasts active 3D carousel selection to all guests in real time
  useEffect(() => {
    if (!mp.isOnline || !mp.isHost || !activeGame) return;
    if (lastSyncedGameRef.current === activeGame.id) return;
    lastSyncedGameRef.current = activeGame.id;
    mp.syncSelectedGame(activeGame.id);
  }, [activeGame, mp]);

  // Guest follows room.gameId immediately upon joining a room
  useEffect(() => {
    if (!mp.isOnline || mp.isHost || !mp.room?.gameId) return;
    jumpCarouselToGame(mp.room.gameId);
  }, [mp.isOnline, mp.isHost, mp.room?.code, mp.room?.gameId, jumpCarouselToGame]);

  // Guest listens to live `select_game` actions from Host's 3D carousel
  useEffect(() => {
    if (!mp.isOnline) return;
    return mp.onAction((env) => {
      if (env.payload?.kind === 'select_game' && typeof env.payload.gameId === 'string') {
        const targetId = env.payload.gameId as GameId;
        if (GAME_MAP[targetId] && !mp.isHost) {
          lastSyncedGameRef.current = targetId;
          jumpCarouselToGame(targetId);
        }
      }
    });
  }, [jumpCarouselToGame, mp]);

  // Reset sync cache when leaving room
  useEffect(() => {
    if (!mp.isOnline) {
      lastSyncedGameRef.current = null;
    }
  }, [mp.isOnline]);

  // Switch category cleanly and map selection by GameId (never stale index)
  const handleSelectCategory = (cat: 'all' | GameCategory) => {
    parlorAudio.unlock();
    parlorAudio.playUiClick();
    const nextList =
      cat === 'all'
        ? GAMES_CATALOG
        : GAMES_CATALOG.filter((g) => g.category === cat);
    onChangeCategory(cat);
    if (!nextList.some((g) => g.id === selectedGameId) && nextList[0]) {
      onChangeSelectedGame(nextList[0].id);
    }
  };

  const stepCarousel = useCallback(
    (delta: number) => {
      parlorAudio.unlock();
      parlorAudio.playUiClick();
      const len = filteredGames.length;
      if (len <= 0) return;
      const nextIdx = (safeIndex + delta + len) % len;
      const nextGame = filteredGames[nextIdx];
      if (nextGame) onChangeSelectedGame(nextGame.id);
    },
    [filteredGames, onChangeSelectedGame, safeIndex],
  );

  const handleLaunch = useCallback(
    (gameId: GameId) => {
      parlorAudio.unlock();
      parlorAudio.playUiClick();
      if (mp.isOnline && !mp.isHost) {
        setMpModalOpen(true);
        return;
      }
      onSelectGame(gameId);
    },
    [mp.isHost, mp.isOnline, onSelectGame],
  );

  // Keyboard navigation: ArrowLeft / ArrowRight / Enter
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (mpModalOpen) {
        if (e.key === 'Escape') setMpModalOpen(false);
        return;
      }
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
  }, [stepCarousel, activeGame, handleLaunch, charPickerOpen, settingsOpen, mpModalOpen]);

  // Distinct 4-seat solo roster OR dynamic online room roster (P1..P4 with online markers + AI auto-fill)
  const rosterEntries = useMemo(() => {
    if (mp.isOnline && mp.room) {
      const targetSeats = activeGame.autoFillTo4
        ? 4
        : activeGame.maxPlayers === 1
          ? 1
          : activeGame.maxPlayers === 2
            ? 2
            : Math.min(4, Math.max(2, activeGame.maxPlayers));

      const seatByIdx = new Map(mp.room.seats.map((s) => [s.seatIndex, s]));
      const used = new Set<AvatarId>();

      return Array.from({ length: targetSeats }, (_, idx) => {
        const remote = seatByIdx.get(idx);
        const isHuman = Boolean(remote && remote.connected && !remote.isBot && remote.socketId);
        const override = mp.seatOverrides[idx];
        let avatarId: AvatarId = isHuman
          ? sanitizeAvatarId(override?.avatarId ?? remote?.characterId, save.seatAvatars[idx] ?? 'gemini')
          : save.seatAvatars[idx] ?? AVATAR_LIST[idx % AVATAR_LIST.length].id;

        if (!isHuman && used.has(avatarId)) {
          const fallback = AVATAR_LIST.find((a) => !used.has(a.id))?.id ?? 'chatgpt';
          avatarId = fallback;
        }
        used.add(avatarId);

        const def = AVATAR_MAP[avatarId];
        const isSelf = isHuman && remote?.socketId === mp.mySocketId;
        const isHostSeat = isHuman && remote?.socketId === mp.room?.hostId;
        const displayName = isHuman
          ? override?.name?.trim() || remote?.name?.trim() || def.name[locale]
          : def.name[locale];

        return {
          seatIndex: idx,
          avatarId,
          accentColor: def.accentColor,
          isHuman,
          isSelf,
          isHostSeat,
          displayName,
        };
      });
    }

    // Solo (offline) roster: P1 (YOU) + P2/P3/P4 (AI)
    const p1 = save.seatAvatars[0];
    const used = new Set<AvatarId>([p1]);
    const list: AvatarId[] = [p1];
    for (let i = 1; i < 4; i++) {
      const candidate = save.seatAvatars[i];
      if (!used.has(candidate)) {
        used.add(candidate);
        list.push(candidate);
      } else {
        const fallback = AVATAR_LIST.find((a) => !used.has(a.id))?.id ?? 'chatgpt';
        used.add(fallback);
        list.push(fallback);
      }
    }

    return list.map((avatarId, idx) => {
      const def = AVATAR_MAP[avatarId];
      return {
        seatIndex: idx,
        avatarId,
        accentColor: def.accentColor,
        isHuman: idx === 0,
        isSelf: idx === 0,
        isHostSeat: false,
        displayName: def.name[locale],
      };
    });
  }, [activeGame, locale, mp.isOnline, mp.mySocketId, mp.room, mp.seatOverrides, save.seatAvatars]);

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
  const p1Avatar = save.seatAvatars[0];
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
          const chosen = filteredGames[idx];
          if (chosen) onChangeSelectedGame(chosen.id);
        }}
        onPokeCenterModel={() => {
          parlorAudio.unlock();
          parlorAudio.playUiClick();
        }}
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
                className={`pc-cyber-cat-btn ${selectedCategory === cat ? 'pc-cyber-cat-btn--active' : ''}`}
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
                    'zh-TW': '切換主角看板娘',
                    en: 'Switch Protagonist',
                    ja: 'メインキャラ変更',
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
                        if (mp.isOnline) {
                          mp.syncAvatarChange(av.id, save.seatNames[0] || undefined);
                        }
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

          {/* UNLOCKED Live Real-Time Multiplayer Button */}
          <button
            type="button"
            className={`pc-cyber-nav-btn ${mp.isOnline || mp.quickMatchSearching ? 'pc-cyber-nav-btn--online' : ''}`}
            aria-label={pick({ 'zh-TW': '多人連線', en: 'Multiplayer', ja: 'マルチプレイ' })}
            onClick={() => {
              parlorAudio.unlock();
              parlorAudio.playUiClick();
              setCharPickerOpen(false);
              setSettingsOpen(false);
              mp.clearError();
              setMpModalOpen(true);
            }}
          >
            {mp.isOnline || mp.quickMatchSearching ? (
              <Radio size={14} className="pc-mp-pulse-icon" />
            ) : (
              <Users size={14} />
            )}
            {mp.isOnline && mp.room ? (
              <span className="pc-tabular pc-mp-nav-live">
                {mp.room.code}
                {mp.pingMs !== null ? ` · ${mp.pingMs}ms` : ''}
              </span>
            ) : mp.quickMatchSearching ? (
              <span className="pc-tabular pc-mp-nav-live">
                {pick({
                  'zh-TW': `配對中 ${mp.quickMatchRemainingSec}s`,
                  en: `Matching ${mp.quickMatchRemainingSec}s`,
                  ja: `検索中 ${mp.quickMatchRemainingSec}s`,
                })}
              </span>
            ) : (
              <span className="pc-nav-label">
                {pick({
                  'zh-TW': '多人連線',
                  en: 'Multiplayer',
                  ja: 'マルチプレイ',
                })}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* === TOP-LEFT DYNAMIC PARTY ROSTER (SOLO VS AI / ONLINE ROOM) === */}
      <aside className="pc-party-roster-vertical" aria-label="Party Roster">
        <div className="pc-roster-heading">
          {mp.isOnline && mp.room ? (
            <span className="pc-roster-heading--online">
              <span className="pc-mp-online-dot" />
              {pick({
                'zh-TW': `線上房間 · ${mp.room.code}`,
                en: `ONLINE ROOM · ${mp.room.code}`,
                ja: `オンライン部屋 · ${mp.room.code}`,
              })}
              {mp.pingMs !== null && (
                <span className="pc-roster-ping pc-tabular">
                  <Wifi size={10} /> {mp.pingMs}ms
                </span>
              )}
            </span>
          ) : (
            pick({
              'zh-TW': '單人對戰陣容',
              en: 'SOLO PARTY VS AI',
              ja: 'ソロ対戦編成',
            })
          )}
        </div>

        {rosterEntries.map((entry) => {
          const slotLabel = mp.isOnline
            ? entry.isHuman
              ? `P${entry.seatIndex + 1}`
              : `P${entry.seatIndex + 1} · AI`
            : entry.isSelf
              ? 'P1 · YOU'
              : `P${entry.seatIndex + 1} · AI`;

          return (
            <div
              key={`${entry.seatIndex}-${entry.avatarId}-${entry.isHuman ? 'h' : 'a'}`}
              className={`pc-roster-strip ${entry.isSelf ? 'pc-roster-strip--you' : entry.isHuman ? 'pc-roster-strip--online' : 'pc-roster-strip--ai'}`}
              style={{ ['--pc-seat-color' as string]: entry.accentColor }}
            >
              <span className={`pc-roster-slot-tag ${entry.isSelf || entry.isHuman ? 'pc-roster-slot-tag--you' : ''}`}>
                {mp.isOnline && entry.isHuman && <span className="pc-mp-online-dot pc-mp-online-dot--xs" />}
                {slotLabel}
              </span>
              <AvatarBadge avatarId={entry.avatarId} size="sm" isAi={!entry.isHuman} />
              <span className="pc-roster-name">{entry.displayName}</span>
              {mp.isOnline && entry.isHostSeat && (
                <span className="pc-roster-mini-badge pc-roster-mini-badge--host">
                  <Crown size={9} />
                  {pick({ 'zh-TW': '房主', en: 'HOST', ja: '主' })}
                </span>
              )}
              {mp.isOnline && entry.isSelf && (
                <span className="pc-roster-mini-badge pc-roster-mini-badge--you">
                  {pick({ 'zh-TW': '你', en: 'YOU', ja: '自' })}
                </span>
              )}
            </div>
          );
        })}
      </aside>

      {/* === LIVE STATUS TOAST === */}
      {mp.statusToast && (
        <div
          className={`pc-mp-toast pc-mp-toast--${mp.statusToast.tone}`}
          data-testid="pc-mp-toast"
          role="status"
        >
          <span>{pick(mp.statusToast.message)}</span>
        </div>
      )}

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
            data-testid="pc-start-match-btn"
            data-active-game={activeGame.id}
            onClick={() => handleLaunch(activeGame.id)}
          >
            <Play size={17} fill="currentColor" />
            <span>
              {mp.isOnline
                ? mp.isHost
                  ? pick({ 'zh-TW': '全員開始對局', en: 'LAUNCH MATCH', ja: '全員で対局開始' })
                  : pick({ 'zh-TW': '查看多人房間', en: 'VIEW ROOM', ja: 'ルームを見る' })
                : pick({ 'zh-TW': '開始對局', en: 'PLAY NOW', ja: 'プレイ開始' })}
            </span>
          </button>
          <span className="pc-cyber-key-hint">
            {mp.isOnline && !mp.isHost
              ? pick({
                  'zh-TW': '已同步房主展示台 · 等待房主開局',
                  en: 'Synced with host carousel · Waiting for host to launch',
                  ja: 'ホストの選択に同期中 · 開始を待っています',
                })
              : pick({
                  'zh-TW': '方向鍵或滾輪切換 · Enter 開玩',
                  en: 'Arrow keys / Scroll to browse · Enter to play',
                  ja: '矢印キー / ホイールで選択 · Enterで開始',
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

      {/* === CYBERPUNK NEON CAFE MULTIPLAYER PANEL === */}
      {mpModalOpen && (
        <MultiplayerModal
          activeGame={activeGame}
          playerAvatar={p1Avatar}
          initialPlayerName={save.seatNames[0] ?? ''}
          onSavePlayerName={onSetPlayerName}
          onLaunchGame={handleLaunch}
          onClose={() => setMpModalOpen(false)}
        />
      )}
    </div>
  );
};
