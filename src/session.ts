import { createGame, setPlayerAngle, snapshotGame, tickGame, TICK_DT } from "../shared/engine";
import { hudSignature, type RenderBuffer } from "./interpolate";
import { circleArenaShape } from "../shared/arena";
import { decodeRle } from "../shared/grid";
import { httpUrlFromBase, wsUrlFromBase, type ClientMessage, type LobbyPlayer, type ServerMessage } from "../shared/protocol";
import { resolvePlayerName, sanitizeLobbyNameInput } from "../shared/playerName";
import {
  DEFAULT_SETTINGS,
  PLAYER_COLORS,
  type ClientRole,
  type GameSnapshot,
  type LobbySettings,
  type PlayerInfo,
} from "../shared/types";

export interface SessionView {
  mode: "local" | "net";
  code: string | null;
  you: number;
  hostId: number;
  tvMode: boolean;
  phase: "lobby" | "playing" | "ended";
  settings: LobbySettings;
  lobbyPlayers: LobbyPlayer[];
  snapshot: GameSnapshot | null;
  error: string | null;
}

type Listener = (view: SessionView) => void;

const BOT_NAMES = ["Ruta", "Snitsel", "Prick", "Loopis", "Krita", "Vinkel", "Nystan", "Plupp"];

export function wsBase(): string | null {
  const env = import.meta.env.VITE_WS_URL || import.meta.env.NEXT_PUBLIC_WS_URL;
  return env && env.length > 0 ? env : null;
}

export class LocalSession {
  view: SessionView;
  render: RenderBuffer = { prev: null, curr: null, arrivedAt: 0 };
  private listeners = new Set<Listener>();
  private game: ReturnType<typeof createGame> | null = null;
  private lastArenaShape: ReturnType<typeof createGame>["arenaShape"] | null = null;
  private timer: number | null = null;
  private angle: number | null = null;
  private lastHudKey = "";
  private lastHudAt = 0;

  constructor(name: string, color: string, settings: LobbySettings) {
    this.view = {
      mode: "local",
      code: null,
      you: 1,
      hostId: 1,
      tvMode: false,
      phase: "lobby",
      settings: { ...settings },
      lobbyPlayers: [{ id: 1, name, color, isBot: false, connected: true, role: "player" }],
      snapshot: null,
      error: null,
    };
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.view);
    return () => this.listeners.delete(fn);
  }

  updateSettings(settings: LobbySettings) {
    this.view.settings = { ...settings };
    this.emit(true);
  }

  customize(name: string, color: string) {
    if (this.view.phase !== "lobby") return;
    const p = this.view.lobbyPlayers.find((pl) => pl.id === this.view.you);
    if (!p) return;
    p.name = sanitizeLobbyNameInput(name);
    p.color = color;
    this.emit(true);
  }

  start() {
    const roster: PlayerInfo[] = [
      {
        id: 1,
        name: resolvePlayerName(this.view.lobbyPlayers[0].name.trim()),
        color: this.view.lobbyPlayers[0].color,
        isBot: false,
      },
    ];
    for (let i = 0; i < this.view.settings.botCount; i++) {
      roster.push({
        id: i + 2,
        name: BOT_NAMES[i % BOT_NAMES.length],
        color: PLAYER_COLORS[(i + 3) % PLAYER_COLORS.length],
        isBot: true,
      });
    }
    this.game = createGame(this.view.settings, roster, { previousShape: this.lastArenaShape });
    this.lastArenaShape = this.game.arenaShape;
    this.view.phase = "playing";
    this.pushSnapshot(snapshotGame(this.game));
    this.loop();
    this.emit(true);
  }

  rematch() {
    this.stopLoop();
    this.view.phase = "lobby";
    this.view.snapshot = null;
    this.render = { prev: null, curr: null, arrivedAt: 0 };
    this.start();
  }

  sendAngle(angle: number) {
    this.angle = angle;
  }

  dispose() {
    this.stopLoop();
  }

  private loop() {
    this.stopLoop();
    this.timer = window.setInterval(() => {
      if (!this.game) return;
      if (this.angle !== null) setPlayerAngle(this.game, 1, this.angle);
      tickGame(this.game);
      this.pushSnapshot(snapshotGame(this.game));
      this.view.phase = this.game.phase;
      this.emit(this.game.phase !== "playing");
    }, TICK_DT * 1000);
  }

  private pushSnapshot(snapshot: GameSnapshot) {
    this.render = {
      prev: this.render.curr,
      curr: snapshot,
      arrivedAt: performance.now(),
    };
    this.view.snapshot = snapshot;
  }

  private stopLoop() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private emit(force = false) {
    const key = hudSignature(this.view);
    const now = performance.now();
    if (!force && key === this.lastHudKey && now - this.lastHudAt < 220) return;
    this.lastHudKey = key;
    this.lastHudAt = now;
    for (const fn of this.listeners) fn({ ...this.view, lobbyPlayers: [...this.view.lobbyPlayers] });
  }
}

