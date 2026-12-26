import { describe, expect, it } from "vitest";
import {
  createGame,
  forcePlayer,
  playableRadius,
  shortestAngleDelta,
  tickGame,
  TICK_DT,
  turnRateForSpeed,
} from "../shared/engine";
import { countOwned } from "../shared/grid";
import { chooseBotAngle } from "../shared/bots";
import { circleArenaShape } from "../shared/arena";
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
      { gridSize: 96, seed: 7, arenaShape: circleArenaShape(48, 48, 46.4) },
    );
    const angle = chooseBotAngle(game, game.players[0], "normal");
    expect(Number.isFinite(angle)).toBe(true);
  });

  it("draws loops and captures territory over time", () => {
    const game = createGame(
      { ...settings, botDifficulty: "mean" },
      [{ id: 1, name: "Bot", color: "#2ec4b6", isBot: true }],
      { gridSize: 96, seed: 3, arenaShape: circleArenaShape(48, 48, 46.4) },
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
      { gridSize: 96, seed: 11, arenaShape: circleArenaShape(48, 48, 46.4) },
    );
    const prey = game.players[1];
    prey.x = prey.x + 7;
    prey.outside = true;
    const cell = Math.floor(prey.y) * game.size + Math.floor(prey.x);
    prey.trail = [cell];
    game.trailOwner[cell] = 2;

    const hunter = game.players[0];
    hunter.x = prey.x - 6;
    hunter.y = prey.y;
    const angle = chooseBotAngle(game, hunter, "mean");
    const toward = Math.atan2(prey.y - hunter.y, prey.x - hunter.x);
    const diff = Math.abs(Math.atan2(Math.sin(angle - toward), Math.cos(angle - toward)));
    expect(diff).toBeLessThan(0.9);
  });

  it("steers a bot inward after it reaches the arena wall", () => {
    const game = createGame(
      settings,
      [{ id: 1, name: "Bot", color: "#2ec4b6", isBot: true }],
      { gridSize: 96, seed: 8, arenaShape: circleArenaShape(48, 48, 46.4) },
    );
    const bot = game.players[0];
    const maxDist = playableRadius(game.arenaRadius);
    forcePlayer(game, 1, game.arenaCx - maxDist + 0.05, game.arenaCy);
    bot.angle = Math.PI;
    bot.targetAngle = Math.PI;
    bot.hasInput = true;
    const startDist = Math.hypot(bot.x - game.arenaCx, bot.y - game.arenaCy);
    for (let i = 0; i < 90; i++) tickGame(game);
    expect(game.players[0].alive).toBe(true);
    const endDist = Math.hypot(game.players[0].x - game.arenaCx, game.players[0].y - game.arenaCy);
    expect(endDist).toBeLessThanOrEqual(maxDist + 1e-6);
    expect(endDist).toBeLessThan(startDist + 0.4);
  });

  it("turns bots along a limited arc instead of snapping headings", () => {
    const game = createGame(
      settings,
      [{ id: 1, name: "Bot", color: "#2ec4b6", isBot: true }],
      { gridSize: 96, seed: 5, arenaShape: circleArenaShape(48, 48, 46.4) },
    );
    const bot = game.players[0];
    bot.angle = 0;
    bot.targetAngle = 0;
    const before = bot.angle;
    tickGame(game);
    const stepped = Math.abs(shortestAngleDelta(before, game.players[0].angle));
    expect(stepped).toBeLessThanOrEqual(turnRateForSpeed(game.speed) * TICK_DT + 1e-6);
    expect(game.players[0].targetAngle).toBeDefined();
  });
});
