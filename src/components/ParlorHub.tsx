import React, { useMemo, useState } from 'react';
import {
  Cloud,
  Crown,
  Dices,
  Gamepad2,
  Lock,
  Sparkles,
  Swords,
  Trophy,
  Users,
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
  GameMeta,
  Locale,
  MedalTier,
} from '../types/classics';
import { AvatarBadge } from './AvatarBadge';

export interface ParlorHubProps {
  save: ClassicsSaveData;
  onSelectGame: (gameId: GameId) => void;
  onSetLocale: (loc: Locale) => void;
  onSetHumanCount: (n: 1 | 2 | 3 | 4) => void;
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
  none: '○',
  bronze: '🥉',
  silver: '🥈',
  gold: '🥇',
};

const ICON_EMOJI: Record<string, string> = {
  grid: '⚫',
  disc: '⚪',
  crown: '♚',
  circle_dot: '🟡',
  gem: '💎',
  plane: '✈️',
  spade: '♠️',
  club: '♣️',
  diamond: '♦️',
  layers: '🃏',
  smile: '🎭',
  sparkles: '✨',
  dice: '🎲',
  mahjong: '🀄',
  flower: '🎴',
  domino: '🁣',
  hash: '🔢',
  bomb: '💣',
  zap: '🏒',
  target: '🎱',
  bowling: '🎳',
  crosshair: '🎯',
  cards: '🃏',
  fish: '🎣',
};

