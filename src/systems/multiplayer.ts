import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import type { AvatarId, GameId, LocalizedText } from '../types/classics';

export const REALTIME_URL = 'https://cyber-pantheon-realtime.e87870823.workers.dev';
export const CLASSICS_NAMESPACE = '/classics';

export interface OnlineRoomSeat {
  seatIndex: number;
  socketId: string | null;
  name: string;
  characterId: string;
  ready?: boolean;
  isBot?: boolean;
  connected: boolean;
}

export interface OnlineRoomState {
  code: string;
  gameId: GameId;
  status: 'lobby' | 'playing' | 'finished' | string;
  hostId: string | null;
  maxSeats: number;
  seed?: number;
  seats: OnlineRoomSeat[];
  humanCount: number;
}

export interface ClassicsRelayEnvelope<T = Record<string, unknown>> {
  from: string;
  gameId: GameId | string;
  seatIndex: number;
  payload: T;
  ts: number;
}

export interface GameStartedEvent {
  room?: OnlineRoomState;
  gameId: GameId;
  seed?: number;
}

export interface SeatProfileOverride {
  avatarId: AvatarId;
  name?: string;
}

export interface RoomActionAck {
  ok: boolean;
  room?: OnlineRoomState;
  seatIndex?: number;
  created?: boolean;
  error?: string;
}

export interface StatusToast {
  id: number;
  tone: 'info' | 'success' | 'warn';
  message: LocalizedText;
}

export interface ClassicsMultiplayerContextValue {
  connected: boolean;
  connecting: boolean;
  pingMs: number | null;
  mySocketId: string | null;
  room: OnlineRoomState | null;
  mySeatIndex: number;
  isHost: boolean;
  isOnline: boolean;
  error: LocalizedText | null;
  statusToast: StatusToast | null;
  seatOverrides: Record<number, SeatProfileOverride>;
  createRoom: (params: {
    gameId: GameId;
    maxSeats: number;
    playerName: string;
    characterId: AvatarId;
    meta?: Record<string, unknown>;
  }) => Promise<RoomActionAck>;
  joinRoom: (params: {
    code: string;
    playerName: string;
    characterId: AvatarId;
  }) => Promise<RoomActionAck>;
  quickMatch: (params: {
    gameId: GameId;
    maxSeats: number;
    playerName: string;
    characterId: AvatarId;
  }) => Promise<RoomActionAck>;
  leaveRoom: () => Promise<void>;
  syncSelectedGame: (gameId: GameId) => void;
  syncAvatarChange: (avatarId: AvatarId, name?: string) => void;
  launchOnlineMatch: (gameId: GameId, seed?: number) => Promise<boolean>;
  sendAction: <T extends Record<string, unknown>>(payload: T) => void;
  sendBoardSync: <T extends Record<string, unknown>>(payload: T) => void;
  sendRematch: (payload?: Record<string, unknown>) => void;
  onAction: (handler: (env: ClassicsRelayEnvelope) => void) => () => void;
  onBoardSync: (handler: (env: ClassicsRelayEnvelope) => void) => () => void;
  onRematch: (handler: (env: ClassicsRelayEnvelope) => void) => () => void;
  onGameStarted: (handler: (evt: GameStartedEvent) => void) => () => void;
  clearError: () => void;
  dismissToast: () => void;
}

const VALID_AVATAR_IDS = new Set<string>([
  'gemini',
  'chatgpt',
  'claude',
  'grok',
  'deepseek',
  'kimi',
]);

export function sanitizeAvatarId(raw: string | undefined | null, fallback: AvatarId = 'gemini'): AvatarId {
  if (raw && VALID_AVATAR_IDS.has(raw)) {
    return raw as AvatarId;
  }
  return fallback;
}

