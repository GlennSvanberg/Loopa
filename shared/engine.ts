import {
  captureLoop,
  cellTouchesComponentOrOwner,
  clearOwner,
  componentTouchesOwner,
  countArenaCells,
  countOwned,
  createIslandScratch,
  idx,
  insideArena,
  labelOwnerComponents,
  paintDisk,
  rasterLine,
  recolorComponent,
  type IslandScratch,
} from "./grid";
import { chooseBotAngle } from "./bots";
import type {
  DeathReason,
  GamePhase,
  GameSnapshot,
  KillEvent,
  LobbySettings,
  PlayerInfo,
  PublicPlayer,
} from "./types";

export const TICK_HZ = 30;
export const TICK_DT = 1 / TICK_HZ;
export const RESPAWN_MS = 2500;
/** Paper.io 2-like turn rate: responsive arcs, never a 90° snap. */
export const MAX_TURN_RATE = 6.2;
export const REFERENCE_GRID = 128;
export const SELF_TRAIL_GRACE = 22;
export const HEAD_HIT_RADIUS = 0.82;
/** Keep the rider visually inside the painted ring while still hugging the wall. */
export const WALL_MARGIN = 1.15;
export const EDGE_BOOST_RIM_MARGIN = 0.6;
export const EDGE_BOOST_RAMP_SEC = 2.0;
export const EDGE_BOOST_DECAY_SEC = 0.75;
export const EDGE_BOOST_MAX_BONUS = 0.75;

export function playableRadius(arenaRadius: number): number {
  return Math.max(1, arenaRadius - WALL_MARGIN);
}

const ARENA_GRID: Record<LobbySettings["arenaSize"], number> = {
  small: 144,
  normal: 192,
  large: 240,
};

const SPEED_CELLS: Record<LobbySettings["speed"], number> = {
  calm: 11,
  normal: 16,
  fast: 22,
};

export function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function turnRateForSpeed(speed: number): number {
  const scaled = MAX_TURN_RATE * (0.92 + 0.08 * (speed / 24));
  return Math.min(6.8, Math.max(5.5, scaled));
}

export function rotateToward(current: number, target: number, maxDelta: number): number {
  const delta = shortestAngleDelta(current, target);
  if (Math.abs(delta) <= maxDelta) return current + delta;
  return current + Math.sign(delta) * maxDelta;
}

export function arenaGridSize(arenaSize: LobbySettings["arenaSize"]): number {
  return ARENA_GRID[arenaSize];
}

export interface SimPlayer {
  id: number;
  name: string;
  color: string;
  isBot: boolean;
  x: number;
  y: number;
  angle: number;
  targetAngle: number;
  alive: boolean;
  outside: boolean;
  hasInput: boolean;
  trail: number[];
  trailPath: Array<{ x: number; y: number }>;
  edgeBoost: number;
  kills: number;
  respawnAtTick: number | null;
  spawnX: number;
  spawnY: number;
  deathReason: DeathReason | null;
  killedByName: string | null;
  botMemory: BotMemory;
}

export interface BotMemory {
  mode: "expand" | "return" | "hunt" | "flee";
  waypointX: number;
  waypointY: number;
  loopStep: number;
  wanderAngle: number;
  thinkAt: number;
}

export interface GameState {
  size: number;
  arenaCx: number;
  arenaCy: number;
  arenaRadius: number;
  arenaCells: number;
  territory: Uint8Array;
  trailOwner: Uint8Array;
  players: SimPlayer[];
  settings: LobbySettings;
  phase: GamePhase;
  tick: number;
  timeLeftMs: number;
  territoryVersion: number;
  killFeed: KillEvent[];
  winnerIds: number[];
  rng: () => number;
  speed: number;
  homeRadius: number;
  islandScratch: IslandScratch;
}

