import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Crown,
  HelpCircle,
  Radio,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { parlorAudio } from '../systems/audio';
import { useClassicsMultiplayer } from '../systems/multiplayer';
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
  const mp = useClassicsMultiplayer();
  const [showRules, setShowRules] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);

  useEffect(() => {
    if (!confirmExitOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setConfirmExitOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmExitOpen]);

  return (
    <div className="pc-table-viewport">
      <header className="pc-table-topbar">
        <div className="pc-table-topbar__left">
          <button
            type="button"
            className="pc-btn pc-btn--sm"
            data-testid="pc-exit-game-btn"
            onClick={() => {
              parlorAudio.playUiClick();
              setConfirmExitOpen(true);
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
            {mp.isOnline && mp.room && (
              <span className="pc-online-pill pc-tabular" title={mp.room.code}>
                <Radio size={11} className="pc-mp-pulse-icon" />
                <span>{mp.room.code}</span>
                {mp.pingMs !== null && <span>· {mp.pingMs}ms</span>}
                <span>· P{mp.mySeatIndex + 1}</span>
                {mp.isHost && <Crown size={11} className="pc-online-pill__crown" />}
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
              active={mp.isOnline && seat.seatIndex === mp.mySeatIndex}
              label={
                mp.isOnline && seat.seatIndex === mp.mySeatIndex
                  ? `${seat.name} ★`
                  : seat.name
              }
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
        {mp.statusToast && (
          <div
            className={`pc-mp-toast pc-mp-toast--table pc-mp-toast--${mp.statusToast.tone}`}
            data-testid="pc-mp-toast"
            role="status"
          >
            <span>{pick(mp.statusToast.message)}</span>
          </div>
        )}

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
                    ? pick({ 'zh-TW': '✦ 勝利！ ✦', en: '✦ VICTORY! ✦', ja: '✦ 勝利！ ✦' })
                    : result.outcome === 'draw'
                      ? pick({ 'zh-TW': '✦ 平手 ✦', en: '✦ DRAW ✦', ja: '✦ 引き分け ✦' })
                      : pick({ 'zh-TW': '✦ 對局結束 ✦', en: '✦ MATCH COMPLETE ✦', ja: '✦ 対局終了 ✦' })}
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
                  {mp.isOnline
                    ? pick({ 'zh-TW': '全員再戰', en: 'Rematch', ja: '再戦する' })
                    : pick({ 'zh-TW': '再來一局', en: 'Play Again', ja: 'もう一局' })}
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
        {confirmExitOpen && (
          <div
            className="pc-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pc-exit-confirm-title"
            data-testid="pc-exit-confirm-modal"
            onClick={() => setConfirmExitOpen(false)}
          >
            <div className="pc-modal-card pc-exit-modal-card" onClick={(e) => e.stopPropagation()}>
              <div className="pc-modal-head">
                <div id="pc-exit-confirm-title" className="pc-modal-title">
                  <AlertTriangle size={18} />
                  <span>
                    {pick({
                      'zh-TW': '確定要離開目前對局嗎？',
                      en: 'Leave Current Match?',
                      ja: '現在の対局を終了しますか？',
                    })}
                  </span>
                </div>
              </div>
              <p className="pc-modal-desc">
                {pick({
                  'zh-TW': `即將離開「${pick(game.title)}」並返回 3D 沙龍大廳，目前尚未結算的進度將不會保存。`,
                  en: `You are about to exit "${pick(game.title)}" and return to the 3D Salon Hub. Unfinished match progress will not be saved.`,
                  ja: `「${pick(game.title)}」を終了して 3D サロンへ戻ります。進行中の対局データは保存されません。`,
                })}
              </p>
              <div className="pc-modal-row">
                <button
                  type="button"
                  className="pc-btn"
                  data-testid="pc-exit-cancel-btn"
                  onClick={() => {
                    parlorAudio.playUiClick();
                    setConfirmExitOpen(false);
                  }}
                >
                  {pick({ 'zh-TW': '繼續遊玩', en: 'Stay', ja: '続ける' })}
                </button>
                <button
                  type="button"
                  className="pc-btn pc-btn--danger"
                  data-testid="pc-exit-confirm-btn"
                  onClick={() => {
                    parlorAudio.playUiClick();
                    setConfirmExitOpen(false);
                    onBack();
                  }}
                >
                  {pick({ 'zh-TW': '確定離開', en: 'Leave Game', ja: '退出する' })}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