export class NetSession {
  view: SessionView;
  render: RenderBuffer = { prev: null, curr: null, arrivedAt: 0 };
  private listeners = new Set<Listener>();
  private lastHudKey = "";
  private lastHudAt = 0;
  private ws: WebSocket | null = null;
  private territory: Uint8Array = new Uint8Array();
  private trails: Uint8Array = new Uint8Array();

  private base: string;
  private code: string;
  private name: string;
  private color: string;
  private role: ClientRole;

  constructor(base: string, code: string, name: string, color: string, role: ClientRole) {
    this.base = base;
    this.code = code;
    this.name = name;
    this.color = color;
    this.role = role;
    this.view = {
      mode: "net",
      code,
      you: 0,
      hostId: 0,
      tvMode: false,
      phase: "lobby",
      settings: { ...DEFAULT_SETTINGS },
      lobbyPlayers: [],
      snapshot: null,
      error: null,
    };
  }

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.view);
    return () => this.listeners.delete(fn);
  }

  connect() {
    const url = wsUrlFromBase(this.base, this.code);
    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      this.send({ type: "hello", name: this.name, color: this.color, role: this.role });
    };
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as ServerMessage;
      this.onMessage(msg);
    };
    this.ws.onerror = () => {
      this.view.error = "Kunde inte ansluta till servern.";
      this.emit(true);
    };
    this.ws.onclose = () => {
      if (!this.view.error) {
        this.view.error = "Anslutningen bröts.";
        this.emit(true);
      }
    };
  }

  sendAngle(angle: number) {
    this.send({ type: "input", angle });
  }

  start() {
    this.send({ type: "start" });
  }

  rematch() {
    this.send({ type: "rematch" });
  }

  updateSettings(settings: LobbySettings) {
    this.send({ type: "settings", settings });
  }

  customize(name: string, color: string) {
    this.send({ type: "customize", name, color });
  }

  setTv(enabled: boolean) {
    this.send({ type: "tv", enabled });
  }

  dispose() {
    this.ws?.close();
    this.ws = null;
  }

  private send(msg: ClientMessage) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private onMessage(msg: ServerMessage) {
    if (msg.type === "welcome") {
      this.view.you = msg.playerId;
      this.view.hostId = msg.hostId;
      this.view.code = msg.code;
    } else if (msg.type === "lobby") {
      this.view.hostId = msg.hostId;
      this.view.tvMode = msg.tvMode;
      this.view.phase = msg.phase;
      this.view.settings = msg.settings;
      this.view.lobbyPlayers = msg.players;
      if (msg.phase === "lobby") {
        this.view.snapshot = null;
        this.render = { prev: null, curr: null, arrivedAt: 0 };
      }
    } else if (msg.type === "state") {
      const len = msg.gridSize * msg.gridSize;
      if (msg.territoryRle) this.territory = decodeRle(msg.territoryRle, len);
      if (msg.trailRle) this.trails = decodeRle(msg.trailRle, len);
      if (this.territory.length !== len) this.territory = new Uint8Array(len);
      if (this.trails.length !== len) this.trails = new Uint8Array(len);
      this.view.phase = msg.phase;
      this.view.settings = msg.settings;
      const snapshot = {
        tick: msg.tick,
        phase: msg.phase,
        timeLeftMs: msg.timeLeftMs,
        gridSize: msg.gridSize,
        arenaCx: msg.arenaCx,
        arenaCy: msg.arenaCy,
        arenaRadius: msg.arenaRadius,
        arenaShape: msg.arenaShape ?? circleArenaShape(msg.arenaCx, msg.arenaCy, msg.arenaRadius),
        territoryVersion: msg.territoryVersion,
        territory: this.territory,
        trailOwner: this.trails,
        players: msg.players.map((p) => ({
          ...p,
          trailPath: p.trailPath ?? [],
          edgeBoost: p.edgeBoost ?? 0,
          eliminated: p.eliminated ?? false,
        })),
        killFeed: msg.killFeed,
        winnerIds: msg.winnerIds,
        settings: msg.settings,
      };
      this.render = {
        prev: this.render.curr,
        curr: snapshot,
        arrivedAt: performance.now(),
      };
      this.view.snapshot = snapshot;
    } else if (msg.type === "error") {
      this.view.error = msg.message;
    }
    this.emit(msg.type !== "state" || msg.phase !== "playing");
  }

  private emit(force = false) {
    const key = hudSignature(this.view);
    const now = performance.now();
    if (!force && key === this.lastHudKey && now - this.lastHudAt < 220) return;
    this.lastHudKey = key;
    this.lastHudAt = now;
    for (const fn of this.listeners) fn({ ...this.view });
  }
}

export async function createRoom(base: string): Promise<string> {
  const res = await fetch(`${httpUrlFromBase(base)}/api/rooms`, { method: "POST" });
  if (!res.ok) throw new Error("Kunde inte skapa rum");
  const data = (await res.json()) as { code: string };
  return data.code;
}