export interface CreateGameOptions {
  gridSize?: number;
  seed?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createGame(
  settings: LobbySettings,
  roster: PlayerInfo[],
  options: CreateGameOptions = {},
): GameState {
  const size = options.gridSize ?? ARENA_GRID[settings.arenaSize];
  const arenaCx = size / 2;
  const arenaCy = size / 2;
  const arenaRadius = size / 2 - 1.6;
  const rng = mulberry32(options.seed ?? (Date.now() % 1_000_000_007));
  const game: GameState = {
    size,
    arenaCx,
    arenaCy,
    arenaRadius,
    arenaCells: countArenaCells(size, arenaCx, arenaCy, arenaRadius),
    territory: new Uint8Array(size * size),
    trailOwner: new Uint8Array(size * size),
    players: [],
    settings: { ...settings },
    phase: "playing",
    tick: 0,
    timeLeftMs: settings.mode === "timed" ? settings.durationSec * 1000 : 0,
    territoryVersion: 1,
    killFeed: [],
    winnerIds: [],
    rng,
    speed: SPEED_CELLS[settings.speed] * (size / REFERENCE_GRID),
    homeRadius: Math.max(8, size * 0.055),
    islandScratch: createIslandScratch(size * size),
  };

  const placed: Array<{ x: number; y: number }> = [];
  for (const info of roster) {
    const spawn = pickSpawn(game, placed);
    placed.push(spawn);
    const player: SimPlayer = {
      id: info.id,
      name: info.name,
      color: info.color,
      isBot: info.isBot,
      x: spawn.x,
      y: spawn.y,
      angle: Math.atan2(arenaCy - spawn.y, arenaCx - spawn.x),
      targetAngle: Math.atan2(arenaCy - spawn.y, arenaCx - spawn.x),
      alive: true,
      outside: false,
      hasInput: info.isBot,
      trail: [],
      trailPath: [],
      edgeBoost: 0,
      kills: 0,
      respawnAtTick: null,
      spawnX: spawn.x,
      spawnY: spawn.y,
      deathReason: null,
      killedByName: null,
      botMemory: {
        mode: "expand",
        waypointX: spawn.x,
        waypointY: spawn.y,
        loopStep: 0,
        wanderAngle: rng() * Math.PI * 2,
        thinkAt: 0,
      },
    };
    game.players.push(player);
    paintDisk(
      game.territory,
      game.size,
      player.id,
      spawn.x,
      spawn.y,
      game.homeRadius,
      game.arenaCx,
      game.arenaCy,
      game.arenaRadius,
    );
  }
  return game;
}

function pickSpawn(game: GameState, placed: Array<{ x: number; y: number }>): { x: number; y: number } {
  const minDist = game.homeRadius * 3.4;
  for (let attempt = 0; attempt < 80; attempt++) {
    const ang = game.rng() * Math.PI * 2;
    const rad = game.rng() * (game.arenaRadius - game.homeRadius - 3);
    const x = game.arenaCx + Math.cos(ang) * rad;
    const y = game.arenaCy + Math.sin(ang) * rad;
    if (placed.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= minDist ** 2)) {
      return { x, y };
    }
  }
  const i = placed.length;
  const ang = (i / Math.max(1, placed.length + 1)) * Math.PI * 2;
  const rad = game.arenaRadius * 0.45;
  return {
    x: game.arenaCx + Math.cos(ang) * rad,
    y: game.arenaCy + Math.sin(ang) * rad,
  };
}

export function setPlayerAngle(game: GameState, playerId: number, angle: number): void {
  const p = game.players.find((pl) => pl.id === playerId);
  if (!p || !p.alive) return;
  if (!Number.isFinite(angle)) return;
  p.targetAngle = Math.atan2(Math.sin(angle), Math.cos(angle));
  p.hasInput = true;
}

export function forcePlayer(game: GameState, playerId: number, x: number, y: number): void {
  const p = game.players.find((pl) => pl.id === playerId);
  if (!p) return;
  clearTrail(game, p);
  p.x = x;
  p.y = y;
  p.outside = !ownsCell(game, p, x, y);
  p.edgeBoost = 0;
}

export function tickGame(game: GameState): void {
  if (game.phase !== "playing") return;
  game.tick += 1;

  if (game.settings.mode === "timed") {
    game.timeLeftMs = Math.max(0, game.timeLeftMs - TICK_DT * 1000);
  }

  for (const p of game.players) {
    if (!p.alive && p.respawnAtTick !== null && game.tick >= p.respawnAtTick) {
      respawn(game, p);
    }
  }

  for (const p of game.players) {
    if (!p.alive) continue;
    if (p.isBot) {
      p.targetAngle = chooseBotAngle(game, p, game.settings.botDifficulty);
      p.hasInput = true;
    } else if (!p.hasInput) {
      continue;
    }
    movePlayer(game, p);
  }

  resolveHeadCollisions(game);
  resolveRound(game);
}

