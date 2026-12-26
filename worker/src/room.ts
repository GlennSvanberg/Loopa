import { DurableObject } from "cloudflare:workers";
import {
  createGame,
  setPlayerAngle,
  snapshotGame,
  tickGame,
  TICK_DT,
  type GameState,
} from "../../shared/engine";
import { encodeRle } from "../../shared/grid";
import type { ClientMessage, LobbyPlayer, ServerMessage } from "../../shared/protocol";
import { resolvePlayerName } from "../../shared/playerName";
import {
  DEFAULT_SETTINGS,
  PLAYER_COLORS,
  type ClientRole,
  type LobbySettings,
  type PlayerInfo,
} from "../../shared/types";

const BOT_NAMES = ["Ruta", "Snitsel", "Prick", "Loopis", "Krita", "Vinkel", "Nystan", "Plupp"];

interface Session {
  playerId: number;
  role: ClientRole;
}

interface PersistShape {
  code: string;
  hostId: number;
  nextId: number;
  tvMode: boolean;
  settings: LobbySettings;
  players: LobbyPlayer[];
  phase: "lobby" | "playing" | "ended";
}

export class GameRoom extends DurableObject<Env> {
  private code = "";
  private hostId = 0;
  private nextId = 1;
  private tvMode = false;
  private settings: LobbySettings = { ...DEFAULT_SETTINGS };
  private players: LobbyPlayer[] = [];
  private phase: "lobby" | "playing" | "ended" = "lobby";
  private game: GameState | null = null;
  private lastArenaShape: GameState["arenaShape"] | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTerritoryVersion = -1;
  private sessions = new Map<WebSocket, Session>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<PersistShape>("room");
      if (saved) {
        this.code = saved.code;
        this.hostId = saved.hostId;
        this.nextId = saved.nextId;
        this.tvMode = saved.tvMode;
        this.settings = saved.settings;
        this.players = saved.players;
        this.phase = saved.phase === "playing" ? "lobby" : saved.phase;
      }
      for (const ws of this.ctx.getWebSockets()) {
        const attachment = ws.deserializeAttachment() as Session | null;
        if (attachment) this.sessions.set(ws, attachment);
      }
    });
  }

  async ensure(code: string): Promise<void> {
    if (!this.code) {
      this.code = code;
      await this.persist();
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    if (!this.code) {
      const url = new URL(request.url);
      const part = url.pathname.split("/").pop() ?? "";
      this.code = part.toUpperCase();
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(message) as ClientMessage;
    } catch {
      this.send(ws, { type: "error", message: "Ogiltigt meddelande" });
      return;
    }

    if (msg.type === "hello") {
      await this.onHello(ws, msg.name, msg.color, msg.role);
      return;
    }

    const session = this.sessions.get(ws) ?? (ws.deserializeAttachment() as Session | null);
    if (!session) return;

    if (msg.type === "input" && this.game && this.phase === "playing") {
      setPlayerAngle(this.game, session.playerId, msg.angle);
      return;
    }
    if (msg.type === "customize") {
      const p = this.players.find((pl) => pl.id === session.playerId);
      if (p && this.phase === "lobby") {
        p.name = msg.name.slice(0, 16);
        p.color = msg.color;
        await this.persist();
        this.broadcastLobby();
      }
      return;
    }
    if (msg.type === "settings" && session.playerId === this.hostId && this.phase === "lobby") {
      this.settings = sanitizeSettings(msg.settings);
      await this.persist();
      this.broadcastLobby();
      return;
    }
    if (msg.type === "tv" && session.playerId === this.hostId) {
      this.tvMode = msg.enabled;
      await this.persist();
      this.broadcastLobby();
      return;
    }
    if (msg.type === "start" && session.playerId === this.hostId && this.phase === "lobby") {
      this.startRound();
      return;
    }
    if (msg.type === "rematch" && session.playerId === this.hostId) {
      this.phase = "lobby";
      this.game = null;
      this.stopTick();
      this.broadcastLobby();
      this.startRound();
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const session = this.sessions.get(ws) ?? (ws.deserializeAttachment() as Session | null);
    this.sessions.delete(ws);
    if (!session) return;
    const stillHere = [...this.sessions.values()].some((s) => s.playerId === session.playerId);
    if (!stillHere) {
      const p = this.players.find((pl) => pl.id === session.playerId);
      if (p) p.connected = false;
      if (this.phase === "lobby") {
        this.players = this.players.filter((pl) => pl.connected || pl.isBot);
        if (this.hostId === session.playerId) {
          const next = this.players.find((pl) => pl.connected && pl.role !== "tv");
          this.hostId = next?.id ?? 0;
        }
      }
      await this.persist();
      this.broadcastLobby();
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  private async onHello(ws: WebSocket, name: string, color: string, role: ClientRole) {
    let player = this.players.find((p) => p.name === name && p.role === role && !p.connected);
    if (!player) {
      const id = this.nextId++;
      player = {
        id,
        name: (name || "Spelare").slice(0, 16),
        color: color || PLAYER_COLORS[id % PLAYER_COLORS.length],
        isBot: false,
        connected: true,
        role,
      };
      this.players.push(player);
    } else {
      player.connected = true;
      player.name = (name || player.name).slice(0, 16);
      player.color = color || player.color;
    }
    if (role !== "tv" && this.hostId === 0) this.hostId = player.id;
    const session = { playerId: player.id, role };
    this.sessions.set(ws, session);
    ws.serializeAttachment(session);
    this.send(ws, { type: "welcome", playerId: player.id, code: this.code, hostId: this.hostId });
    await this.persist();
    this.broadcastLobby();
    if (this.game && (this.phase === "playing" || this.phase === "ended")) {
      this.sendState(ws, true);
    }
  }

  private startRound() {
    const humans = this.players.filter((p) => p.connected && p.role !== "tv");
    const roster: PlayerInfo[] = humans.map((p) => ({
      id: p.id,
      name: resolvePlayerName(p.name.trim()),
      color: p.color,
      isBot: false,
    }));
    for (let i = 0; i < this.settings.botCount; i++) {
      roster.push({
        id: 100 + i,
        name: BOT_NAMES[i % BOT_NAMES.length],
        color: PLAYER_COLORS[(i + 4) % PLAYER_COLORS.length],
        isBot: true,
      });
    }
    if (roster.length === 0) return;
    this.game = createGame(this.settings, roster, { previousShape: this.lastArenaShape });
    this.lastArenaShape = this.game.arenaShape;
    this.phase = "playing";
    this.lastTerritoryVersion = -1;
    this.broadcastLobby();
    this.broadcastState(true);
    this.startTick();
  }

  private startTick() {
    this.stopTick();
    this.timer = setInterval(() => {
      if (!this.game || this.phase !== "playing") return;
      tickGame(this.game);
      if (this.game.phase === "ended") {
        this.phase = "ended";
        this.stopTick();
      }
      this.broadcastState(false);
    }, TICK_DT * 1000);
  }

  private stopTick() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private broadcastLobby() {
    const msg: ServerMessage = {
      type: "lobby",
      code: this.code,
      hostId: this.hostId,
      tvMode: this.tvMode,
      phase: this.phase,
      settings: this.settings,
      players: this.players.filter((p) => p.connected),
    };
    this.broadcast(msg);
  }

  private broadcastState(forceGrid: boolean) {
    for (const ws of this.ctx.getWebSockets()) {
      this.sendState(ws, forceGrid);
    }
  }

  private sendState(ws: WebSocket, forceGrid: boolean) {
    if (!this.game) return;
    const snap = snapshotGame(this.game);
    const session = this.sessions.get(ws) ?? (ws.deserializeAttachment() as Session | null);
    const includeGrid = forceGrid || snap.territoryVersion !== this.lastTerritoryVersion;
    const msg: ServerMessage = {
      type: "state",
      tick: snap.tick,
      phase: snap.phase,
      timeLeftMs: snap.timeLeftMs,
      gridSize: snap.gridSize,
      arenaCx: snap.arenaCx,
      arenaCy: snap.arenaCy,
      arenaRadius: snap.arenaRadius,
      arenaShape: snap.arenaShape,
      territoryVersion: snap.territoryVersion,
      territoryRle: includeGrid ? encodeRle(snap.territory) : undefined,
      trailRle: encodeRle(snap.trailOwner),
      players: snap.players,
      killFeed: snap.killFeed,
      winnerIds: snap.winnerIds,
      settings: snap.settings,
      you: session?.playerId ?? 0,
    };
    this.send(ws, msg);
    this.lastTerritoryVersion = snap.territoryVersion;
  }

  private broadcast(msg: ServerMessage) {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(raw);
      } catch {
        // ignore broken sockets
      }
    }
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore
    }
  }

  private async persist() {
    const data: PersistShape = {
      code: this.code,
      hostId: this.hostId,
      nextId: this.nextId,
      tvMode: this.tvMode,
      settings: this.settings,
      players: this.players,
      phase: this.phase,
    };
    await this.ctx.storage.put("room", data);
  }
}

function sanitizeSettings(s: LobbySettings): LobbySettings {
  const botCount = Math.max(0, Math.min(8, Math.round(s.botCount)));
  return {
    mode: s.mode === "elimination" ? "elimination" : "timed",
    durationSec: 120,
    arenaSize: s.arenaSize === "small" || s.arenaSize === "large" ? s.arenaSize : "normal",
    speed: s.speed === "calm" || s.speed === "fast" ? s.speed : "normal",
    botCount,
    botDifficulty: s.botDifficulty === "easy" || s.botDifficulty === "mean" ? s.botDifficulty : "normal",
  };
}