function normalizeEnvelope(raw: unknown): ClassicsRelayEnvelope {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (obj.payload && typeof obj.payload === 'object') {
      return {
        from: typeof obj.from === 'string' ? obj.from : '',
        gameId: typeof obj.gameId === 'string' ? obj.gameId : '',
        seatIndex: typeof obj.seatIndex === 'number' ? obj.seatIndex : -1,
        payload: obj.payload as Record<string, unknown>,
        ts: typeof obj.ts === 'number' ? obj.ts : Date.now(),
      };
    }
    return {
      from: typeof obj.from === 'string' ? obj.from : '',
      gameId: typeof obj.gameId === 'string' ? obj.gameId : '',
      seatIndex: typeof obj.seatIndex === 'number' ? obj.seatIndex : -1,
      payload: obj,
      ts: typeof obj.ts === 'number' ? obj.ts : Date.now(),
    };
  }
  return {
    from: '',
    gameId: '',
    seatIndex: -1,
    payload: {},
    ts: Date.now(),
  };
}

function emitWithAck<T>(
  socket: Socket,
  event: string,
  payload: Record<string, unknown>,
  timeoutMs = 9000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Request timed out'));
    }, timeoutMs);

    socket.emit(event, payload, (response: T) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(response);
    });
  });
}

function mapErrorText(rawErr?: string): LocalizedText {
  const msg = (rawErr ?? '').toLowerCase();
  if (msg.includes('not found') || msg.includes('invalid') || msg.includes('exist')) {
    return {
      'zh-TW': '找不到該房間代碼，請確認 5 碼房號是否正確。',
      en: 'Room code not found. Please check the 5-character code.',
      ja: 'ルームが見つかりません。5文字のコードを確認してください。',
    };
  }
  if (msg.includes('full')) {
    return {
      'zh-TW': '該房間座位已滿，請建立新房間或使用快速配對。',
      en: 'This room is full. Create a new room or try Quick Match.',
      ja: 'このルームは満席です。新規作成またはクイックマッチをお試しください。',
    };
  }
  if (msg.includes('timeout')) {
    return {
      'zh-TW': '連線逾時，請稍後再試。',
      en: 'Connection timed out. Please try again.',
      ja: '接続がタイムアウトしました。もう一度お試しください。',
    };
  }
  return {
    'zh-TW': rawErr ? `連線異常：${rawErr}` : '無法連線至多人伺服器，請稍後再試。',
    en: rawErr ? `Connection error: ${rawErr}` : 'Unable to reach multiplayer server. Please try again.',
    ja: rawErr ? `接続エラー：${rawErr}` : 'マルチプレイサーバーに接続できませんでした。',
  };
}

const ClassicsMultiplayerContext = createContext<ClassicsMultiplayerContextValue | null>(null);