function boostedSpeed(game: GameState, p: SimPlayer): number {
  return game.speed * (1 + EDGE_BOOST_MAX_BONUS * p.edgeBoost);
}

function updateEdgeBoost(
  game: GameState,
  p: SimPlayer,
  prevX: number,
  prevY: number,
): void {
  if (!p.alive) {
    p.edgeBoost = 0;
    return;
  }
  const maxR = playableRadius(game.arenaRadius);
  const dist = Math.hypot(p.x - game.arenaCx, p.y - game.arenaCy);
  const moved = Math.hypot(p.x - prevX, p.y - prevY);
  const onRim = dist >= maxR - EDGE_BOOST_RIM_MARGIN;
  const rx = p.x - game.arenaCx;
  const ry = p.y - game.arenaCy;
  const radialMove =
    dist > 1e-6 ? ((p.x - prevX) * rx + (p.y - prevY) * ry) / dist : 0;
  const tangentialMove = Math.sqrt(Math.max(0, moved * moved - radialMove * radialMove));
  const gliding = onRim && moved > 0.02 && tangentialMove >= Math.abs(radialMove) * 0.45;
  if (gliding) {
    p.edgeBoost = Math.min(1, p.edgeBoost + TICK_DT / EDGE_BOOST_RAMP_SEC);
  } else {
    p.edgeBoost = Math.max(0, p.edgeBoost - TICK_DT / EDGE_BOOST_DECAY_SEC);
  }
}

function movePlayer(game: GameState, p: SimPlayer): void {
  const speed = boostedSpeed(game, p);
  const maxTurn = turnRateForSpeed(speed) * TICK_DT;
  p.angle = rotateToward(p.angle, p.targetAngle, maxTurn);

  const dist = speed * TICK_DT;
  const stepped = clampToPlayable(
    game,
    p.x + Math.cos(p.angle) * dist,
    p.y + Math.sin(p.angle) * dist,
  );
  const nx = stepped.x;
  const ny = stepped.y;

  const x0 = Math.floor(p.x);
  const y0 = Math.floor(p.y);
  const x1 = Math.floor(nx);
  const y1 = Math.floor(ny);
  const cells = playableTrailCells(game, rasterLine(x0, y0, x1, y1));
  const prevX = p.x;
  const prevY = p.y;
  const exitCell =
    !p.outside && ownsCell(game, p, p.x, p.y) ? idx(game.size, x0, y0) : p.trail[p.trail.length - 1];

  p.x = nx;
  p.y = ny;

  for (const [cx, cy] of cells) {
    if (cx < 0 || cy < 0 || cx >= game.size || cy >= game.size) continue;
    if (!insideArena(game.size, cx, cy, game.arenaCx, game.arenaCy, game.arenaRadius)) {
      continue;
    }
    const cell = idx(game.size, cx, cy);
    const trailOwner = game.trailOwner[cell];
    if (trailOwner !== 0) {
      if (trailOwner === p.id) {
        if (!isRecentOwnTrail(game, p, cell)) {
          killPlayer(game, p, p.id, "self");
          return;
        }
      } else {
        const victim = game.players.find((o) => o.id === trailOwner);
        if (victim && victim.alive) {
          killPlayer(game, victim, p.id, "cut");
        }
      }
    }

    const onOwn = game.territory[cell] === p.id;
    if (!onOwn) {
      p.outside = true;
      if (p.trail.length === 0 && exitCell !== undefined) {
        paintTrailBridge(game, p, exitCell, cell);
      } else if (p.trail.length > 0) {
        paintTrailBridge(game, p, p.trail[p.trail.length - 1], cell);
      }
      if (game.trailOwner[cell] !== p.id) {
        game.trailOwner[cell] = p.id;
        p.trail.push(cell);
      }
    } else if (p.outside && p.trail.length > 0) {
      paintTrailBridge(game, p, p.trail[p.trail.length - 1], cell);
      closeLoop(game, p);
    } else {
      p.outside = false;
    }
  }

  if (p.alive && p.outside) {
    if (p.trailPath.length === 0) p.trailPath.push({ x: prevX, y: prevY });
    recordTrailPoint(p);
  }
  updateEdgeBoost(game, p, prevX, prevY);
}

