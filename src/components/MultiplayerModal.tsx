import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  LogOut,
  Play,
  Plus,
  Radio,
  Users,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { AVATAR_LIST, AVATAR_MAP } from '../data/avatars';
import { GAME_MAP } from '../data/catalog';
import { useI18n } from '../i18n/I18nContext';
import { parlorAudio } from '../systems/audio';
import { sanitizeAvatarId, useClassicsMultiplayer } from '../systems/multiplayer';
import type { AvatarId, GameId, GameMeta } from '../types/classics';
import { AvatarBadge } from './AvatarBadge';

export interface MultiplayerModalProps {
  activeGame: GameMeta;
  playerAvatar: AvatarId;
  initialPlayerName: string;
  onSavePlayerName: (name: string) => void;
  onLaunchGame: (gameId: GameId) => void;
  onClose: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  activeGame,
  playerAvatar,
  initialPlayerName,
  onSavePlayerName,
  onLaunchGame,
  onClose,
}) => {
  const { locale, pick } = useI18n();
  const mp = useClassicsMultiplayer();

  const defaultName =
    initialPlayerName.trim() || AVATAR_MAP[playerAvatar]?.name[locale] || 'Player';

  const [playerName, setPlayerName] = useState(defaultName);
  const [joinCode, setJoinCode] = useState('');
  const [busyAction, setBusyAction] = useState<'create' | 'join' | 'quick' | 'leave' | null>(null);
  const [copied, setCopied] = useState(false);

  const selectedRoomGame = mp.room?.gameId ? GAME_MAP[mp.room.gameId] ?? activeGame : activeGame;
  const maxSeatsForGame = Math.min(4, Math.max(2, selectedRoomGame.maxPlayers));

  const handleNameChange = (val: string) => {
    setPlayerName(val);
    onSavePlayerName(val);
  };

  const handleCreate = async () => {
    parlorAudio.unlock();
    parlorAudio.playUiClick();
    setBusyAction('create');
    const cleanName = playerName.trim() || defaultName;
    onSavePlayerName(cleanName);
    await mp.createRoom({
      gameId: activeGame.id,
      maxSeats: Math.min(4, Math.max(2, activeGame.maxPlayers)),
      playerName: cleanName,
      characterId: playerAvatar,
      meta: { locale },
    });
    setBusyAction(null);
  };

  const handleJoin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    parlorAudio.unlock();
    parlorAudio.playUiClick();
    setBusyAction('join');
    const cleanName = playerName.trim() || defaultName;
    onSavePlayerName(cleanName);
    await mp.joinRoom({
      code: joinCode,
      playerName: cleanName,
      characterId: playerAvatar,
    });
    setBusyAction(null);
  };

  const handleQuickMatch = async () => {
    parlorAudio.unlock();
    parlorAudio.playUiClick();
    setBusyAction('quick');
    const cleanName = playerName.trim() || defaultName;
    onSavePlayerName(cleanName);
    await mp.quickMatch({
      gameId: activeGame.id,
      maxSeats: Math.min(4, Math.max(2, activeGame.maxPlayers)),
      playerName: cleanName,
      characterId: playerAvatar,
    });
    setBusyAction(null);
  };

  const handleLeave = async () => {
    parlorAudio.playUiClick();
    setBusyAction('leave');
    await mp.leaveRoom();
    setBusyAction(null);
  };

  const handleCopyCode = async () => {
    if (!mp.room?.code) return;
    parlorAudio.playUiClick();
    try {
      await navigator.clipboard.writeText(mp.room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback copy
      const input = document.createElement('input');
      input.value = mp.room.code;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleStartMatch = async () => {
    parlorAudio.playUiClick();
    onClose();
    onLaunchGame(activeGame.id);
  };

  // Build seat cards capped to active game's max seats (up to 4)
  const roomSeatSlots = useMemo(() => {
    if (!mp.room) return [];
    const target = selectedRoomGame.autoFillTo4
      ? 4
      : Math.min(4, Math.max(selectedRoomGame.maxPlayers, 2));
    const seatByIdx = new Map(mp.room.seats.map((s) => [s.seatIndex, s]));
    const usedAvatars = new Set<AvatarId>();

    return Array.from({ length: target }, (_, idx) => {
      const remote = seatByIdx.get(idx);
      const isHuman = Boolean(remote && remote.connected && !remote.isBot && remote.socketId);
      const override = mp.seatOverrides[idx];
      let avatarId: AvatarId = isHuman
        ? sanitizeAvatarId(override?.avatarId ?? remote?.characterId, 'gemini')
        : AVATAR_LIST[idx % AVATAR_LIST.length].id;

      if (!isHuman && usedAvatars.has(avatarId)) {
        const nextUnused = AVATAR_LIST.find((a) => !usedAvatars.has(a.id));
        if (nextUnused) avatarId = nextUnused.id;
      }
      usedAvatars.add(avatarId);

      const isSelf = isHuman && remote?.socketId === mp.mySocketId;
      const isHostSeat = isHuman && remote?.socketId === mp.room?.hostId;
      const name = isHuman
        ? override?.name?.trim() || remote?.name?.trim() || `P${idx + 1}`
        : AVATAR_MAP[avatarId].name[locale];

      return {
        seatIndex: idx,
        isHuman,
        isSelf,
        isHostSeat,
        avatarId,
        name,
      };
    });
  }, [locale, mp.mySocketId, mp.room, mp.seatOverrides, selectedRoomGame]);

  const busy = busyAction !== null || mp.connecting;

  return (
    <div className="pc-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="pc-modal-card pc-mp-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pc-modal-head">
          <div className="pc-modal-title">
            <Radio size={18} className="pc-mp-pulse-icon" />
            <span>
              {pick({
                'zh-TW': '即時多人連線大廳',
                en: 'Live Multiplayer Lounge',
                ja: 'リアルタイム対戦ロビー',
              })}
            </span>
          </div>
          <button type="button" className="pc-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {!mp.room ? (
          <div className="pc-mp-body">
            <p className="pc-modal-desc">
              {pick({
                'zh-TW': `當前 3D 展示遊戲：${pick(activeGame.title)}（${activeGame.playersBadge}）。空位將由 AI 娘自動補齊，房主切換展示台時全員同步！`,
                en: `Selected game: ${pick(activeGame.title)} (${activeGame.playersBadge}). Empty seats auto-fill with AI girls, and guests follow the host's 3D carousel live!`,
                ja: `選択中のゲーム：${pick(activeGame.title)}（${activeGame.playersBadge}）。空席はAIが自動補充され、ホストの3D選択に全員が同期します！`,
              })}
            </p>

            {/* Player Nickname Input */}
            <label className="pc-mp-field">
              <span className="pc-mp-label">
                {pick({
                  'zh-TW': '玩家暱稱',
                  en: 'Player Nickname',
                  ja: 'プレイヤー名',
                })}
              </span>
              <div className="pc-mp-nick-row">
                <AvatarBadge avatarId={playerAvatar} size="sm" />
                <input
                  type="text"
                  className="pc-mp-input"
                  maxLength={20}
                  value={playerName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder={pick({
                    'zh-TW': '輸入對戰暱稱…',
                    en: 'Enter nickname…',
                    ja: 'ニックネームを入力…',
                  })}
                />
              </div>
            </label>

            {/* Primary Actions: Create Room + Quick Match */}
            <div className="pc-mp-action-grid">
              <button
                type="button"
                className="pc-btn pc-btn--gold"
                disabled={busy}
                onClick={handleCreate}
              >
                <Plus size={16} />
                <span>
                  {busyAction === 'create'
                    ? pick({ 'zh-TW': '建立中…', en: 'Creating…', ja: '作成中…' })
                    : pick({ 'zh-TW': '建立私人房間', en: 'Create Room', ja: 'ルームを作成' })}
                </span>
              </button>

              <button
                type="button"
                className="pc-btn pc-btn--active"
                disabled={busy}
                onClick={handleQuickMatch}
              >
                <Zap size={15} />
                <span>
                  {busyAction === 'quick'
                    ? pick({ 'zh-TW': '配對中…', en: 'Matching…', ja: 'マッチング中…' })
                    : pick({ 'zh-TW': '快速配對', en: 'Quick Match', ja: 'クイックマッチ' })}
                </span>
              </button>
            </div>

            {/* Join by 5-Char Code */}
            <form className="pc-mp-join-form" onSubmit={handleJoin}>
              <input
                type="text"
                className="pc-mp-input pc-mp-code-input pc-tabular"
                maxLength={8}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder={pick({
                  'zh-TW': '輸入 5 碼房號',
                  en: '5-CHAR CODE',
                  ja: '5桁コード入力',
                })}
                aria-label="Room Code"
              />
              <button
                type="submit"
                className="pc-btn"
                disabled={busy || joinCode.trim().length < 3}
              >
                <Users size={15} />
                <span>
                  {busyAction === 'join'
                    ? pick({ 'zh-TW': '加入中…', en: 'Joining…', ja: '参加中…' })
                    : pick({ 'zh-TW': '加入房間', en: 'Join Room', ja: 'ルーム参加' })}
                </span>
              </button>
            </form>

            {mp.error && <div className="pc-mp-error">{pick(mp.error)}</div>}
          </div>
        ) : (
          <div className="pc-mp-body">
            {/* Live Room Header Card */}
            <div className="pc-mp-room-banner">
              <div className="pc-mp-room-code-block">
                <span className="pc-mp-label">
                  {pick({ 'zh-TW': '房間代碼', en: 'Room Code', ja: 'ルームコード' })}
                </span>
                <div className="pc-mp-code-row">
                  <span className="pc-mp-code-value pc-tabular">{mp.room.code}</span>
                  <button
                    type="button"
                    className="pc-btn pc-btn--sm"
                    onClick={handleCopyCode}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    <span>
                      {copied
                        ? pick({ 'zh-TW': '已複製', en: 'Copied', ja: 'コピー済' })
                        : pick({ 'zh-TW': '複製房號', en: 'Copy Code', ja: 'コピー' })}
                    </span>
                  </button>
                </div>
              </div>

              <div className="pc-mp-room-meta">
                <span className="pc-mp-ping-chip pc-tabular">
                  <Wifi size={13} />
                  {mp.pingMs !== null ? `${mp.pingMs} ms` : '…'}
                </span>
                <span className="pc-mp-role-chip">
                  {mp.isHost ? <Crown size={12} /> : <Users size={12} />}
                  {mp.isHost
                    ? pick({ 'zh-TW': '房主', en: 'Host', ja: 'ホスト' })
                    : pick({ 'zh-TW': '成員', en: 'Guest', ja: 'ゲスト' })}
                </span>
              </div>
            </div>

            {/* Active Synced Game Info */}
            <div className="pc-mp-game-strip">
              <span className="pc-mp-label">
                {pick({ 'zh-TW': '目前同步遊戲', en: 'Synced Game', ja: '同期中のゲーム' })}
              </span>
              <div className="pc-mp-game-strip__row">
                <strong>{pick(selectedRoomGame.title)}</strong>
                <span className="pc-players-pill">
                  {mp.room.humanCount} / {maxSeatsForGame}
                </span>
              </div>
              <span className="pc-mp-hint">
                {mp.isHost
                  ? pick({
                      'zh-TW': '在後方 3D 展示台切換遊戲時，房內所有成員會即時跟隨滑動！',
                      en: 'Browse the 3D carousel behind this panel to sync every guest in real time!',
                      ja: '後ろの3Dカルーセルを切り替えると全員の画面がリアルタイムで同期します！',
                    })
                  : pick({
                      'zh-TW': '等待房主選擇遊戲並按下開始對局…',
                      en: 'Following host selection — waiting for host to launch…',
                      ja: 'ホストのゲーム選択と開始を待っています…',
                    })}
              </span>
            </div>

            {/* Live Room Seats List (P1..P4 with AI Auto-Fill) */}
            <div className="pc-mp-seats-list">
              {roomSeatSlots.map((slot) => (
                <div
                  key={slot.seatIndex}
                  className={`pc-mp-seat-row ${slot.isSelf ? 'pc-mp-seat-row--self' : ''} ${!slot.isHuman ? 'pc-mp-seat-row--ai' : ''}`}
                >
                  <div className="pc-mp-seat-left">
                    <span className="pc-mp-seat-idx pc-tabular">P{slot.seatIndex + 1}</span>
                    <AvatarBadge avatarId={slot.avatarId} size="sm" isAi={!slot.isHuman} />
                    <div className="pc-mp-seat-name-wrap">
                      <span className="pc-mp-seat-name">{slot.name}</span>
                      <div className="pc-mp-seat-badges">
                        {slot.isHostSeat && (
                          <span className="pc-mp-badge pc-mp-badge--host">
                            <Crown size={10} />
                            {pick({ 'zh-TW': '房主', en: 'HOST', ja: 'ホスト' })}
                          </span>
                        )}
                        {slot.isSelf && (
                          <span className="pc-mp-badge pc-mp-badge--you">
                            {pick({ 'zh-TW': '你', en: 'YOU', ja: 'あなた' })}
                          </span>
                        )}
                        {!slot.isHuman && (
                          <span className="pc-mp-badge pc-mp-badge--ai">
                            {pick({ 'zh-TW': 'AI 自動補位', en: 'AI Auto-Fill', ja: 'AI自動補充' })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pc-mp-seat-status">
                    {slot.isHuman ? (
                      <span className="pc-mp-online-indicator">
                        <span className="pc-mp-online-dot" />
                        {pick({ 'zh-TW': '線上', en: 'Online', ja: 'オンライン' })}
                      </span>
                    ) : (
                      <span className="pc-mp-ai-indicator">
                        {pick({ 'zh-TW': '待命', en: 'Ready', ja: '待機中' })}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {mp.error && <div className="pc-mp-error">{pick(mp.error)}</div>}

            {/* Footer Controls */}
            <div className="pc-mp-footer-actions">
              <button
                type="button"
                className="pc-btn pc-btn--danger"
                disabled={busy}
                onClick={handleLeave}
              >
                <LogOut size={15} />
                <span>
                  {pick({ 'zh-TW': '離開房間', en: 'Leave Room', ja: '退室する' })}
                </span>
              </button>

              {mp.isHost ? (
                <button
                  type="button"
                  className="pc-btn pc-btn--gold"
                  disabled={busy}
                  onClick={handleStartMatch}
                >
                  <Play size={15} fill="currentColor" />
                  <span>
                    {pick({ 'zh-TW': '全員開始對局', en: 'Launch Match', ja: '全員で対局開始' })}
                  </span>
                </button>
              ) : (
                <button type="button" className="pc-btn" onClick={onClose}>
                  <span>
                    {pick({ 'zh-TW': '返回展示台', en: 'Back to Carousel', ja: '展示台へ戻る' })}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
