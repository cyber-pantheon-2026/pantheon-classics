import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CloudSaveModal } from './components/CloudSaveModal';
import { GameShell } from './components/GameShell';
import { ParlorHub } from './components/ParlorHub';
import type { LastMatchSummary } from './components/TalkingMascot';
import { buildMatchSeats } from './data/avatars';
import { GAME_MAP } from './data/catalog';
import { getGameComponent } from './games/registry';
import { I18nProvider } from './i18n/I18nContext';
import { loadParlorAssetManifest } from './systems/assets';
import { parlorAudio } from './systems/audio';
import { loadLocalSave, recordGameOutcome, saveLocalSave } from './systems/save';
import { initParlorTextures } from './systems/textures';
import type {
  AvatarId,
  ClassicsSaveData,
  GameId,
  GameResultPayload,
  Locale,
} from './types/classics';

export const App: React.FC = () => {
  const [save, setSave] = useState<ClassicsSaveData>(() => ({
    ...loadLocalSave(),
    humanCount: 1, // Single-player stage: strictly lock P1 (YOU) + P2/P3/P4 (AI)
  }));
  const [activeGameId, setActiveGameId] = useState<GameId | null>(null);
  const [matchKey, setMatchKey] = useState<number>(1);
  const [matchResult, setMatchResult] = useState<GameResultPayload | null>(null);
  const [lastMatch, setLastMatch] = useState<LastMatchSummary | null>(null);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);

  useEffect(() => {
    initParlorTextures();
    void loadParlorAssetManifest();
  }, []);

  useEffect(() => {
    parlorAudio.applySettings({
      muted: save.muted,
      sfxVolume: save.sfxVolume,
      bgmMuted: save.bgmMuted,
      bgmVolume: save.bgmVolume,
    });
  }, [save.muted, save.sfxVolume, save.bgmMuted, save.bgmVolume]);

  useEffect(() => {
    const slot = activeGameId ? GAME_MAP[activeGameId].bgmSlot : 'parlor_lounge';
    void parlorAudio.playBgm(slot);
  }, [activeGameId]);

  const updateSave = useCallback((updater: (prev: ClassicsSaveData) => ClassicsSaveData) => {
    setSave((prev) => {
      const next = { ...updater(prev), humanCount: 1 as const, updatedAt: Date.now() };
      saveLocalSave(next);
      return next;
    });
  }, []);

  const handleSetLocale = useCallback(
    (locale: Locale) => updateSave((prev) => ({ ...prev, locale })),
    [updateSave],
  );

  const handleSetSeatAvatar = useCallback(
    (seatIndex: number, avatarId: AvatarId) =>
      updateSave((prev) => {
        const nextAvatars = [...prev.seatAvatars] as [AvatarId, AvatarId, AvatarId, AvatarId];
        // If another seat already has this avatar, swap cleanly so all 4 seats stay distinct
        const existingIdx = nextAvatars.indexOf(avatarId);
        if (existingIdx !== -1 && existingIdx !== seatIndex) {
          nextAvatars[existingIdx] = nextAvatars[seatIndex];
        }
        nextAvatars[seatIndex] = avatarId;
        return { ...prev, seatAvatars: nextAvatars };
      }),
    [updateSave],
  );

  const handleToggleMute = useCallback(
    () => updateSave((prev) => ({ ...prev, muted: !prev.muted })),
    [updateSave],
  );

  const handleSelectGame = useCallback((gameId: GameId) => {
    setActiveGameId(gameId);
    setMatchResult(null);
    setMatchKey((k) => k + 1);
  }, []);

  const handleRestart = useCallback(() => {
    setMatchResult(null);
    setMatchKey((k) => k + 1);
  }, []);

  const handleBack = useCallback(() => {
    setActiveGameId(null);
    setMatchResult(null);
  }, []);

  const handleGameComplete = useCallback(
    (result: GameResultPayload) => {
      setMatchResult(result);
      if (result.outcome === 'win') parlorAudio.playWin();
      else if (result.outcome === 'loss') parlorAudio.playLose();
      if (activeGameId) {
        const meta = GAME_MAP[activeGameId];
        setLastMatch({
          gameTitle: meta.title,
          outcome: result.outcome,
          timestamp: Date.now(),
        });
        setSave((prev) => recordGameOutcome(prev, activeGameId, result));
      }
    },
    [activeGameId],
  );

  const activeGame = activeGameId ? GAME_MAP[activeGameId] : null;
  const activeSeats = useMemo(() => {
    if (!activeGame) return [];
    return buildMatchSeats(
      activeGame,
      1, // Locked single-player P1 (YOU) + AI girls
      save.seatAvatars,
      save.seatNames,
      save.locale,
    );
  }, [activeGame, save.seatAvatars, save.seatNames, save.locale]);

  const ActiveGameComponent = activeGameId ? getGameComponent(activeGameId) : null;

  return (
    <I18nProvider locale={save.locale} onChangeLocale={handleSetLocale}>
      {!activeGame || !ActiveGameComponent ? (
        <ParlorHub
          save={save}
          lastMatch={lastMatch}
          onSelectGame={handleSelectGame}
          onSetLocale={handleSetLocale}
          onSetSeatAvatar={handleSetSeatAvatar}
          onToggleMute={handleToggleMute}
          onOpenCloudModal={() => setCloudModalOpen(true)}
        />
      ) : (
        <GameShell
          game={activeGame}
          seats={activeSeats}
          medal={save.progress[activeGame.id]?.medal ?? 'none'}
          muted={save.muted}
          result={matchResult}
          onBack={handleBack}
          onRestart={handleRestart}
          onToggleMute={handleToggleMute}
        >
          <ActiveGameComponent
            key={`${activeGame.id}-${matchKey}`}
            game={activeGame}
            seats={activeSeats}
            humanCount={1}
            onComplete={handleGameComplete}
            onRequestRestart={handleRestart}
          />
        </GameShell>
      )}

      {cloudModalOpen && (
        <CloudSaveModal
          save={save}
          onReplaceSave={(next) => {
            const normalized = { ...next, humanCount: 1 as const };
            saveLocalSave(normalized);
            setSave(normalized);
          }}
          onClose={() => setCloudModalOpen(false)}
        />
      )}
    </I18nProvider>
  );
};

export default App;