function clampToPlayable(game: GameState, x: number, y: number): { x: number; y: number } {
  const dx = x - game.arenaCx;
  const dy = y - game.arenaCy;
  const dist = Math.hypot(dx, dy);
  const maxDist = playableRadius(game.arenaRadius);
  if (dist <= maxDist || dist === 0) return { x, y };
  const scale = maxDist / dist;
  return {
    x: game.arenaCx + dx * scale,
    y: game.arenaCy + dy * scale,
  };
}

function snapCellInsideArena(game: GameState, x: number, y: number): [number, number] | null {
  let cx = Math.max(0, Math.min(game.size - 1, x));
  let cy = Math.max(0, Math.min(game.size - 1, y));
  if (insideArena(game.size, cx, cy, game.arenaCx, game.arenaCy, game.arenaRadius)) {
    return [cx, cy];
  }
  for (let i = 0; i < 10; i++) {
    const towardX = game.arenaCx - (cx + 0.5);
    const towardY = game.arenaCy - (cy + 0.5);
    if (Math.abs(towardX) >= Math.abs(towardY)) cx += Math.sign(towardX) || 0;
    else cy += Math.sign(towardY) || 0;
    cx = Math.max(0, Math.min(game.size - 1, cx));
    cy = Math.max(0, Math.min(game.size - 1, cy));
    if (insideArena(game.size, cx, cy, game.arenaCx, game.arenaCy, game.arenaRadius)) {
      return [cx, cy];
    }
  }
  return null;
}

/** Keep wall-hug trails in-bounds and 4-connected so loops still seal cleanly. */
function playableTrailCells(
  game: GameState,
  cells: Array<[number, number]>,
): Array<[number, number]> {
  const mapped: Array<[number, number]> = [];
  for (const [x, y] of cells) {
    const snapped = snapCellInsideArena(game, x, y);
    if (!snapped) continue;
    const last = mapped[mapped.length - 1];
    if (last && last[0] === snapped[0] && last[1] === snapped[1]) continue;
    if (last && Math.abs(last[0] - snapped[0]) + Math.abs(last[1] - snapped[1]) !== 1) {
      const bridge = rasterLine(last[0], last[1], snapped[0], snapped[1]);
      for (const [bx, by] of bridge) {
        const inner = snapCellInsideArena(game, bx, by);
        if (!inner) continue;
        const prev = mapped[mapped.length - 1];
        if (prev && prev[0] === inner[0] && prev[1] === inner[1]) continue;
        mapped.push(inner);
      }
      continue;
    }
    mapped.push(snapped);
  }
  return mapped;
}

function recordTrailPoint(p: SimPlayer): void {
  const last = p.trailPath[p.trailPath.length - 1];
  if (!last) {
    p.trailPath.push({ x: p.x, y: p.y });
    return;
  }
  const dist = Math.hypot(p.x - last.x, p.y - last.y);
  if (dist >= 0.1) p.trailPath.push({ x: p.x, y: p.y });
  else {
    last.x = p.x;
    last.y = p.y;
  }
}

function cellCenterOf(game: GameState, cell: number): { x: number; y: number } {
  return { x: (cell % game.size) + 0.5, y: Math.floor(cell / game.size) + 0.5 };
}

function paintTrailBridge(game: GameState, p: SimPlayer, fromCell: number, toCell: number): void {
  const ax = fromCell % game.size;
  const ay = Math.floor(fromCell / game.size);
  const bx = toCell % game.size;
  const by = Math.floor(toCell / game.size);
  if (Math.abs(ax - bx) + Math.abs(ay - by) <= 1) return;
  const bridge = rasterLine(ax, ay, bx, by);
  for (const [cx, cy] of bridge) {
    if (!insideArena(game.size, cx, cy, game.arenaCx, game.arenaCy, game.arenaRadius)) continue;
    const cell = idx(game.size, cx, cy);
    if (game.territory[cell] === p.id) continue;
    if (game.trailOwner[cell] !== p.id) {
      game.trailOwner[cell] = p.id;
      p.trail.push(cell);
    }
  }
}

