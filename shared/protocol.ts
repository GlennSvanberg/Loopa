import type { ArenaShape } from "./arena";
import type {
  ClientRole,
  GamePhase,
  KillEvent,
  LobbySettings,
  PublicPlayer,
} from "./types";

export interface LobbyPlayer {
  id: number;
  name: string;
  color: string;
  isBot: boolean;
  connected: boolean;
  role: ClientRole;
}

export type ClientMessage =
  | { type: "hello"; name: string; color: string; role: ClientRole }
  | { type: "input"; angle: number }
  | { type: "customize"; name: string; color: string }
  | { type: "settings"; settings: LobbySettings }
  | { type: "start" }
  | { type: "rematch" }
  | { type: "tv"; enabled: boolean };

export type ServerMessage =
  | {
      type: "welcome";
      playerId: number;
      code: string;
      hostId: number;
    }
  | {
      type: "lobby";
      code: string;
      hostId: number;
      tvMode: boolean;
      phase: GamePhase;
      settings: LobbySettings;
      players: LobbyPlayer[];
    }
  | {
      type: "state";
      tick: number;
      phase: GamePhase;
      timeLeftMs: number;
      gridSize: number;
      arenaCx: number;
      arenaCy: number;
      arenaRadius: number;
      arenaShape: ArenaShape;
      territoryVersion: number;
      territoryRle?: number[];
      trailRle?: number[];
      players: PublicPlayer[];
      killFeed: KillEvent[];
      winnerIds: number[];
      settings: LobbySettings;
      you: number;
    }
  | { type: "error"; message: string };

export function wsUrlFromBase(base: string, code: string): string {
  const url = new URL(base, "http://localhost");
  url.protocol = url.protocol === "https:" ? "wss:" : url.protocol === "http:" ? "ws:" : url.protocol;
  if (url.protocol === "ws:" || url.protocol === "wss:") {
    // already ws
  } else if (base.startsWith("wss:") || base.startsWith("ws:")) {
    const u = new URL(base);
    u.pathname = `/ws/${code}`;
    return u.toString();
  }
  const root = base.replace(/\/$/, "");
  const wsRoot = root.replace(/^http/, "ws");
  return `${wsRoot}/ws/${code}`;
}

export function httpUrlFromBase(base: string): string {
  return base.replace(/\/$/, "").replace(/^ws/, "http");
}
