/**
 * Pantheon Classics — Cloudflare Workers + Durable Objects 4-Player Parlor Room Scaffold
 * Ready for Phase-2 online multiplayer drop-in (native WebSockets with Hibernation API).
 */

export interface Env {
  PARLOR_ROOM: DurableObjectNamespace;
}

export interface RoomSeat {
  seatIndex: 0 | 1 | 2 | 3;
  playerId: string | null;
  name: string;
  avatarId: string;
  isAi: boolean;
  ready: boolean;
}

export interface RoomSnapshot {
  roomCode: string;
  gameId: string;
  hostSeat: number;
  status: 'lobby' | 'playing' | 'finished';
  seats: RoomSeat[];
  turnSeat: number;
  revision: number;
}

const DEFAULT_AI_AVATARS = ['gemini', 'chatgpt', 'claude', 'grok'];

export class ParlorRoomDurableObject {
  private state: DurableObjectState;
  private snapshot: RoomSnapshot;

  constructor(state: DurableObjectState) {
    this.state = state;
    this.snapshot = {
      roomCode: state.id.toString().slice(0, 6).toUpperCase(),
      gameId: 'gomoku',
      hostSeat: 0,
      status: 'lobby',
      turnSeat: 0,
      revision: 0,
      seats: [0, 1, 2, 3].map((i) => ({
        seatIndex: i as 0 | 1 | 2 | 3,
        playerId: null,
        name: `AI ${DEFAULT_AI_AVATARS[i].toUpperCase()}`,
        avatarId: DEFAULT_AI_AVATARS[i],
        isAi: true,
        ready: true,
      })),
    };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/ws')) {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.state.acceptWebSocket(server);
      server.send(JSON.stringify({ type: 'room:state', payload: this.snapshot }));
      return new Response(null, { status: 101, webSocket: client });
    }
    return Response.json({ ok: true, room: this.snapshot });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    try {
      const msg = JSON.parse(message) as { type: string; payload?: Record<string, unknown> };
      if (msg.type === 'room:select_game' && typeof msg.payload?.gameId === 'string') {
        this.snapshot.gameId = msg.payload.gameId;
        this.snapshot.revision += 1;
        this.broadcast({ type: 'room:state', payload: this.snapshot });
      } else if (msg.type === 'game:action') {
        this.snapshot.revision += 1;
        this.broadcast({ type: 'game:action', payload: msg.payload ?? {}, revision: this.snapshot.revision });
      }
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON payload' }));
    }
  }

  private broadcast(data: unknown): void {
    const raw = JSON.stringify(data);
    for (const sock of this.state.getWebSockets()) {
      try {
        sock.send(raw);
      } catch {
        // ignore closed sockets
      }
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/api\/room\/([A-Za-z0-9_-]{3,16})(\/.*)?$/);
    if (!match) {
      return Response.json({ service: 'pantheon-classics-room', status: 'ready' });
    }
    const id = env.PARLOR_ROOM.idFromName(match[1].toUpperCase());
    return env.PARLOR_ROOM.get(id).fetch(request);
  },
};
