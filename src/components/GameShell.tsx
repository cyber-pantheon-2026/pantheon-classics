import React, { useState } from 'react';
import { ArrowLeft, HelpCircle, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { parlorAudio } from '../systems/audio';
import type { GameMeta, GameResultPayload, MedalTier, PartySeat } from '../types/classics';
import { AvatarBadge } from './AvatarBadge';

export interface GameShellProps {
  game: GameMeta;
  seats: PartySeat[];
  medal: MedalTier;
  muted: boolean;
  result: GameResultPayload | null;
  onBack: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  children: React.ReactNode;
}

const MEDAL_LABEL: Record<MedalTier, { icon: string; color: string }> = {
  none: { icon: '', color: '#94a3b8' },
  bronze: { icon: '🥉', color: '#d97706' },
  silver: { icon: '🥈', color: '#cbd5e1' },
  gold: { icon: '🥇', color: '#fbbf24' },
};

export const GameShell: React.FC<GameShellProps> = ({
  game,
  seats,
  medal,
  muted,
  result,
  onBack,
  onRestart,
  onToggleMute,
  children,
}) => {
  const { pick } = useI18n();
  const [showRules, setShowRules] = useState(false);

  return (
    <div className="pc-table-viewport">
      <header className="pc-table-topbar">
        <div className="pc-table-topbar__left">
          <button
            type="button"
            className="pc-btn pc-btn--sm"
            onClick={() => {
              parlorAudio.playUiClick();
              onBack();
            }}
          >
            <ArrowLeft size={15} />
            <span>{pick({ 'zh-TW': '返回沙龍', en: 'Salon', ja: 'サロンへ' })}</span>
          </button>

          <div className="pc-table-title-group">
            <h1 className="pc-table-title">{pick(game.title)}</h1>
            <span className="pc-players-pill">{game.playersBadge}</span>
            {medal !== 'none' && (
              <span className="pc-medal-chip" title={medal}>
                {MEDAL_LABEL[medal].icon}
              </span>
            )}
          </div>
        </div>

        <div className="pc-table-seats-strip">
          {seats.map((seat) => (
            <AvatarBadge
              key={seat.seatIndex}
              avatarId={seat.avatarId}
              size="sm"
              isAi={seat.isAi}
              label={seat.name}
            />
          ))}
        </div>

        <div className="pc-table-topbar__right">
          <button
            type="button"
            className={`pc-btn pc-btn--sm ${showRules ? 'pc-btn--active' : ''}`}
            aria-label={pick({ 'zh-TW': '規則', en: 'Rules', ja: 'ルール' })}
            onClick={() => {
              parlorAudio.playUiClick();
              setShowRules((v) => !v);
            }}
          >
            <HelpCircle size={15} />
            <span className="pc-topbar-btn-label">{pick({ 'zh-TW': '規則', en: 'Rules', ja: 'ルール' })}</span>
          </button>

          <button
            type="button"
            className="pc-btn pc-btn--sm"
            aria-label={pick({ 'zh-TW': '重開', en: 'Restart', ja: 'やり直す' })}
            onClick={() => {
              parlorAudio.playUiClick();
              onRestart();
            }}
          >
            <RotateCcw size={15} />
            <span className="pc-topbar-btn-label">{pick({ 'zh-TW': '重開', en: 'Restart', ja: 'やり直す' })}</span>
          </button>

          <button
            type="button"
            className="pc-icon-btn"
            onClick={() => {
              parlorAudio.unlock();
              onToggleMute();
            }}
            aria-label="Toggle Audio"
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </header>

      {showRules && (
        <div className="pc-rules-drawer">
          <strong>{pick({ 'zh-TW': '✦ 玩法規則：', en: '✦ How to Play: ', ja: '✦ ルール：' })}</strong>
          <span>{pick(game.rules)}</span>
        </div>
      )}

      <main className="pc-felt-stage">
        <div className="pc-felt-stage__inner">{children}</div>

        {result && (
          <div className="pc-result-banner" role="status">
            <div className="pc-result-banner__card">
              <div className="pc-result-banner__icon">
                <Trophy size={26} />
              </div>
              <div className="pc-result-banner__body">
                <div className="pc-result-banner__headline">
                  {result.outcome === 'win'
                    ? pick({ 'zh-TW': '✦ 勝利！VICTORY ✦', en: '✦ VICTORY! ✦', ja: '✦ 勝利！VICTORY ✦' })
                    : result.outcome === 'draw'
                      ? pick({ 'zh-TW': '✦ 平手 · DRAW ✦', en: '✦ DRAW ✦', ja: '✦ 引き分け · DRAW ✦' })
                      : pick({ 'zh-TW': '✦ 對局結束 · MATCH COMPLETE ✦', en: '✦ MATCH COMPLETE ✦', ja: '✦ 対局終了 ✦' })}
                </div>
                <div className="pc-result-banner__summary">{pick(result.summary)}</div>
              </div>
              <div className="pc-result-banner__actions">
                <button
                  type="button"
                  className="pc-btn pc-btn--gold pc-btn--sm"
                  onClick={() => {
                    parlorAudio.playUiClick();
                    onRestart();
                  }}
                >
                  <RotateCcw size={14} />
                  {pick({ 'zh-TW': '再來一局', en: 'Play Again', ja: 'もう一局' })}
                </button>
                <button
                  type="button"
                  className="pc-btn pc-btn--sm"
                  onClick={() => {
                    parlorAudio.playUiClick();
                    onBack();
                  }}
                >
                  {pick({ 'zh-TW': '回沙龍大廳', en: 'Salon Hub', ja: 'サロンへ' })}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