export const ParlorHub: React.FC<ParlorHubProps> = ({
  save,
  onSelectGame,
  onSetLocale,
  onSetHumanCount,
  onSetSeatAvatar,
  onToggleMute,
  onOpenCloudModal,
}) => {
  const { locale, pick } = useI18n();
  const [category, setCategory] = useState<'all' | GameCategory>('all');
  const [editingSeat, setEditingSeat] = useState<number | null>(null);

  const filteredGames = useMemo(
    () =>
      category === 'all'
        ? GAMES_CATALOG
        : GAMES_CATALOG.filter((g) => g.category === category),
    [category],
  );

  const medalStats = useMemo(() => {
    let gold = 0;
    let silver = 0;
    let bronze = 0;
    let totalWins = 0;
    for (const rec of Object.values(save.progress)) {
      if (!rec) continue;
      totalWins += rec.wins;
      if (rec.medal === 'gold') gold += 1;
      else if (rec.medal === 'silver') silver += 1;
      else if (rec.medal === 'bronze') bronze += 1;
    }
    return { gold, silver, bronze, totalMedals: gold + silver + bronze, totalWins };
  }, [save.progress]);

  const handleCardLaunch = (game: GameMeta) => {
    parlorAudio.unlock();
    parlorAudio.playUiClick();
    onSelectGame(game.id);
  };

  return (
    <div className="pc-hub-shell">
      <div className="pc-hub-bg" aria-hidden="true" />

      <div className="pc-hub-container">
        {/* Top Salon Utility Bar */}
        <header className="pc-topbar">
          <div className="pc-brand">
            <span className="pc-brand__crest">✦</span>
            <div>
              <div className="pc-brand__kicker">CYBER PANTHEON ASTRAL SALON</div>
              <h1 className="pc-brand__title">
                {pick({
                  'zh-TW': 'Pantheon Classics · 星界經典桌上沙龍',
                  en: 'Pantheon Classics · Astral Parlor Collection',
                  ja: 'Pantheon Classics · 星界クラシックサロン',
                })}
              </h1>
            </div>
          </div>

          <div className="pc-topbar__controls">
            {/* Disabled Online Multiplayer Room Preview */}
            <button
              type="button"
              className="pc-btn pc-btn--sm pc-btn--disabled-soon"
              disabled
              title={pick({
                'zh-TW': 'Cloudflare Workers + Durable Objects 4 人即時連線房即將開放！',
                en: 'Cloudflare Workers + Durable Objects 4-Player Online Rooms coming soon!',
                ja: '4人オンラインルーム近日公開予定！',
              })}
            >
              <Lock size={13} />
              <span>
                {pick({
                  'zh-TW': '多人連線 [SOON]',
                  en: 'Online Rooms [SOON]',
                  ja: 'オンライン [SOON]',
                })}
              </span>
            </button>

            <button
              type="button"
              className={`pc-btn pc-btn--sm ${isCloudConnected() ? 'pc-btn--active' : ''}`}
              onClick={() => {
                parlorAudio.playUiClick();
                onOpenCloudModal();
              }}
            >
              <Cloud size={14} />
              <span>
                {pick({ 'zh-TW': '雲端存檔', en: 'Cloud Save', ja: 'クラウド保存' })}
              </span>
            </button>

            <div className="pc-locale-group" role="group" aria-label="Language">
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

            <button
              type="button"
              className="pc-icon-btn"
              onClick={() => {
                parlorAudio.unlock();
                onToggleMute();
              }}
              aria-label="Toggle Sound"
            >
              {save.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
          </div>
        </header>

        {/* Party Roster & Auto-Fill AI Panel + Medal Summary */}
        <section className="pc-party-bar">
          <div className="pc-party-bar__left">
            <div className="pc-party-bar__head">
              <div className="pc-party-bar__label">
                <Users size={15} />
                <span>
                  {pick({
                    'zh-TW': '沙龍派對席次（1–4P · 空位自動補 AI 娘！）',
                    en: 'Parlor Party (1–4P · Empty seats auto-fill with AI Girls!)',
                    ja: 'パーティ席（1〜4人 · 空席はAI娘が自動補充！）',
                  })}
                </span>
              </div>

              <div className="pc-human-count" role="group" aria-label="Player Count">
                {([1, 2, 3, 4] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    className={`pc-count-btn ${save.humanCount === cnt ? 'pc-count-btn--active' : ''}`}
                    onClick={() => {
                      parlorAudio.playUiClick();
                      onSetHumanCount(cnt);
                    }}
                  >
                    {cnt}P
                  </button>
                ))}
              </div>
            </div>

            <div className="pc-seats-row">
              {[0, 1, 2, 3].map((idx) => {
                const isAi = idx >= save.humanCount;
                const avId = save.seatAvatars[idx];
                const avDef = AVATAR_MAP[avId];
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`pc-seat-card ${editingSeat === idx ? 'pc-seat-card--editing' : ''}`}
                    onClick={() => {
                      parlorAudio.playUiClick();
                      setEditingSeat((prev) => (prev === idx ? null : idx));
                    }}
                  >
                    <AvatarBadge
                      avatarId={avId}
                      size="sm"
                      isAi={isAi}
                      label={isAi ? `AI · ${pick(avDef.name)}` : `P${idx + 1} · ${pick(avDef.name)}`}
                      sublabel={pick({
                        'zh-TW': '點擊更換頭像',
                        en: 'Click to change',
                        ja: 'クリックで変更',
                      })}
                    />
                  </button>
                );
              })}
            </div>

            {editingSeat !== null && (
              <div className="pc-avatar-picker">
                <span className="pc-avatar-picker__hint">
                  {pick({
                    'zh-TW': `為第 ${editingSeat + 1} 席挑選 AI 娘頭像：`,
                    en: `Choose avatar for Seat ${editingSeat + 1}:`,
                    ja: `席 ${editingSeat + 1} のアバターを選択：`,
                  })}
                </span>
                <div className="pc-avatar-picker__grid">
                  {AVATAR_LIST.map((av) => (
                    <button
                      key={av.id}
                      type="button"
                      className={`pc-avatar-choice ${
                        save.seatAvatars[editingSeat] === av.id ? 'pc-avatar-choice--selected' : ''
                      }`}
                      onClick={() => {
                        parlorAudio.playUiClick();
                        onSetSeatAvatar(editingSeat, av.id);
                        setEditingSeat(null);
                      }}
                    >
                      <AvatarBadge avatarId={av.id} size="sm" label={pick(av.name)} />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="pc-trophy-summary">
            <div className="pc-trophy-summary__title">
              <Trophy size={16} />
              <span>
                {pick({
                  'zh-TW': '星界獎章進度',
                  en: 'SALON MEDALS',
                  ja: 'サロン勲章',
                })}
              </span>
            </div>
            <div className="pc-trophy-summary__counts">
              <span className="pc-tabular">🥇 {medalStats.gold}</span>
              <span className="pc-tabular">🥈 {medalStats.silver}</span>
              <span className="pc-tabular">🥉 {medalStats.bronze}</span>
            </div>
            <div className="pc-trophy-summary__sub pc-tabular">
              {medalStats.totalMedals} / 24 · {medalStats.totalWins}{' '}
              {pick({ 'zh-TW': '勝', en: 'Wins', ja: '勝' })}
            </div>
          </div>
        </section>

        {/* Category Filter Tabs */}
        <nav className="pc-category-tabs" aria-label="Game Categories">
          {CATEGORY_TABS.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`pc-cat-tab ${category === cat ? 'pc-cat-tab--active' : ''}`}
              onClick={() => {
                parlorAudio.playUiClick();
                setCategory(cat);
              }}
            >
              {cat === 'all' && <Sparkles size={15} />}
              {cat === 'strategy' && <Crown size={15} />}
              {cat === 'cards' && <Swords size={15} />}
              {cat === 'tabletop' && <Dices size={15} />}
              {cat === 'arcade' && <Gamepad2 size={15} />}
              <span>{pick(CATEGORY_LABELS[cat])}</span>
            </button>
          ))}
        </nav>

        {/* 24 Classic Games Grid */}
        <main className="pc-games-grid">
          {filteredGames.map((game) => {
            const rec = save.progress[game.id];
            const medal: MedalTier = rec?.medal ?? 'none';
            return (
              <button
                key={game.id}
                type="button"
                className="pc-game-card"
                style={{ ['--pc-card-accent' as string]: game.accentColor }}
                onClick={() => handleCardLaunch(game)}
              >
                <div className="pc-game-card__top">
                  <span className="pc-game-card__icon" aria-hidden="true">
                    {ICON_EMOJI[game.iconKey] ?? '✦'}
                  </span>
                  <div className="pc-game-card__badges">
                    <span className="pc-players-pill">{game.playersBadge}</span>
                    <span
                      className={`pc-medal-badge pc-medal-badge--${medal}`}
                      title={medal}
                    >
                      {MEDAL_DISPLAY[medal]}
                    </span>
                  </div>
                </div>

                <div className="pc-game-card__title">{pick(game.title)}</div>
                <div className="pc-game-card__sub">{pick(game.subtitle)}</div>

                <div className="pc-game-card__foot">
                  <span className="pc-game-card__rule-hint">{pick(game.rules)}</span>
                </div>
              </button>
            );
          })}
        </main>
      </div>
    </div>
  );
};