function isRecentOwnTrail(game: GameState, p: SimPlayer, cell: number): boolean {
  let dist = 0;
  for (let i = p.trail.length - 1; i >= 0; i--) {
    const current = p.trail[i];
    if (i < p.trail.length - 1) {
      const a = cellCenterOf(game, current);
      const b = cellCenterOf(game, p.trail[i + 1]);
      dist += Math.hypot(a.x - b.x, a.y - b.y);
    }
    if (current === cell) return dist <= SELF_TRAIL_GRACE;
    if (dist > SELF_TRAIL_GRACE) return false;
  }
  return false;
}

function isSafeInside(game: GameState, p: SimPlayer): boolean {
  return p.alive && p.trail.length === 0 && ownsCell(game, p, p.x, p.y);
}

function resolveHeadCollisions(game: GameState): void {
  const hits: Array<[SimPlayer, SimPlayer]> = [];
  for (let i = 0; i < game.players.length; i++) {
    const a = game.players[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < game.players.length; j++) {
      const b = game.players[j];
      if (!b.alive) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > HEAD_HIT_RADIUS) continue;
      hits.push([a, b]);
    }
  }
  for (const [a, b] of hits) {
    if (!a.alive || !b.alive) continue;
    const aSafe = isSafeInside(game, a);
    const bSafe = isSafeInside(game, b);
    if (aSafe || bSafe) continue;
    if (a.outside && b.outside) {
      killPlayer(game, a, b.id, "head_on");
      killPlayer(game, b, a.id, "head_on");
    }
  }
}

function ownsCell(game: GameState, p: SimPlayer, x: number, y: number): boolean {
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= game.size || cy >= game.size) return false;
  return game.territory[idx(game.size, cx, cy)] === p.id;
}

function paintOwnedBridge(game: GameState, owner: number, fromCell: number, toCell: number): void {
  const ax = fromCell % game.size;
  const ay = Math.floor(fromCell / game.size);
  const bx = toCell % game.size;
  const by = Math.floor(toCell / game.size);
  if (Math.abs(ax - bx) + Math.abs(ay - by) <= 1) return;
  const bridge = rasterLine(ax, ay, bx, by);
  for (const [cx, cy] of bridge) {
    if (!insideArena(game.size, cx, cy, game.arenaCx, game.arenaCy, game.arenaRadius)) continue;
    game.territory[idx(game.size, cx, cy)] = owner;
  }
}

function solidifyTrailCells(game: GameState, owner: number, trail: number[]): void {
  for (let i = 0; i < trail.length; i++) {
    const cell = trail[i];
    game.territory[cell] = owner;
    if (game.trailOwner[cell] === owner) game.trailOwner[cell] = 0;
    if (i > 0) paintOwnedBridge(game, owner, trail[i - 1], cell);
  }
}

function inheritCutTerritory(game: GameState, killer: SimPlayer, victim: SimPlayer): void {
  const killerSlot = killer.id;
  const victimSlot = victim.id;
  const victimTrail = victim.trail.slice();
  for (let i = 0; i < game.territory.length; i++) {
    if (game.territory[i] === victimSlot) {
      game.territory[i] = killerSlot;
    }
    if (game.trailOwner[i] === victimSlot) {
      game.territory[i] = killerSlot;
      game.trailOwner[i] = 0;
    }
  }
  solidifyTrailCells(game, killerSlot, victimTrail);
  if (killer.trail.length > 0) {
    solidifyTrailCells(game, killerSlot, killer.trail);
    const lastKiller = killer.trail[killer.trail.length - 1];
    if (victimTrail.length > 0) {
      let nearest = victimTrail[0];
      let best = Infinity;
      const lx = lastKiller % game.size;
      const ly = Math.floor(lastKiller / game.size);
      for (const cell of victimTrail) {
        const d =
          Math.abs((cell % game.size) - lx) + Math.abs(Math.floor(cell / game.size) - ly);
        if (d < best) {
          best = d;
          nearest = cell;
        }
      }
      paintOwnedBridge(game, killerSlot, lastKiller, nearest);
    }
  }

  const captureTrail = killer.trail.length > 0 ? killer.trail : victimTrail;
  captureLoop(
    game.territory,
    game.trailOwner,
    game.size,
    killerSlot,
    captureTrail,
    game.arenaCx,
    game.arenaCy,
    game.arenaRadius,
  );
  killer.trail = [];
  killer.trailPath = [];
  killer.outside = !ownsCell(game, killer, killer.x, killer.y);
  victim.trail = [];
  victim.trailPath = [];
  victim.outside = false;
  connectOwnedComponents(game, killer.id);
  game.territoryVersion++;
  enforceSingleIslands(game, killer.id);
  wipePlayersWithoutLand(game, killer.id);
}

