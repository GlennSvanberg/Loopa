import { describe, expect, it } from "vitest";
import { createGame, tickGame } from "../shared/engine";
import { countOwned } from "../shared/grid";
import { chooseBotAngle } from "../shared/bots";
import type { LobbySettings } from "../shared/types";

const settings: LobbySettings = {
  mode: "timed",
  durationSec: 120,
  arenaSize: "small",
  speed: "fast",
  botCount: 0,
  botDifficulty: "normal",
};

describe("bot AI", () => {
  it("returns a finite steering angle", () => {
    const game = createGame(
      settings,
      [{ id: 1, name: "Bot", color: "#2ec4b6", isBot: true }],
      { gridSize: 48, seed: 7 },
    );
    const angle = chooseBotAngle(game, game.players[0], "normal");
    expect(Number.isFinite(angle)).toBe(true);
  });

  it("draws loops and captures territory over time", () => {
    const game = createGame(
      { ...settings, botDifficulty: "mean" },
      [{ id: 1, name: "Bot", color: "#2ec4b6", isBot: true }],
      { gridSize: 48, seed: 3 },
    );
    const before = countOwned(game.territory, 1);
    for (let i = 0; i < 900; i++) tickGame(game);
    const after = countOwned(game.territory, 1);
    expect(game.players[0].alive || after >= before).toBe(true);
    expect(after).toBeGreaterThan(before);
  });

  it("hunts a nearby exposed trail on mean difficulty", () => {
    const game = createGame(
      settings,
      [
        { id: 1, name: "Hunter", color: "#ff4d6d", isBot: true },
        { id: 2, name: "Prey", color: "#3a86ff", isBot: false },
      ],
      { gridSize: 48, seed: 11 },
    );
    const prey = game.players[1];
    prey.x = prey.x + 7;
    prey.outside = true;
    const cell = Math.floor(prey.y) * game.size + Math.floor(prey.x);
    prey.trail = [cell];
    game.trailOwner[cell] = 2;

    const hunter = game.players[0];
    hunter.x = prey.x - 3;
    hunter.y = prey.y;
    const angle = chooseBotAngle(game, hunter, "mean");
    const toward = Math.atan2(prey.y - hunter.y, prey.x - hunter.x);
    const diff = Math.abs(Math.atan2(Math.sin(angle - toward), Math.cos(angle - toward)));
    expect(diff).toBeLessThan(0.9);
  });
});