export const ClassicsMultiplayerProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [mySocketId, setMySocketId] = useState<string | null>(null);
  const [room, setRoom] = useState<OnlineRoomState | null>(null);
  const [mySeatIndex, setMySeatIndex] = useState<number>(0);
  const [error, setError] = useState<LocalizedText | null>(null);
  const [statusToast, setStatusToast] = useState<StatusToast | null>(null);
  const [seatOverrides, setSeatOverrides] = useState<Record<number, SeatProfileOverride>>({});

  const roomRef = useRef<OnlineRoomState | null>(null);
  roomRef.current = room;

  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const actionListenersRef = useRef<Set<(env: ClassicsRelayEnvelope) => void>>(new Set());
  const boardSyncListenersRef = useRef<Set<(env: ClassicsRelayEnvelope) => void>>(new Set());
  const rematchListenersRef = useRef<Set<(env: ClassicsRelayEnvelope) => void>>(new Set());
  const gameStartedListenersRef = useRef<Set<(evt: GameStartedEvent) => void>>(new Set());

  const pushToast = useCallback((tone: StatusToast['tone'], message: LocalizedText) => {
    toastSeqRef.current += 1;
    setStatusToast({ id: toastSeqRef.current, tone, message });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setStatusToast(null);
    }, 4200);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setStatusToast(null);
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const syncMySeatFromRoom = useCallback((nextRoom: OnlineRoomState | null, sockId: string | null) => {
    if (!nextRoom || !sockId) return;
    const found = nextRoom.seats.find((s) => s.socketId === sockId && s.connected);
    if (found) {
      setMySeatIndex(found.seatIndex);
    }
  }, []);

  const applyRoomUpdate = useCallback(
    (nextRoom: OnlineRoomState) => {
      const prevRoom = roomRef.current;
      const sockId = socketRef.current?.id ?? null;

      // Detect joins & disconnects for friendly toast notifications
      if (prevRoom && prevRoom.code === nextRoom.code) {
        const prevConnected = new Map<number, OnlineRoomSeat>();
        for (const s of prevRoom.seats) {
          if (s.connected && !s.isBot && s.socketId) {
            prevConnected.set(s.seatIndex, s);
          }
        }
        const nextConnected = new Map<number, OnlineRoomSeat>();
        for (const s of nextRoom.seats) {
          if (s.connected && !s.isBot && s.socketId) {
            nextConnected.set(s.seatIndex, s);
          }
        }

        for (const [idx, s] of nextConnected) {
          if (!prevConnected.has(idx) && s.socketId !== sockId) {
            pushToast('success', {
              'zh-TW': `${s.name} 已加入房間 (P${idx + 1})`,
              en: `${s.name} joined the room (P${idx + 1})`,
              ja: `${s.name} がルームに参加しました (P${idx + 1})`,
            });
          }
        }
        for (const [idx, s] of prevConnected) {
          if (!nextConnected.has(idx) && s.socketId !== sockId) {
            pushToast('warn', {
              'zh-TW': `${s.name} 已離線，AI 娘已自動接手 P${idx + 1}`,
              en: `${s.name} disconnected — AI took over P${idx + 1}`,
              ja: `${s.name} が切断しました — AIがP${idx + 1}を引き継ぎます`,
            });
          }
        }
      }

      setRoom(nextRoom);
      syncMySeatFromRoom(nextRoom, sockId);
    },
    [pushToast, syncMySeatFromRoom],
  );

  const ensureSocket = useCallback(async (): Promise<Socket> => {
    if (socketRef.current && socketRef.current.connected) {
      return socketRef.current;
    }

    if (socketRef.current) {
      socketRef.current.connect();
    } else {
      setConnecting(true);
      const sock = io(`${REALTIME_URL}${CLASSICS_NAMESPACE}`, {
        transports: ['websocket', 'polling'],
        reconnection: true,
        timeout: 10000,
      });

      sock.on('connect', () => {
        setConnected(true);
        setConnecting(false);
        setMySocketId(sock.id ?? null);
        setError(null);
      });

      sock.on('disconnect', (reason) => {
        setConnected(false);
        setPingMs(null);
        if (roomRef.current && reason !== 'io client disconnect') {
          pushToast('warn', {
            'zh-TW': '與多人伺服器暫時斷線，正在自動重連…',
            en: 'Disconnected from server — reconnecting…',
            ja: 'サーバーとの接続が切れました — 再接続中…',
          });
        }
      });

      sock.on('connect_error', (err) => {
        setConnecting(false);
        setConnected(false);
        setError(mapErrorText(err?.message));
      });

      sock.on('room_state', (nextRoom: OnlineRoomState) => {
        if (nextRoom && typeof nextRoom === 'object') {
          applyRoomUpdate(nextRoom);
        }
      });

      sock.on('host_changed', (data: { hostId?: string }) => {
        if (!data?.hostId) return;
        const newHostId = data.hostId;
        setRoom((prev) => (prev ? { ...prev, hostId: newHostId } : prev));
        if (newHostId === sock.id) {
          pushToast('info', {
            'zh-TW': '原房主離線，你已接任新房主！',
            en: 'Host migrated — you are now the room host!',
            ja: 'ホストが交代し、あなたが新しいホストになりました！',
          });
        }
      });

      sock.on('game_started', (evt: GameStartedEvent) => {
        if (evt?.room) {
          applyRoomUpdate(evt.room);
        }
        const gameId = evt?.gameId ?? evt?.room?.gameId ?? roomRef.current?.gameId;
        if (gameId) {
          const normalized: GameStartedEvent = {
            room: evt?.room,
            gameId,
            seed: evt?.seed,
          };
          for (const listener of gameStartedListenersRef.current) {
            listener(normalized);
          }
        }
      });

      sock.on('classics:action', (raw: unknown) => {
        const env = normalizeEnvelope(raw);
        if (env.from && env.from === sock.id) return;

        // Handle built-in lobby avatar_change and ping transparently
        const kind = env.payload?.kind;
        if (kind === 'ping') return;
        if (kind === 'avatar_change' && typeof env.payload.avatarId === 'string') {
          const seatIdx = env.seatIndex >= 0 ? env.seatIndex : Number(env.payload.seatIndex ?? -1);
          if (seatIdx >= 0) {
            const avatarId = sanitizeAvatarId(env.payload.avatarId);
            const name = typeof env.payload.name === 'string' ? env.payload.name : undefined;
            setSeatOverrides((prev) => ({
              ...prev,
              [seatIdx]: { avatarId, name },
            }));
          }
        }

        for (const listener of actionListenersRef.current) {
          listener(env);
        }
      });

      sock.on('classics:board_sync', (raw: unknown) => {
        const env = normalizeEnvelope(raw);
        if (env.from && env.from === sock.id) return;
        for (const listener of boardSyncListenersRef.current) {
          listener(env);
        }
      });

      sock.on('classics:rematch', (raw: unknown) => {
        const env = normalizeEnvelope(raw);
        if (env.from && env.from === sock.id) return;
        for (const listener of rematchListenersRef.current) {
          listener(env);
        }
      });

      socketRef.current = sock;
    }

    const sock = socketRef.current!;
    if (sock.connected) return sock;

    setConnecting(true);
    return new Promise<Socket>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        setConnecting(false);
        reject(new Error('Connection timeout'));
      }, 10000);

      const onConnect = () => {
        window.clearTimeout(timer);
        sock.off('connect_error', onErr);
        setConnected(true);
        setConnecting(false);
        setMySocketId(sock.id ?? null);
        resolve(sock);
      };
      const onErr = (err: Error) => {
        window.clearTimeout(timer);
        sock.off('connect', onConnect);
        setConnecting(false);
        reject(err);
      };
      sock.once('connect', onConnect);
      sock.once('connect_error', onErr);
    });
  }, [applyRoomUpdate, pushToast]);

  // Measure live RTT ping every 3.5s while in a room using classics:action ack
  useEffect(() => {
    if (!connected || !room) {
      setPingMs(null);
      return;
    }

    let cancelled = false;
    const measurePing = () => {
      const sock = socketRef.current;
      if (!sock || !sock.connected) return;
      const t0 = performance.now();
      sock.emit('classics:action', { kind: 'ping', sentAt: Date.now() }, () => {
        if (!cancelled) {
          setPingMs(Math.max(1, Math.round(performance.now() - t0)));
        }
      });
    };

    measurePing();
    const id = window.setInterval(measurePing, 3500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [connected, room?.code]);

  // Clean up socket on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, []);

  const createRoom = useCallback<ClassicsMultiplayerContextValue['createRoom']>(
    async ({ gameId, maxSeats, playerName, characterId, meta }) => {
      setError(null);
      try {
        const sock = await ensureSocket();
        const ack = await emitWithAck<RoomActionAck>(sock, 'create_room', {
          gameId,
          maxSeats: Math.max(2, Math.min(4, maxSeats)),
          playerName: playerName.trim() || 'Player',
          characterId,
          isPublic: true,
          meta: meta ?? {},
        });
        if (!ack?.ok || !ack.room) {
          const errText = mapErrorText(ack?.error);
          setError(errText);
          return { ok: false, error: ack?.error ?? 'Failed to create room' };
        }
        setSeatOverrides({});
        setRoom(ack.room);
        setMySeatIndex(typeof ack.seatIndex === 'number' ? ack.seatIndex : 0);
        pushToast('success', {
          'zh-TW': `已建立房間 ${ack.room.code}`,
          en: `Room ${ack.room.code} created`,
          ja: `ルーム ${ack.room.code} を作成しました`,
        });
        return ack;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(mapErrorText(msg));
        return { ok: false, error: msg };
      }
    },
    [ensureSocket, pushToast],
  );

  const joinRoom = useCallback<ClassicsMultiplayerContextValue['joinRoom']>(
    async ({ code, playerName, characterId }) => {
      setError(null);
      const cleanCode = code.trim().toUpperCase();
      if (!cleanCode) {
        setError({
          'zh-TW': '請輸入 5 碼房間代碼。',
          en: 'Please enter a 5-character room code.',
          ja: '5文字のルームコードを入力してください。',
        });
        return { ok: false, error: 'Empty code' };
      }
      try {
        const sock = await ensureSocket();
        const ack = await emitWithAck<RoomActionAck>(sock, 'join_room', {
          code: cleanCode,
          playerName: playerName.trim() || 'Player',
          characterId,
        });
        if (!ack?.ok || !ack.room) {
          setError(mapErrorText(ack?.error));
          return { ok: false, error: ack?.error ?? 'Failed to join room' };
        }
        setSeatOverrides({});
        setRoom(ack.room);
        setMySeatIndex(typeof ack.seatIndex === 'number' ? ack.seatIndex : 0);
        pushToast('success', {
          'zh-TW': `已加入房間 ${ack.room.code}`,
          en: `Joined room ${ack.room.code}`,
          ja: `ルーム ${ack.room.code} に参加しました`,
        });
        return ack;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(mapErrorText(msg));
        return { ok: false, error: msg };
      }
    },
    [ensureSocket, pushToast],
  );

  const quickMatch = useCallback<ClassicsMultiplayerContextValue['quickMatch']>(
    async ({ gameId, maxSeats, playerName, characterId }) => {
      setError(null);
      try {
        const sock = await ensureSocket();
        const ack = await emitWithAck<RoomActionAck>(sock, 'quick_match', {
          gameId,
          maxSeats: Math.max(2, Math.min(4, maxSeats)),
          playerName: playerName.trim() || 'Player',
          characterId,
        });
        if (!ack?.ok || !ack.room) {
          setError(mapErrorText(ack?.error));
          return { ok: false, error: ack?.error ?? 'Quick match failed' };
        }
        setSeatOverrides({});
        setRoom(ack.room);
        setMySeatIndex(typeof ack.seatIndex === 'number' ? ack.seatIndex : 0);
        pushToast('success', {
          'zh-TW': ack.created
            ? `已為你開啟公開配對房 ${ack.room.code}`
            : `快速配對成功！已加入房間 ${ack.room.code}`,
          en: ack.created
            ? `Opened public room ${ack.room.code}`
            : `Quick Match found! Joined room ${ack.room.code}`,
          ja: ack.created
            ? `公開ルーム ${ack.room.code} を作成しました`
            : `マッチ成立！ルーム ${ack.room.code} に参加しました`,
        });
        return ack;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(mapErrorText(msg));
        return { ok: false, error: msg };
      }
    },
    [ensureSocket, pushToast],
  );

  const leaveRoom = useCallback(async () => {
    const sock = socketRef.current;
    if (sock && sock.connected && roomRef.current) {
      try {
        await emitWithAck(sock, 'leave_room', {}, 4000);
      } catch {
        // Ignore leave ack timeout
      }
    }
    setRoom(null);
    setMySeatIndex(0);
    setSeatOverrides({});
    setPingMs(null);
    setError(null);
  }, []);

  const sendAction = useCallback(<T extends Record<string, unknown>>(payload: T) => {
    const sock = socketRef.current;
    if (!sock || !sock.connected || !roomRef.current) return;
    sock.emit('classics:action', payload);
  }, []);

  const sendBoardSync = useCallback(<T extends Record<string, unknown>>(payload: T) => {
    const sock = socketRef.current;
    if (!sock || !sock.connected || !roomRef.current) return;
    sock.emit('classics:board_sync', payload);
  }, []);

  const sendRematch = useCallback((payload: Record<string, unknown> = {}) => {
    const sock = socketRef.current;
    if (!sock || !sock.connected || !roomRef.current) return;
    sock.emit('classics:rematch', payload);
  }, []);

  const syncSelectedGame = useCallback(
    (gameId: GameId) => {
      const sock = socketRef.current;
      const curRoom = roomRef.current;
      if (!sock || !sock.connected || !curRoom || curRoom.hostId !== sock.id) return;
      setRoom((prev) => (prev ? { ...prev, gameId } : prev));
      sock.emit('classics:action', { kind: 'select_game', gameId });
    },
    [],
  );

  const syncAvatarChange = useCallback(
    (avatarId: AvatarId, name?: string) => {
      const sock = socketRef.current;
      const curRoom = roomRef.current;
      if (!sock || !sock.connected || !curRoom) return;
      setSeatOverrides((prev) => ({
        ...prev,
        [mySeatIndex]: { avatarId, name },
      }));
      sock.emit('classics:action', { kind: 'avatar_change', avatarId, name, seatIndex: mySeatIndex });
    },
    [mySeatIndex],
  );

  const launchOnlineMatch = useCallback(
    async (gameId: GameId, seed?: number): Promise<boolean> => {
      const sock = socketRef.current;
      const curRoom = roomRef.current;
      if (!sock || !sock.connected || !curRoom) return false;
      const effectiveSeed = seed ?? Math.floor(Math.random() * 1_000_000_000);
      // Sync selected game first so Guests know the exact target gameId even if room.gameId differs
      sock.emit('classics:action', { kind: 'select_game', gameId });
      sock.emit('classics:action', { kind: 'launch_game', gameId, seed: effectiveSeed });
      try {
        const ack = await emitWithAck<RoomActionAck>(sock, 'start_game', {
          seed: effectiveSeed,
          gameId,
        });
        return Boolean(ack?.ok);
      } catch {
        return true;
      }
    },
    [],
  );

  const onAction = useCallback((handler: (env: ClassicsRelayEnvelope) => void) => {
    actionListenersRef.current.add(handler);
    return () => {
      actionListenersRef.current.delete(handler);
    };
  }, []);

  const onBoardSync = useCallback((handler: (env: ClassicsRelayEnvelope) => void) => {
    boardSyncListenersRef.current.add(handler);
    return () => {
      boardSyncListenersRef.current.delete(handler);
    };
  }, []);

  const onRematch = useCallback((handler: (env: ClassicsRelayEnvelope) => void) => {
    rematchListenersRef.current.add(handler);
    return () => {
      rematchListenersRef.current.delete(handler);
    };
  }, []);

  const onGameStarted = useCallback((handler: (evt: GameStartedEvent) => void) => {
    gameStartedListenersRef.current.add(handler);
    return () => {
      gameStartedListenersRef.current.delete(handler);
    };
  }, []);

  const isOnline = Boolean(room);
  const isHost = Boolean(room && mySocketId && room.hostId === mySocketId);

  const value = useMemo<ClassicsMultiplayerContextValue>(
    () => ({
      connected,
      connecting,
      pingMs,
      mySocketId,
      room,
      mySeatIndex,
      isHost,
      isOnline,
      error,
      statusToast,
      seatOverrides,
      createRoom,
      joinRoom,
      quickMatch,
      leaveRoom,
      syncSelectedGame,
      syncAvatarChange,
      launchOnlineMatch,
      sendAction,
      sendBoardSync,
      sendRematch,
      onAction,
      onBoardSync,
      onRematch,
      onGameStarted,
      clearError,
      dismissToast,
    }),
    [
      connected,
      connecting,
      pingMs,
      mySocketId,
      room,
      mySeatIndex,
      isHost,
      isOnline,
      error,
      statusToast,
      seatOverrides,
      createRoom,
      joinRoom,
      quickMatch,
      leaveRoom,
      syncSelectedGame,
      syncAvatarChange,
      launchOnlineMatch,
      sendAction,
      sendBoardSync,
      sendRematch,
      onAction,
      onBoardSync,
      onRematch,
      onGameStarted,
      clearError,
      dismissToast,
    ],
  );

  return React.createElement(ClassicsMultiplayerContext.Provider, { value }, children);
};

const OFFLINE_FALLBACK: ClassicsMultiplayerContextValue = {
  connected: false,
  connecting: false,
  pingMs: null,
  mySocketId: null,
  room: null,
  mySeatIndex: 0,
  isHost: false,
  isOnline: false,
  error: null,
  statusToast: null,
  seatOverrides: {},
  createRoom: async () => ({ ok: false, error: 'Multiplayer provider not mounted' }),
  joinRoom: async () => ({ ok: false, error: 'Multiplayer provider not mounted' }),
  quickMatch: async () => ({ ok: false, error: 'Multiplayer provider not mounted' }),
  leaveRoom: async () => {},
  syncSelectedGame: () => {},
  syncAvatarChange: () => {},
  launchOnlineMatch: async () => false,
  sendAction: () => {},
  sendBoardSync: () => {},
  sendRematch: () => {},
  onAction: () => () => {},
  onBoardSync: () => () => {},
  onRematch: () => () => {},
  onGameStarted: () => () => {},
  clearError: () => {},
  dismissToast: () => {},
};

export function useClassicsMultiplayer(): ClassicsMultiplayerContextValue {
  return useContext(ClassicsMultiplayerContext) ?? OFFLINE_FALLBACK;
}

export interface OnlineGameSyncOptions {
  gameId: GameId;
  onRemoteAction?: (payload: Record<string, unknown>, env: ClassicsRelayEnvelope) => void;
  onRemoteBoardSync?: (payload: Record<string, unknown>, env: ClassicsRelayEnvelope) => void;
  onRemoteRematch?: (payload: Record<string, unknown>, env: ClassicsRelayEnvelope) => void;
}

/**
 * Reusable multiplayer sync hook for all 24 Pantheon Classics games.
 * Filters incoming relay packets for the active game and enforces seat turn locks & Host-only AI.
 */
export function useOnlineGameSync(options: OnlineGameSyncOptions) {
  const mp = useClassicsMultiplayer();
  const actionRef = useRef(options.onRemoteAction);
  const boardRef = useRef(options.onRemoteBoardSync);
  const rematchRef = useRef(options.onRemoteRematch);

  actionRef.current = options.onRemoteAction;
  boardRef.current = options.onRemoteBoardSync;
  rematchRef.current = options.onRemoteRematch;

  const gameId = options.gameId;

  useEffect(() => {
    if (!mp.isOnline) return;
    const unsubAction = mp.onAction((env) => {
      if (env.payload?.targetGameId && env.payload.targetGameId !== gameId) return;
      actionRef.current?.(env.payload, env);
    });
    const unsubBoard = mp.onBoardSync((env) => {
      if (env.payload?.targetGameId && env.payload.targetGameId !== gameId) return;
      boardRef.current?.(env.payload, env);
    });
    const unsubRematch = mp.onRematch((env) => {
      rematchRef.current?.(env.payload, env);
    });
    return () => {
      unsubAction();
      unsubBoard();
      unsubRematch();
    };
  }, [gameId, mp]);

  const sendGameAction = useCallback(
    <T extends Record<string, unknown>>(payload: T) => {
      if (!mp.isOnline) return;
      mp.sendAction({ ...payload, targetGameId: gameId });
    },
    [gameId, mp],
  );

  const sendGameBoardSync = useCallback(
    <T extends Record<string, unknown>>(payload: T) => {
      if (!mp.isOnline) return;
      mp.sendBoardSync({ ...payload, targetGameId: gameId });
    },
    [gameId, mp],
  );

  const canControlSeat = useCallback(
    (seatIndex: number, isSeatAi: boolean): boolean => {
      if (isSeatAi) return false;
      if (!mp.isOnline) return true;
      return seatIndex === mp.mySeatIndex;
    },
    [mp.isOnline, mp.mySeatIndex],
  );

  const shouldRunAi = useCallback(
    (isSeatAi: boolean): boolean => {
      if (!isSeatAi) return false;
      if (!mp.isOnline) return true;
      return mp.isHost;
    },
    [mp.isHost, mp.isOnline],
  );

  const isMySeat = useCallback(
    (seatIndex: number): boolean => {
      if (!mp.isOnline) return seatIndex === 0;
      return seatIndex === mp.mySeatIndex;
    },
    [mp.isOnline, mp.mySeatIndex],
  );

  return {
    isOnline: mp.isOnline,
    isHost: mp.isHost,
    mySeatIndex: mp.isOnline ? mp.mySeatIndex : 0,
    room: mp.room,
    pingMs: mp.pingMs,
    canControlSeat,
    shouldRunAi,
    isMySeat,
    sendGameAction,
    sendGameBoardSync,
    sendRematch: mp.sendRematch,
  };
}

/**
 * Host-authoritative state synchronization helper for turn-based card & tabletop games.
 * - Host broadcasts `state` whenever it updates (and responds to Guest `request_sync`).
 * - Guest applies incoming `state` snapshots and dispatches turn actions via `sendGameAction`.
 */
export function useHostAuthoritativeSync<TState>(params: {
  gameId: GameId;
  state: TState;
  setState: React.Dispatch<React.SetStateAction<TState>>;
  onHostAction: (payload: Record<string, unknown>, env: ClassicsRelayEnvelope) => void;
}) {
  const { gameId, state, setState, onHostAction } = params;
  const stateRef = useRef(state);
  stateRef.current = state;
  const hostActionRef = useRef(onHostAction);
  hostActionRef.current = onHostAction;
  const sendSyncRef = useRef<(payload: Record<string, unknown>) => void>(() => {});

  const sync = useOnlineGameSync({
    gameId,
    onRemoteAction: (payload, env) => {
      if (!sync.isHost) return;
      if (payload.kind === 'request_sync') {
        sendSyncRef.current({ state: stateRef.current });
        return;
      }
      hostActionRef.current(payload, env);
    },
    onRemoteBoardSync: (payload) => {
      if (sync.isHost) return;
      if (payload.state !== undefined) {
        setState(payload.state as TState);
      }
    },
  });
  sendSyncRef.current = sync.sendGameBoardSync;

  // Guest requests initial authoritative state immediately upon mounting
  useEffect(() => {
    if (!sync.isOnline || sync.isHost) return;
    sync.sendGameAction({ kind: 'request_sync' });
  }, [sync.isHost, sync.isOnline, sync.sendGameAction]);

  // Host broadcasts authoritative state on every update
  useEffect(() => {
    if (!sync.isOnline || !sync.isHost) return;
    sync.sendGameBoardSync({ state });
  }, [state, sync.isHost, sync.isOnline, sync.sendGameBoardSync]);

  return sync;
}
