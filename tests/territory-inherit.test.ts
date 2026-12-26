import { describe, expect, it } from "vitest";
import {
  createGame,
  forcePlayer,
  setPlayerAngle,
  snapshotGame,
  tickGame,
} from "../shared/engine";
import { countOwned, idx, paintDisk } from "../shared/grid";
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

function makeGame(size = 96): GameState {
  return createGame(
    settings,
    [
      { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
      { id: 2, name: "Bo", color: "#3a86ff", isBot: false },
    ],
    { gridSize: size, seed: 7, arenaShape: circleArenaShape(size / 2, size / 2, size / 2 - 1.6) },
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

describe("territory inheritance on trail cut", () => {
  it("transfers all victim territory and exposed trail cells to the killer", () => {
    const game = makeGame();
    placeWithHome(game, 1, 36, 48);
    placeWithHome(game, 2, 72, 48);

    const killerBefore = countOwned(game.territory, 1);
    paintDisk(
      game.territory,
      game.size,
      2,
      62,
      48,
      9,
      game.arenaCx,
      game.arenaCy,
      game.arenaRadius,
    );
    const victimBefore = countOwned(game.territory, 2);
    expect(victimBefore).toBeGreaterThan(25);

    const trailX = 54;
    const trailY = 62;
    const trailCell = idx(game.size, trailX, trailY);
    expect(game.territory[trailCell]).toBe(0);
    game.trailOwner[trailCell] = 2;
    game.players[1].trail = [trailCell];
    game.players[1].trailPath = [{ x: trailX + 0.5, y: trailY + 0.5 }];
    game.players[1].outside = true;

    const versionBefore = game.territoryVersion;

    forcePlayer(game, 1, trailX - 3, trailY + 0.5);
    game.players[1].hasInput = false;
    for (let i = 0; i < 120; i++) {
      if (!game.players[1].alive) break;
      const hunter = game.players[0];
      setPlayerAngle(
        game,
        1,
        Math.atan2(trailY + 0.5 - hunter.y, trailX + 0.5 - hunter.x),
      );
      tickGame(game);
    }

    expect(game.players[1].alive).toBe(false);
    expect(game.killFeed[0]?.reason).toBe("cut");
    expect(countOwned(game.territory, 2)).toBe(0);
    expect(game.trailOwner[trailCell]).toBe(0);
    expect(game.territory[trailCell]).toBe(1);
    expect(game.players[1].trail).toEqual([]);
    expect(game.players[1].trailPath).toEqual([]);
    expect(countOwned(game.territory, 1)).toBeGreaterThanOrEqual(killerBefore + victimBefore + 1);
    expect(game.territoryVersion).toBeGreaterThan(versionBefore);

    const snap = snapshotGame(game);
    const killerSnap = snap.players.find((p) => p.id === 1)!;
    const victimSnap = snap.players.find((p) => p.id === 2)!;
    expect(victimSnap.cells).toBe(0);
    expect(victimSnap.pct).toBe(0);
    expect(killerSnap.cells).toBe(countOwned(game.territory, 1));
    expect(killerSnap.pct).toBeGreaterThan(0);
  });

  it("keeps territory when a player slides along the arena wall", () => {
    const game = makeGame();
    placeWithHome(game, 1, 48, 48);
    placeWithHome(game, 2, 68, 48);
    const ownedBefore = countOwned(game.territory, 1);
    expect(ownedBefore).toBeGreaterThan(20);

    setPlayerAngle(game, 1, Math.PI);
    for (let i = 0; i < 400; i++) {
      setPlayerAngle(
        game,
        2,
        Math.atan2(
          game.players[1].spawnY - game.players[1].y,
          game.players[1].spawnX - game.players[1].x,
        ),
      );
      tickGame(game);
    }

    expect(game.players[0].alive).toBe(true);
    expect(countOwned(game.territory, 1)).toBe(ownedBefore);
    expect(countOwned(game.territory, 2)).toBeGreaterThan(20);
  });

  it("keeps territory when crossing its own exposed trail", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 68, 48);
    const ownedBefore = countOwned(game.territory, 1);
    expect(ownedBefore).toBeGreaterThan(20);

    const drive = (points: Array<[number, number]>) => {
      for (const [tx, ty] of points) {
        for (let i = 0; i < 800; i++) {
          const p = game.players[0];
          if (!p.alive) return;
          const dx = tx - p.x;
          const dy = ty - p.y;
          if (dx * dx + dy * dy < 0.85) break;
          setPlayerAngle(game, 1, Math.atan2(dy, dx));
          setPlayerAngle(
            game,
            2,
            Math.atan2(
              game.players[1].spawnY - game.players[1].y,
              game.players[1].spawnX - game.players[1].x,
            ),
          );
          tickGame(game);
        }
      }
    };

    drive([
      [58, 48],
      [58, 78],
      [32, 78],
      [32, 62],
      [64, 62],
    ]);

    expect(game.players[0].alive).toBe(true);
    expect(game.killFeed.some((k) => k.victimId === 1 && k.reason === "self")).toBe(false);
    expect(countOwned(game.territory, 1)).toBe(ownedBefore);
  });
});