function connectOwnedComponents(game: GameState, owner: number): void {
  const scratch = game.islandScratch;
  const parent = scratch.parent;
  const queue = scratch.queue;
  for (let guard = 0; guard < 8; guard++) {
    const count = labelOwnerComponents(game.territory, game.size, owner, scratch);
    if (count <= 1) return;
    const main = pickLargestComponent(scratch, count);
    parent.fill(-1);
    let qh = 0;
    let qt = 0;
    for (let cell = 0; cell < game.territory.length; cell++) {
      if (scratch.componentOf[cell] !== main) continue;
      parent[cell] = cell;
      queue[qt++] = cell;
    }
    let hit = -1;
    const tryVisit = (from: number, nx: number, ny: number) => {
      if (hit >= 0) return;
      if (nx < 0 || ny < 0 || nx >= game.size || ny >= game.size) return;
      const ni = idx(game.size, nx, ny);
      if (parent[ni] !== -1) return;
      parent[ni] = from;
      if (scratch.componentOf[ni] > 0 && scratch.componentOf[ni] !== main) {
        hit = ni;
        return;
      }
      queue[qt++] = ni;
    };
    while (qh < qt && hit < 0) {
      const cell = queue[qh++];
      const x = cell % game.size;
      const y = Math.floor(cell / game.size);
      tryVisit(cell, x + 1, y);
      tryVisit(cell, x - 1, y);
      tryVisit(cell, x, y + 1);
      tryVisit(cell, x, y - 1);
    }
    if (hit < 0) return;
    let walk = hit;
    while (walk !== parent[walk]) {
      const x = walk % game.size;
      const y = Math.floor(walk / game.size);
      if (insideArena(game.size, x, y, game.arenaCx, game.arenaCy, game.arenaRadius)) {
        game.territory[walk] = owner;
        if (game.trailOwner[walk] === owner) game.trailOwner[walk] = 0;
      }
      walk = parent[walk];
    }
  }
}

function pickLargestComponent(scratch: IslandScratch, count: number): number {
  let best = 1;
  for (let id = 2; id <= count; id++) {
    if (scratch.sizes[id] > scratch.sizes[best]) best = id;
  }
  return best;
}

function pickKeepComponent(
  game: GameState,
  player: SimPlayer,
  componentCount: number,
): number {
  const scratch = game.islandScratch;
  const cx = Math.floor(player.x);
  const cy = Math.floor(player.y);
  if (cx >= 0 && cy >= 0 && cx < game.size && cy < game.size) {
    const here = idx(game.size, cx, cy);
    if (game.territory[here] === player.id && scratch.componentOf[here] > 0) {
      return scratch.componentOf[here];
    }
  }

  if (player.trail.length > 0) {
    const start = player.trail[0];
    for (let id = 1; id <= componentCount; id++) {
      if (
        cellTouchesComponentOrOwner(
          game.size,
          start,
          scratch.componentOf,
          id,
          game.territory,
          player.id,
        )
      ) {
        return id;
      }
    }
  }

  let best = 1;
  let bestSize = -1;
  let bestDist = Infinity;
  for (let id = 1; id <= componentCount; id++) {
    const size = scratch.sizes[id];
    const mx = scratch.sumX[id] / size;
    const my = scratch.sumY[id] / size;
    const dist = (mx + 0.5 - player.x) ** 2 + (my + 0.5 - player.y) ** 2;
    if (size > bestSize || (size === bestSize && dist < bestDist)) {
      best = id;
      bestSize = size;
      bestDist = dist;
    }
  }
  return best;
}

