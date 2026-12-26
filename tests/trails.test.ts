import { describe, expect, it } from "vitest";
import { createGame, forcePlayer, setPlayerAngle, snapshotGame, tickGame } from "../shared/engine";
import { paintDisk } from "../shared/grid";
import { circleArenaShape } from "../shared/arena";
import type { GameState } from "../shared/engine";
import type { LobbySettings } from "../shared/types";

const settings: LobbySettings = {
  mode: "timed",
  durationSec: 120,
  arenaSize: "small",
  speed: "normal",
  botCount: 0,
  botDifficulty: "normal",
};

function makeGame(): GameState {
  return createGame(
    settings,
    [
      { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
      { id: 2, name: "Bo", color: "#3a86ff", isBot: false },
    ],
    { gridSize: 96, seed: 2, arenaShape: circleArenaShape(48, 48, 46.4) },
  );
}

function placeWithHome(game: GameState, playerId: number, x: number, y: number) {
  const p = game.players.find((pl) => pl.id === playerId)!;
  for (let i = 0; i < game.territory.length; i++) {
    if (game.territory[i] === playerId) game.territory[i] = 0;
  }
  forcePlayer(game, playerId, x, y);
  p.spawnX = x;
  p.spawnY = y;
  p.hasInput = true;
  p.angle = 0;
  p.targetAngle = 0;
  p.outside = false;
  paintDisk(
    game.territory,
    game.size,
    playerId,
    x,
    y,
    game.homeRadius,
    game.arenaCx,
    game.arenaCy,
    game.arenaRadius,
  );
}

describe("continuous trail path", () => {
  it("does not bump territoryVersion while laying trail cells", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 68, 48);
    const version = game.territoryVersion;
    setPlayerAngle(game, 1, 0);
    for (let i = 0; i < 28; i++) {
      setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
      tickGame(game);
    }
    expect(game.players[0].outside).toBe(true);
    expect(game.players[0].trail.length).toBeGreaterThan(3);
    expect(game.territoryVersion).toBe(version);
  });

  it("records world-space points while a player is outside home", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 68, 48);
    setPlayerAngle(game, 1, 0);
    for (let i = 0; i < 28; i++) {
      setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
      tickGame(game);
    }
    const me = game.players[0];
    expect(me.outside).toBe(true);
    expect(me.trailPath.length).toBeGreaterThan(3);
    const first = me.trailPath[0];
    const last = me.trailPath[me.trailPath.length - 1];
    expect(last.x).toBeGreaterThan(first.x + 2);
    expect(Math.abs(last.y - first.y)).toBeLessThan(1.2);
    const snap = snapshotGame(game);
    const pub = snap.players.find((p) => p.id === 1)!;
    expect(pub.trailPath.length).toBe(me.trailPath.length);
  });

  it("clears the ribbon path when a loop closes", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 68, 48);
    const waypoints: Array<[number, number]> = [
      [52, 48],
      [52, 68],
      [32, 68],
      [32, 48],
    ];
    for (const [tx, ty] of waypoints) {
      for (let i = 0; i < 800; i++) {
        const p = game.players[0];
        if (!p.alive) break;
        const dx = tx - p.x;
        const dy = ty - p.y;
        if (dx * dx + dy * dy < 0.85) break;
        setPlayerAngle(game, 1, Math.atan2(dy, dx));
        setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
        tickGame(game);
      }
    }
    expect(game.players[0].alive).toBe(true);
    expect(game.players[0].trailPath.length).toBe(0);
    expect(game.players[0].outside).toBe(false);
  });
});
