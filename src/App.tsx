import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CloudSaveModal } from './components/CloudSaveModal';
import { GameShell } from './components/GameShell';
import { ParlorHub } from './components/ParlorHub';
import { buildMatchSeats } from './data/avatars';
import { GAME_MAP } from './data/catalog';
import { getGameComponent } from './games/registry';
import { I18nProvider } from './i18n/I18nContext';
import { loadParlorAssetManifest } from './systems/assets';
import { parlorAudio } from './systems/audio';
import { loadLocalSave, recordGameOutcome, saveLocalSave } from './systems/save';
import type {
  AvatarId,
  ClassicsSaveData,
  GameId,
  GameResultPayload,
  Locale,
} from './types/classics';

export const App: React.FC = () => {
  const [save, setSave] = useState<ClassicsSaveData>(() => loadLocalSave());
  const [activeGameId, setActiveGameId] = useState<GameId | null>(null);
  const [matchKey, setMatchKey] = useState<number>(1);
  const [matchResult, setMatchResult] = useState<GameResultPayload | null>(null);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);

  useEffect(() => {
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
      const next = { ...updater(prev), updatedAt: Date.now() };
      saveLocalSave(next);
      return next;
    });
  }, []);

  const handleSetLocale = useCallback(
    (locale: Locale) => updateSave((prev) => ({ ...prev, locale })),
    [updateSave],
  );

  const handleSetHumanCount = useCallback(
    (humanCount: 1 | 2 | 3 | 4) => updateSave((prev) => ({ ...prev, humanCount })),
    [updateSave],
  );

  const handleSetSeatAvatar = useCallback(
    (seatIndex: number, avatarId: AvatarId) =>
      updateSave((prev) => {
        const nextAvatars = [...prev.seatAvatars] as [AvatarId, AvatarId, AvatarId, AvatarId];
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
      save.humanCount,
      save.seatAvatars,
      save.seatNames,
      save.locale,
    );
  }, [activeGame, save.humanCount, save.seatAvatars, save.seatNames, save.locale]);

  const ActiveGameComponent = activeGameId ? getGameComponent(activeGameId) : null;

  return (
    <I18nProvider locale={save.locale} onChangeLocale={handleSetLocale}>
      {!activeGame || !ActiveGameComponent ? (
        <ParlorHub
          save={save}
          onSelectGame={handleSelectGame}
          onSetLocale={handleSetLocale}
          onSetHumanCount={handleSetHumanCount}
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
            humanCount={save.humanCount}
            onComplete={handleGameComplete}
            onRequestRestart={handleRestart}
          />
        </GameShell>
      )}

      {cloudModalOpen && (
        <CloudSaveModal
          save={save}
          onReplaceSave={(next) => {
            saveLocalSave(next);
            setSave(next);
          }}
          onClose={() => setCloudModalOpen(false)}
        />
      )}
    </I18nProvider>
  );
};

export default App;
