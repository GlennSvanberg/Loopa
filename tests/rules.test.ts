import { describe, expect, it } from "vitest";
import { createGame, forcePlayer, setPlayerAngle, tickGame } from "../shared/engine";
import { countOwned, paintDisk } from "../shared/grid";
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
    { gridSize: size, seed: 11, arenaShape: circleArenaShape(size / 2, size / 2, size / 2 - 1.6) },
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

describe("paper.io death rules", () => {
  it("does not self-kill on a tight U-turn", () => {
    const game = makeGame();
    placeWithHome(game, 1, 32, 48);
    placeWithHome(game, 2, 70, 48);
    setPlayerAngle(game, 1, 0);
    for (let i = 0; i < 36; i++) {
      setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
      tickGame(game);
    }
    expect(game.players[0].outside).toBe(true);
    setPlayerAngle(game, 1, Math.PI);
    for (let i = 0; i < 28; i++) {
      setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
      tickGame(game);
    }
    expect(game.players[0].alive).toBe(true);
    expect(game.players[0].deathReason).toBeNull();
  });

  it("never kills a player who is safe inside their own territory", () => {
    const game = makeGame();
    placeWithHome(game, 1, 40, 48);
    placeWithHome(game, 2, 58, 48);
    game.players[0].hasInput = false;
    for (let i = 0; i < 80; i++) {
      setPlayerAngle(game, 2, Math.atan2(game.players[0].y - game.players[1].y, game.players[0].x - game.players[1].x));
      tickGame(game);
      if (!game.players[1].outside && i > 20) break;
    }
    expect(game.players[0].alive).toBe(true);
    expect(game.players[0].outside).toBe(false);
  });

  it("eliminates both players on a true head-on collision outside", () => {
    const game = makeGame();
    placeWithHome(game, 1, 36, 48);
    placeWithHome(game, 2, 60, 48);
    forcePlayer(game, 1, 42, 48);
    forcePlayer(game, 2, 54, 48);
    game.players[0].outside = true;
    game.players[1].outside = true;
    game.players[0].trail = [];
    game.players[1].trail = [];
    game.players[0].angle = 0;
    game.players[0].targetAngle = 0;
    game.players[1].angle = Math.PI;
    game.players[1].targetAngle = Math.PI;
    for (let i = 0; i < 90; i++) {
      setPlayerAngle(game, 1, 0);
      setPlayerAngle(game, 2, Math.PI);
      tickGame(game);
      if (!game.players[0].alive || !game.players[1].alive) break;
    }
    expect(game.players[0].alive).toBe(false);
    expect(game.players[1].alive).toBe(false);
    expect(game.players[0].deathReason).toBe("head_on");
    expect(game.players[1].deathReason).toBe("head_on");
  });

  it("wipes a player who loses every territory cell", () => {
    const game = makeGame(112);
    placeWithHome(game, 1, 28, 56);
    placeWithHome(game, 2, 56, 56);
    const waypoints: Array<[number, number]> = [
      [40, 38],
      [74, 38],
      [74, 74],
      [40, 74],
      [28, 56],
    ];
    for (const [tx, ty] of waypoints) {
      for (let i = 0; i < 900; i++) {
        const p = game.players[0];
        if (!p.alive) break;
        const dx = tx - p.x;
        const dy = ty - p.y;
        if (dx * dx + dy * dy < 0.85) break;
        setPlayerAngle(game, 1, Math.atan2(dy, dx));
        game.players[1].hasInput = false;
        tickGame(game);
      }
    }
    expect(game.players[0].alive).toBe(true);
    expect(countOwned(game.territory, 2)).toBe(0);
    expect(game.players[1].alive).toBe(false);
    expect(game.players[1].deathReason).toBe("wiped");
  });
});
