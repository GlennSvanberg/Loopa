import { describe, expect, it } from "vitest";
import { noteGameplay, stepFx, type Particle } from "../src/render";
import { circleArenaShape } from "../shared/arena";
import type { GameSnapshot, PublicPlayer } from "../shared/types";

function player(partial: Partial<PublicPlayer> & Pick<PublicPlayer, "id" | "pct">): PublicPlayer {
  return {
    name: `P${partial.id}`,
    color: "#ff4d6d",
    x: 10,
    y: 12,
    angle: 0,
    alive: true,
    isBot: false,
    cells: 10,
    kills: 0,
    outside: false,
    respawnInMs: 0,
    eliminated: false,
    trailPath: [],
    deathReason: null,
    killedByName: null,
    edgeBoost: 0,
    ...partial,
  };
}

function snap(tick: number, players: PublicPlayer[], killFeed: GameSnapshot["killFeed"] = []): GameSnapshot {
  return {
    tick,
    phase: "playing",
    timeLeftMs: 1000,
    gridSize: 32,
    arenaCx: 16,
    arenaCy: 16,
    arenaRadius: 14,
    arenaShape: circleArenaShape(16, 16, 14),
    territoryVersion: tick,
    territory: new Uint8Array(32 * 32),
    trailOwner: new Uint8Array(32 * 32),
    players,
    killFeed,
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

describe("gameplay fx", () => {
  it("spawns capture and cut effects without touching React state", () => {
    const prev = new Map<number, number>();
    const particles: Particle[] = [];
    noteGameplay(prev, snap(1, [player({ id: 1, pct: 2 }), player({ id: 2, pct: 2, color: "#3a86ff" })]), particles);
    expect(particles).toHaveLength(0);

    noteGameplay(
      prev,
      snap(2, [player({ id: 1, pct: 4.6 }), player({ id: 2, pct: 2, color: "#3a86ff" })]),
      particles,
    );
    expect(particles.length).toBeGreaterThan(0);

    const afterCut: Particle[] = [];
    noteGameplay(
      prev,
      snap(
        3,
        [player({ id: 1, pct: 8.1 }), player({ id: 2, pct: 0, color: "#3a86ff", alive: false })],
        [
          {
            tick: 3,
            killerId: 1,
            killerName: "P1",
            victimId: 2,
            victimName: "P2",
            reason: "cut",
          },
        ],
      ),
      afterCut,
    );
    expect(afterCut.length).toBeGreaterThan(10);
    stepFx(0.2);
  });
});
