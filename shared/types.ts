import type { ArenaShape } from "./arena";
export type { ArenaShape, ArenaShapeKind } from "./arena";

export type ArenaSize = "small" | "normal" | "large";
export type Speed = "calm" | "normal" | "fast";
export type RoundMode = "timed" | "elimination";
export type BotDifficulty = "easy" | "normal" | "mean";
export type GamePhase = "lobby" | "playing" | "ended";
export type ClientRole = "player" | "tv" | "joystick";
export type DeathReason = "cut" | "self" | "head_on" | "wiped";

export interface LobbySettings {
  mode: RoundMode;
  durationSec: number;
  arenaSize: ArenaSize;
  speed: Speed;
  botCount: number;
  botDifficulty: BotDifficulty;
}

export interface PlayerInfo {
  id: number;
  name: string;
  color: string;
  isBot: boolean;
}

export interface KillEvent {
  tick: number;
  killerId: number | null;
  killerName: string;
  victimId: number;
  victimName: string;
  reason: DeathReason;
}

export interface PublicPlayer {
  id: number;
  name: string;
  color: string;
  x: number;
  y: number;
  angle: number;
  alive: boolean;
  isBot: boolean;
  pct: number;
  cells: number;
  kills: number;
  outside: boolean;
  respawnInMs: number;
  eliminated: boolean;
  edgeBoost: number;
  trailPath: Array<{ x: number; y: number }>;
  deathReason: DeathReason | null;
  killedByName: string | null;
}

export interface GameSnapshot {
  tick: number;
  phase: GamePhase;
  timeLeftMs: number;
  gridSize: number;
  arenaCx: number;
  arenaCy: number;
  arenaRadius: number;
  arenaShape: ArenaShape;
  territoryVersion: number;
  territory: Uint8Array;
  trailOwner: Uint8Array;
  players: PublicPlayer[];
  killFeed: KillEvent[];
  winnerIds: number[];
  settings: LobbySettings;
}

export const DEFAULT_SETTINGS: LobbySettings = {
  mode: "timed",
  durationSec: 120,
  arenaSize: "normal",
  speed: "normal",
  botCount: 4,
  botDifficulty: "normal",
};

export const PLAYER_COLORS = [
  "#ff4d6d",
  "#ff9f1c",
  "#ffe14a",
  "#7bd389",
  "#2ec4b6",
  "#3a86ff",
  "#8338ec",
  "#ff5d8f",
  "#00bbf9",
  "#f15bb5",
  "#9bde4c",
  "#ff6b35",
] as const;

export const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