function keepMainIsland(game: GameState, player: SimPlayer): void {
  const count = labelOwnerComponents(game.territory, game.size, player.id, game.islandScratch);
  if (count <= 1) return;
  const keep = pickKeepComponent(game, player, count);
  for (let id = 1; id <= count; id++) {
    if (id === keep) continue;
    recolorComponent(game.territory, game.islandScratch.componentOf, id, 0);
  }
}

function transferSplitIslands(game: GameState, victim: SimPlayer, attackerId: number | null): void {
  const count = labelOwnerComponents(game.territory, game.size, victim.id, game.islandScratch);
  if (count <= 1) return;
  const keep = pickKeepComponent(game, victim, count);
  const pending: number[] = [];
  for (let id = 1; id <= count; id++) {
    if (id !== keep) pending.push(id);
  }

  if (attackerId === null) {
    for (const id of pending) {
      recolorComponent(game.territory, game.islandScratch.componentOf, id, 0);
    }
    return;
  }

  let progressed = true;
  while (pending.length > 0 && progressed) {
    progressed = false;
    for (let i = pending.length - 1; i >= 0; i--) {
      const id = pending[i];
      if (
        componentTouchesOwner(
          game.territory,
          game.size,
          game.islandScratch.componentOf,
          id,
          attackerId,
        )
      ) {
        recolorComponent(game.territory, game.islandScratch.componentOf, id, attackerId);
        pending.splice(i, 1);
        progressed = true;
      }
    }
  }
  for (const id of pending) {
    recolorComponent(game.territory, game.islandScratch.componentOf, id, 0);
  }
}

function enforceSingleIslands(game: GameState, attackerId: number | null): void {
  for (const player of game.players) {
    if (!player.alive) continue;
    if (attackerId !== null && player.id === attackerId) continue;
    transferSplitIslands(game, player, attackerId);
  }
  if (attackerId !== null) {
    const attacker = game.players.find((p) => p.id === attackerId);
    if (attacker?.alive) keepMainIsland(game, attacker);
  }
  for (const player of game.players) {
    if (!player.alive) continue;
    keepMainIsland(game, player);
  }
  game.territoryVersion++;
}

function wipePlayersWithoutLand(game: GameState, killerId: number | null): void {
  for (const other of game.players) {
    if (!other.alive) continue;
    if (killerId !== null && other.id === killerId) continue;
    if (countOwned(game.territory, other.id) === 0) {
      killPlayer(game, other, killerId, "wiped");
    }
  }
}

function closeLoop(game: GameState, p: SimPlayer): void {
  captureLoop(
    game.territory,
    game.trailOwner,
    game.size,
    p.id,
    p.trail,
    game.arenaCx,
    game.arenaCy,
    game.arenaRadius,
  );
  p.trail = [];
  p.trailPath = [];
  p.outside = false;
  game.territoryVersion++;
  enforceSingleIslands(game, p.id);
  wipePlayersWithoutLand(game, p.id);
}

function clearTrail(game: GameState, p: SimPlayer): void {
  for (const cell of p.trail) {
    if (game.trailOwner[cell] === p.id) game.trailOwner[cell] = 0;
  }
  p.trail = [];
  p.trailPath = [];
  p.outside = false;
}

function killPlayer(
  game: GameState,
  victim: SimPlayer,
  killerId: number | null,
  reason: DeathReason,
): void {
  if (!victim.alive) return;
  victim.alive = false;

  const killer = killerId !== null ? game.players.find((p) => p.id === killerId) : undefined;
  const inheritOnCut =
    reason === "cut" && killer !== undefined && killer.alive && killer.id !== victim.id;

  victim.edgeBoost = 0;

  if (inheritOnCut) {
    inheritCutTerritory(game, killer, victim);
  } else {
    clearTrail(game, victim);
    clearOwner(game.territory, victim.id);
    game.territoryVersion++;
    enforceSingleIslands(game, killer && killer.alive && killer.id !== victim.id ? killer.id : null);
    wipePlayersWithoutLand(game, killer && killer.id !== victim.id ? killer.id : null);
  }
  if (killer && killer.id !== victim.id) killer.kills += 1;
  victim.deathReason = reason;
  victim.killedByName = killer && killer.id !== victim.id ? killer.name : null;

  game.killFeed.unshift({
    tick: game.tick,
    killerId: killer && killer.id !== victim.id ? killer.id : null,
    killerName: killer && killer.id !== victim.id ? killer.name : victim.name,
    victimId: victim.id,
    victimName: victim.name,
    reason,
  });
  if (game.killFeed.length > 8) game.killFeed.length = 8;

  if (game.settings.mode === "timed") {
    victim.respawnAtTick = game.tick + Math.round(RESPAWN_MS / (TICK_DT * 1000));
  } else {
    victim.respawnAtTick = null;
  }
}

