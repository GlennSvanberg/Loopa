import { idx, insideArena } from "./grid";
import type { BotDifficulty } from "./types";
import { playableRadius, type GameState, type SimPlayer } from "./engine";

function angDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

export function chooseBotAngle(game: GameState, bot: SimPlayer, difficulty: BotDifficulty): number {
  if (!bot.alive) return bot.angle;

  const threat = nearestThreat(game, bot);
  const prey = nearestTrailPrey(game, bot);
  const home = nearestHomeCell(game, bot);

  const scale = game.size / 128;
  const huntRange = (difficulty === "easy" ? 7 : difficulty === "normal" ? 12 : 18) * scale;
  const fleeRange = (difficulty === "easy" ? 5 : difficulty === "normal" ? 7 : 9) * scale;
  const loopOut = Math.max(
    (difficulty === "easy" ? 6 : difficulty === "normal" ? 8 : 10) * scale,
    game.homeRadius + 3.2,
  );

  if (bot.outside && threat && threat.dist < fleeRange && home) {
    bot.botMemory.mode = "flee";
    return Math.atan2(home.y - bot.y, home.x - bot.x);
  }

  if (prey && prey.dist < huntRange && difficulty !== "easy") {
    bot.botMemory.mode = "hunt";
    return Math.atan2(prey.y - bot.y, prey.x - bot.x);
  }
  if (prey && prey.dist < huntRange && difficulty === "easy" && game.rng() < 0.35) {
    return Math.atan2(prey.y - bot.y, prey.x - bot.x);
  }

  if (!bot.outside) {
    if (game.tick >= bot.botMemory.thinkAt) {
      bot.botMemory.thinkAt = game.tick + 8;
      bot.botMemory.loopStep = 0;
      bot.botMemory.mode = "expand";
      const heading = bot.angle + (game.rng() - 0.5) * 1.2;
      bot.botMemory.wanderAngle = heading;
      bot.botMemory.waypointX = clampArena(
        game,
        bot.x + Math.cos(heading) * loopOut,
        bot.y + Math.sin(heading) * loopOut,
      ).x;
      bot.botMemory.waypointY = clampArena(
        game,
        bot.x + Math.cos(heading) * loopOut,
        bot.y + Math.sin(heading) * loopOut,
      ).y;
    }
    const wall = wallAvoid(game, bot);
    if (wall !== null) return wall;
    return Math.atan2(bot.botMemory.waypointY - bot.y, bot.botMemory.waypointX - bot.x);
  }

  // Outside: complete a rectangular-ish loop then return home.
  if (bot.botMemory.loopStep === 0) {
    if (dist(bot.x, bot.y, bot.botMemory.waypointX, bot.botMemory.waypointY) < 1.1) {
      bot.botMemory.loopStep = 1;
      const side = bot.botMemory.wanderAngle + Math.PI / 2;
      const next = clampArena(
        game,
        bot.x + Math.cos(side) * loopOut,
        bot.y + Math.sin(side) * loopOut,
      );
      bot.botMemory.waypointX = next.x;
      bot.botMemory.waypointY = next.y;
    }
  } else if (bot.botMemory.loopStep === 1) {
    if (dist(bot.x, bot.y, bot.botMemory.waypointX, bot.botMemory.waypointY) < 1.1) {
      bot.botMemory.loopStep = 2;
    }
  }

  const wall = wallAvoid(game, bot);
  if (wall !== null) return wall;

  if (bot.botMemory.loopStep >= 2 && home) {
    bot.botMemory.mode = "return";
    return Math.atan2(home.y - bot.y, home.x - bot.x);
  }

  const targetAngle = Math.atan2(
    bot.botMemory.waypointY - bot.y,
    bot.botMemory.waypointX - bot.x,
  );
  // Keep a little inertia so trails look smooth.
  const blended = bot.angle + angDiff(targetAngle, bot.angle) * 0.65;
  return blended;
}

