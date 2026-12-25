import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudSaveModal } from './components/CloudSaveModal';
import { GameShell } from './components/GameShell';
import { ParlorHub } from './components/ParlorHub';
import type { LastMatchSummary } from './components/TalkingMascot';
import { buildMatchSeats, buildOnlineMatchSeats } from './data/avatars';
import { GAME_MAP } from './data/catalog';
import { getGameComponent } from './games/registry';
import { I18nProvider } from './i18n/I18nContext';
import { loadParlorAssetManifest } from './systems/assets';
import { parlorAudio } from './systems/audio';
import {
  ClassicsMultiplayerProvider,
  useClassicsMultiplayer,
} from './systems/multiplayer';
import { loadLocalSave, recordGameOutcome, saveLocalSave } from './systems/save';
import { initParlorTextures } from './systems/textures';
import type {
  AvatarId,
  ClassicsSaveData,
  GameCategory,
  GameId,
  GameResultPayload,
  Locale,
} from './types/classics';

const PantheonClassicsShell: React.FC = () => {
  const mp = useClassicsMultiplayer();

  const [save, setSave] = useState<ClassicsSaveData>(() => ({
    ...loadLocalSave(),
    humanCount: 1,
  }));
  const [selectedCategory, setSelectedCategory] = useState<'all' | GameCategory>('all');
  const [selectedGameId, setSelectedGameId] = useState<GameId>('chess');
  const [activeGameId, setActiveGameId] = useState<GameId | null>(null);
  const [matchKey, setMatchKey] = useState<number>(1);
  const [matchResult, setMatchResult] = useState<GameResultPayload | null>(null);
  const [lastMatch, setLastMatch] = useState<LastMatchSummary | null>(null);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);

  const lastLaunchedSeedRef = useRef<number | null>(null);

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

  // Listen to online `game_started` & `launch_game` so all room members enter simultaneously
  useEffect(() => {
    if (!mp.isOnline) return;

    const enterMatch = (targetGameId: GameId, seed?: number) => {
      if (!GAME_MAP[targetGameId]) return;
      if (seed !== undefined && lastLaunchedSeedRef.current === seed && activeGameId === targetGameId) {
        return;
      }
      if (seed !== undefined) lastLaunchedSeedRef.current = seed;
      setSelectedGameId(targetGameId);
      setActiveGameId(targetGameId);
      setMatchResult(null);
      setMatchKey((k) => k + 1);
    };

    const unsubStarted = mp.onGameStarted((evt) => {
      if (evt.gameId && GAME_MAP[evt.gameId]) {
        enterMatch(evt.gameId, evt.seed);
      }
    });

    const unsubAction = mp.onAction((env) => {
      if (env.payload?.kind === 'launch_game' && typeof env.payload.gameId === 'string') {
        const gid = env.payload.gameId as GameId;
        const seed = typeof env.payload.seed === 'number' ? env.payload.seed : undefined;
        enterMatch(gid, seed);
      }
    });

    const unsubRematch = mp.onRematch((env) => {
      const action = env.payload?.action;
      if (action === 'lobby') {
        setActiveGameId(null);
        setMatchResult(null);
      } else {
        setMatchResult(null);
        setMatchKey((k) => k + 1);
      }
    });

    return () => {
      unsubStarted();
      unsubAction();
      unsubRematch();
    };
  }, [activeGameId, mp]);

  // If kicked by host while inside any open game table, exit cleanly back to the 3D hub
  useEffect(() => {
    return mp.onKicked(() => {
      setActiveGameId(null);
      setMatchResult(null);
    });
  }, [mp]);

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
        const existingIdx = nextAvatars.indexOf(avatarId);
        if (existingIdx !== -1 && existingIdx !== seatIndex) {
          nextAvatars[existingIdx] = nextAvatars[seatIndex];
        }
        nextAvatars[seatIndex] = avatarId;
        return { ...prev, seatAvatars: nextAvatars };
      }),
    [updateSave],
  );

  const handleSetPlayerName = useCallback(
    (name: string) =>
      updateSave((prev) => {
        const nextNames = [...prev.seatNames] as [string, string, string, string];
        nextNames[0] = name;
        return { ...prev, seatNames: nextNames };
      }),
    [updateSave],
  );

  const handleToggleMute = useCallback(
    () => updateSave((prev) => ({ ...prev, muted: !prev.muted })),
    [updateSave],
  );

  const handleSelectGame = useCallback(
    (gameId: GameId) => {
      const seed = Math.floor(Math.random() * 1_000_000_000);
      lastLaunchedSeedRef.current = seed;
      setSelectedGameId(gameId);
      setActiveGameId(gameId);
      setMatchResult(null);
      setMatchKey((k) => k + 1);
      if (mp.isOnline && mp.isHost) {
        void mp.launchOnlineMatch(gameId, seed);
      }
    },
    [mp],
  );

  const handleRestart = useCallback(() => {
    setMatchResult(null);
    setMatchKey((k) => k + 1);
    if (mp.isOnline) {
      mp.sendRematch({ action: 'restart', gameId: activeGameId });
    }
  }, [activeGameId, mp]);

  const handleBack = useCallback(() => {
    setActiveGameId(null);
    setMatchResult(null);
    if (mp.isOnline && mp.isHost) {
      mp.sendRematch({ action: 'lobby' });
    }
  }, [mp]);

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
    if (mp.isOnline && mp.room) {
      return buildOnlineMatchSeats(
        activeGame,
        mp.room,
        save.seatAvatars,
        save.locale,
        mp.seatOverrides,
      );
    }
    return buildMatchSeats(
      activeGame,
      1,
      save.seatAvatars,
      save.seatNames,
      save.locale,
    );
  }, [activeGame, mp.isOnline, mp.room, mp.seatOverrides, save.seatAvatars, save.seatNames, save.locale]);

  const effectiveHumanCount = useMemo(() => {
    const count = activeSeats.filter((s) => !s.isAi).length;
    return Math.max(1, count);
  }, [activeSeats]);

  const ActiveGameComponent = activeGameId ? getGameComponent(activeGameId) : null;

  return (
    <I18nProvider locale={save.locale} onChangeLocale={handleSetLocale}>
      {!activeGame || !ActiveGameComponent ? (
        <ParlorHub
          save={save}
          lastMatch={lastMatch}
          selectedCategory={selectedCategory}
          selectedGameId={selectedGameId}
          onChangeCategory={setSelectedCategory}
          onChangeSelectedGame={setSelectedGameId}
          onSelectGame={handleSelectGame}
          onSetLocale={handleSetLocale}
          onSetSeatAvatar={handleSetSeatAvatar}
          onSetPlayerName={handleSetPlayerName}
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
            humanCount={effectiveHumanCount}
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

export const App: React.FC = () => (
  <ClassicsMultiplayerProvider>
    <PantheonClassicsShell />
  </ClassicsMultiplayerProvider>
);

export default App;