function respawn(game: GameState, p: SimPlayer): void {
  const others = game.players.filter((o) => o.alive).map((o) => ({ x: o.x, y: o.y }));
  const spawn = pickSpawn(game, others);
  p.x = spawn.x;
  p.y = spawn.y;
  p.spawnX = spawn.x;
  p.spawnY = spawn.y;
  p.alive = true;
  p.outside = false;
  p.trail = [];
  p.trailPath = [];
  p.edgeBoost = 0;
  p.respawnAtTick = null;
  p.deathReason = null;
  p.killedByName = null;
  p.angle = Math.atan2(game.arenaCy - spawn.y, game.arenaCx - spawn.x);
  p.targetAngle = p.angle;
  p.hasInput = p.isBot;
  p.botMemory.mode = "expand";
  p.botMemory.loopStep = 0;
  paintDisk(
    game.territory,
    game.size,
    p.id,
    spawn.x,
    spawn.y,
    game.homeRadius,
    game.arenaCx,
    game.arenaCy,
    game.arenaRadius,
  );
  game.territoryVersion++;
  enforceSingleIslands(game, p.id);
  wipePlayersWithoutLand(game, p.id);
}

function resolveRound(game: GameState): void {
  if (game.settings.mode === "timed") {
    if (game.timeLeftMs <= 0) {
      game.phase = "ended";
      game.winnerIds = leadersByTerritory(game);
    }
    return;
  }

  const standing = game.players.filter((p) => p.alive || p.respawnAtTick !== null);
  const alive = game.players.filter((p) => p.alive);
  if (game.players.length >= 2 && alive.length <= 1 && standing.length <= 1) {
    game.phase = "ended";
    game.winnerIds = alive.length === 1 ? [alive[0].id] : leadersByTerritory(game);
  }
}

function leadersByTerritory(game: GameState): number[] {
  let best = -1;
  const ids: number[] = [];
  for (const p of game.players) {
    const cells = countOwned(game.territory, p.id);
    if (cells > best) {
      best = cells;
      ids.length = 0;
      ids.push(p.id);
    } else if (cells === best) {
      ids.push(p.id);
    }
  }
  return ids;
}

export function snapshotGame(game: GameState): GameSnapshot {
  const players: PublicPlayer[] = game.players.map((p) => {
    const cells = countOwned(game.territory, p.id);
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      x: p.x,
      y: p.y,
      angle: p.angle,
      alive: p.alive,
      isBot: p.isBot,
      cells,
      pct: game.arenaCells === 0 ? 0 : (cells / game.arenaCells) * 100,
      kills: p.kills,
      outside: p.outside,
      respawnInMs:
        p.respawnAtTick === null ? 0 : Math.max(0, (p.respawnAtTick - game.tick) * TICK_DT * 1000),
      edgeBoost: p.edgeBoost,
      trailPath: p.trailPath.map((pt) => ({ x: pt.x, y: pt.y })),
      deathReason: p.deathReason,
      killedByName: p.killedByName,
    };
  });
  players.sort((a, b) => b.pct - a.pct);

  return {
    tick: game.tick,
    phase: game.phase,
    timeLeftMs: game.timeLeftMs,
    gridSize: game.size,
    arenaCx: game.arenaCx,
    arenaCy: game.arenaCy,
    arenaRadius: game.arenaRadius,
    territoryVersion: game.territoryVersion,
    territory: game.territory,
    trailOwner: game.trailOwner,
    players,
    killFeed: game.killFeed,
    winnerIds: game.winnerIds,
    settings: game.settings,
  };
}

export function livingCount(game: GameState): number {
  return game.players.filter((p) => p.alive).length;
}