function nearestThreat(game: GameState, bot: SimPlayer): { dist: number } | null {
  if (bot.trail.length === 0) return null;
  let best = Infinity;
  for (const other of game.players) {
    if (!other.alive || other.id === bot.id) continue;
    for (const cell of bot.trail) {
      const x = (cell % game.size) + 0.5;
      const y = Math.floor(cell / game.size) + 0.5;
      const d = dist(other.x, other.y, x, y);
      if (d < best) best = d;
    }
  }
  return best < Infinity ? { dist: best } : null;
}

function nearestTrailPrey(
  game: GameState,
  bot: SimPlayer,
): { x: number; y: number; dist: number } | null {
  let best: { x: number; y: number; dist: number } | null = null;
  for (const other of game.players) {
    if (!other.alive || other.id === bot.id) continue;
    for (const cell of other.trail) {
      const x = (cell % game.size) + 0.5;
      const y = Math.floor(cell / game.size) + 0.5;
      const d = dist(bot.x, bot.y, x, y);
      if (!best || d < best.dist) best = { x, y, dist: d };
    }
  }
  return best;
}

function nearestHomeCell(game: GameState, bot: SimPlayer): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  const radius = 18 * (game.size / 128);
  const minX = Math.max(0, Math.floor(bot.x - radius));
  const maxX = Math.min(game.size - 1, Math.ceil(bot.x + radius));
  const minY = Math.max(0, Math.floor(bot.y - radius));
  const maxY = Math.min(game.size - 1, Math.ceil(bot.y + radius));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (game.territory[idx(game.size, x, y)] !== bot.id) continue;
      const d = dist(bot.x, bot.y, x + 0.5, y + 0.5);
      if (d < bestD) {
        bestD = d;
        best = { x: x + 0.5, y: y + 0.5 };
      }
    }
  }
  if (best) return best;
  // Fallback: scan whole map if territory still exists.
  for (let i = 0; i < game.territory.length; i++) {
    if (game.territory[i] !== bot.id) continue;
    const x = (i % game.size) + 0.5;
    const y = Math.floor(i / game.size) + 0.5;
    const d = dist(bot.x, bot.y, x, y);
    if (d < bestD) {
      bestD = d;
      best = { x, y };
    }
  }
  return best;
}

function wallAvoid(game: GameState, bot: SimPlayer): number | null {
  const maxDist = playableRadius(game.arenaRadius);
  const fromCenter = Math.hypot(bot.x - game.arenaCx, bot.y - game.arenaCy);
  const look = Math.max(4.4, 4.4 * (game.size / 128));
  const nx = bot.x + Math.cos(bot.angle) * look;
  const ny = bot.y + Math.sin(bot.angle) * look;
  const dx = nx - game.arenaCx;
  const dy = ny - game.arenaCy;
  const lookDistSq = dx * dx + dy * dy;
  const hugging = fromCenter > maxDist - 2.6;
  if (!hugging && lookDistSq < (maxDist - 1.6) ** 2) {
    const cx = Math.floor(nx);
    const cy = Math.floor(ny);
    if (insideArena(game.size, cx, cy, game.arenaCx, game.arenaCy, game.arenaRadius - 1)) {
      return null;
    }
  }
  const inward = Math.atan2(game.arenaCy - bot.y, game.arenaCx - bot.x);
  if (!hugging) return inward;
  // Slide a little along the rim, then peel inward so bots never pin themselves.
  const tangent = Math.atan2(bot.y - game.arenaCy, bot.x - game.arenaCx) + Math.PI / 2;
  const ix = Math.cos(inward);
  const iy = Math.sin(inward);
  const tx = Math.cos(tangent);
  const ty = Math.sin(tangent);
  return Math.atan2(iy * 0.78 + ty * 0.22, ix * 0.78 + tx * 0.22);
}

function clampArena(game: GameState, x: number, y: number): { x: number; y: number } {
  const dx = x - game.arenaCx;
  const dy = y - game.arenaCy;
  const d = Math.hypot(dx, dy);
  const max = playableRadius(game.arenaRadius) - 1.6;
  if (d <= max) return { x, y };
  return {
    x: game.arenaCx + (dx / d) * max,
    y: game.arenaCy + (dy / d) * max,
  };
}
