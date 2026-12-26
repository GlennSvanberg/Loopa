import { describe, expect, it } from "vitest";
import { interpolateSnapshots } from "../src/interpolate";
import { circleArenaShape } from "../shared/arena";
import type { GameSnapshot, PublicPlayer } from "../shared/types";

function player(partial: Partial<PublicPlayer> & Pick<PublicPlayer, "id" | "x" | "y" | "angle">): PublicPlayer {
  return {
    name: "P",
    color: "#ff4d6d",
    alive: true,
    isBot: false,
    pct: 1,
    cells: 10,
    kills: 0,
    outside: true,
    respawnInMs: 0,
    eliminated: false,
    trailPath: [{ x: partial.x, y: partial.y }],
    deathReason: null,
    killedByName: null,
    edgeBoost: 0,
    ...partial,
  };
}

function snap(players: PublicPlayer[], tick: number): GameSnapshot {
  return {
    tick,
    phase: "playing",
    timeLeftMs: 1000,
    gridSize: 32,
    arenaCx: 16,
    arenaCy: 16,
    arenaRadius: 14,
    arenaShape: circleArenaShape(16, 16, 14),
    territoryVersion: 1,
    territory: new Uint8Array(32 * 32),
    trailOwner: new Uint8Array(32 * 32),
    players,
    killFeed: [],
    winnerIds: [],
    settings: {
      mode: "timed",
      durationSec: 120,
      arenaSize: "small",
      speed: "normal",
      botCount: 0,
      botDifficulty: "normal",
    },
  };
}

describe("client interpolation", () => {
  it("lerps position and shortest angle between ticks", () => {
    const prev = snap([player({ id: 1, x: 0, y: 0, angle: Math.PI - 0.1 })], 1);
    const curr = snap([player({ id: 1, x: 10, y: 4, angle: -Math.PI + 0.1 })], 2);
    const mid = interpolateSnapshots(prev, curr, 1000, 1000 + 1000 / 60);
    const p = mid.players[0];
    expect(p.x).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(10);
    expect(p.y).toBeGreaterThan(0);
    expect(p.trailPath[p.trailPath.length - 1]).toEqual({ x: p.x, y: p.y });
    const wrapped = Math.abs(Math.atan2(Math.sin(p.angle - Math.PI), Math.cos(p.angle - Math.PI)));
    expect(wrapped).toBeLessThan(0.2);
  });
});
