import { describe, expect, it } from "vitest";
import {
  ARENA_SHAPE_KINDS,
  arenaBoundRadius,
  arenaShapesEqual,
  boundaryDistance,
  circleArenaShape,
  clampToPlayableShape,
  generateArenaShape,
  isInsideArena,
  isInsidePlayable,
  playableBoundaryDistance,
  sampleArenaOutline,
  shapeFingerprint,
  type ArenaShape,
  type ArenaShapeKind,
} from "../shared/arena";
import {
  createGame,
  forcePlayer,
  playableRadius,
  setPlayerAngle,
  snapshotGame,
  tickGame,
  WALL_MARGIN,
} from "../shared/engine";
import {
  captureLoop,
  countArenaCells,
  idx,
  insideArena,
  isFourConnected,
  paintDisk,
  rasterLine,
} from "../shared/grid";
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

const SIZE = 96;
const CX = SIZE / 2;
const CY = SIZE / 2;
const RADIUS = SIZE / 2 - 1.6;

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

function shapeOf(kind: ArenaShapeKind, seed = 11): ArenaShape {
  return generateArenaShape({
    cx: CX,
    cy: CY,
    radius: RADIUS,
    rng: mulberry32(seed),
    kind,
  });
}

function makeGame(kind: ArenaShapeKind, size = SIZE, seed = 4): GameState {
  return createGame(
    settings,
    [
      { id: 1, name: "Ada", color: "#ff4d6d", isBot: false },
      { id: 2, name: "Bo", color: "#3a86ff", isBot: false },
    ],
    { gridSize: size, seed, arenaShape: shapeOf(kind, seed + 20) },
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
  paintDisk(game.territory, game.size, playerId, x, y, game.homeRadius, game.arenaShape);
}

function countPlayableComponents(shape: ArenaShape, size: number): number {
  const seen = new Uint8Array(size * size);
  let components = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const start = idx(size, x, y);
      if (seen[start] || !insideArena(size, x, y, shape)) continue;
      components += 1;
      const queue = [start];
      seen[start] = 1;
      while (queue.length) {
        const cell = queue.pop()!;
        const cx = cell % size;
        const cy = Math.floor(cell / size);
        const neighbors: Array<[number, number]> = [
          [cx + 1, cy],
          [cx - 1, cy],
          [cx, cy + 1],
          [cx, cy - 1],
        ];
        for (const [nx, ny] of neighbors) {
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const ni = idx(size, nx, ny);
          if (seen[ni] || !insideArena(size, nx, ny, shape)) continue;
          seen[ni] = 1;
          queue.push(ni);
        }
      }
    }
  }
  return components;
}

function minBoundaryRadius(shape: ArenaShape): number {
  let min = Infinity;
  const outline = sampleArenaOutline(shape, 180);
  for (const p of outline) {
    min = Math.min(min, Math.hypot(p.x - shape.cx, p.y - shape.cy));
  }
  return min;
}

describe("arena shape generation", () => {
  it("includes every requested kind in the pool", () => {
    expect(ARENA_SHAPE_KINDS).toEqual(
      expect.arrayContaining([
        "circle",
        "blob",
        "roundedSquare",
        "diamond",
        "roundedHex",
        "roundedOct",
        "oval",
        "capsule",
        "clover",
        "star",
        "peanut",
        "kidney",
      ]),
    );
  });

  it("picks a new random shape each round and never repeats the previous fingerprint", () => {
    const rng = mulberry32(42);
    let prev: ArenaShape | null = null;
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const shape = generateArenaShape({
        cx: CX,
        cy: CY,
        radius: RADIUS,
        rng,
        previous: prev,
      });
      const key = shapeFingerprint(shape);
      seen.add(key);
      if (prev) expect(arenaShapesEqual(shape, prev)).toBe(false);
      prev = shape;
    }
    expect(seen.size).toBeGreaterThan(6);
  });

  it("keeps classic circle geometry identical to the old radius test", () => {
    const shape = circleArenaShape(CX, CY, RADIUS);
    expect(isInsideArena(CX, CY, shape)).toBe(true);
    expect(isInsideArena(CX + RADIUS - 0.01, CY, shape)).toBe(true);
    expect(isInsideArena(CX + RADIUS + 0.2, CY, shape)).toBe(false);
    expect(insideArena(SIZE, Math.floor(CX), Math.floor(CY), shape)).toBe(true);
  });

  it("keeps every arena outline strictly inside the grid bounds", () => {
    const grids = [96, 144, 192];
    const seeds = [1, 7, 19, 42, 99, 256, 1024, 9001];
    for (const grid of grids) {
      const cx = grid / 2;
      const cy = grid / 2;
      const radius = grid / 2 - 1.6;
      for (const kind of ARENA_SHAPE_KINDS) {
        for (const seed of seeds) {
          const shape = generateArenaShape({
            cx,
            cy,
            radius,
            rng: mulberry32(seed + kind.length * 31 + grid),
            kind,
            gridSize: grid,
          });
          expect(shape.boundRadius).toBeLessThanOrEqual(grid / 2 - 2 + 1e-6);
          const outline = sampleArenaOutline(shape, 360);
          for (const p of outline) {
            expect(p.x).toBeGreaterThanOrEqual(1);
            expect(p.x).toBeLessThanOrEqual(grid - 2);
            expect(p.y).toBeGreaterThanOrEqual(1);
            expect(p.y).toBeLessThanOrEqual(grid - 2);
          }
        }
      }
    }
  }, 20000);
});

describe("playable masks", () => {
  for (const kind of [
    "circle",
    "blob",
    "roundedSquare",
    "diamond",
    "roundedHex",
    "roundedOct",
    "oval",
    "capsule",
    "clover",
    "star",
    "peanut",
    "kidney",
  ] as ArenaShapeKind[]) {
    it(`builds a single connected smooth mask for ${kind}`, () => {
      const shape = shapeOf(kind, 19);
      const cells = countArenaCells(SIZE, shape);
      const circleCells = countArenaCells(SIZE, circleArenaShape(CX, CY, RADIUS));
      expect(cells).toBeGreaterThan(circleCells * 0.72);
      expect(cells).toBeLessThan(circleCells * 1.18);
      expect(countPlayableComponents(shape, SIZE)).toBe(1);
      expect(isInsideArena(shape.cx, shape.cy, shape)).toBe(true);
      expect(minBoundaryRadius(shape)).toBeGreaterThan(RADIUS * 0.42);
      const outline = sampleArenaOutline(shape, 96);
      expect(outline.length).toBe(96);
      for (let i = 0; i < outline.length; i++) {
        const a = outline[i];
        const b = outline[(i + 1) % outline.length];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(RADIUS * 0.28);
      }
    });
  }
});

describe("spawns and territory percent", () => {
  for (const kind of ["blob", "diamond", "capsule", "peanut", "clover"] as ArenaShapeKind[]) {
    it(`spawns safely inside a ${kind} arena with boundary margin`, () => {
      const game = makeGame(kind);
      expect(game.arenaCells).toBe(countArenaCells(game.size, game.arenaShape));
      for (const p of game.players) {
        expect(isInsidePlayable(p.x, p.y, game.arenaShape)).toBe(true);
        expect(playableBoundaryDistance(p.x, p.y, game.arenaShape)).toBeGreaterThan(game.homeRadius * 0.35);
        expect(insideArena(game.size, Math.floor(p.x), Math.floor(p.y), game.arenaShape)).toBe(true);
      }
      const snap = snapshotGame(game);
      expect(snap.arenaShape.kind).toBe(kind);
      const me = snap.players.find((p) => p.id === 1)!;
      expect(me.pct).toBeCloseTo((me.cells / game.arenaCells) * 100, 5);
    });
  }
});

describe("wall sliding and rim boost", () => {
  for (const kind of ["roundedHex", "oval", "diamond", "peanut"] as ArenaShapeKind[]) {
    it(`slides along a ${kind} wall without dying`, () => {
      const game = makeGame(kind);
      const outline = sampleArenaOutline(game.arenaShape, 64);
      const rim = outline[8];
      const inwardX = game.arenaCx - rim.x;
      const inwardY = game.arenaCy - rim.y;
      const inwardLen = Math.hypot(inwardX, inwardY) || 1;
      const startX = rim.x + (inwardX / inwardLen) * (WALL_MARGIN + 0.2);
      const startY = rim.y + (inwardY / inwardLen) * (WALL_MARGIN + 0.2);
      placeWithHome(game, 1, game.arenaCx - 8, game.arenaCy);
      placeWithHome(game, 2, game.arenaCx + 10, game.arenaCy + 6);
      forcePlayer(game, 1, startX, startY);
      game.players[0].hasInput = true;

      const tangent = Math.atan2(
        outline[9].y - outline[7].y,
        outline[9].x - outline[7].x,
      );
      for (let i = 0; i < 70; i++) {
        setPlayerAngle(game, 1, tangent);
        setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
        tickGame(game);
        const p = game.players[0];
        expect(p.alive).toBe(true);
        expect(isInsidePlayable(p.x, p.y, game.arenaShape)).toBe(true);
      }
      expect(game.players[0].trail.length).toBeGreaterThan(3);
      const trailCells = game.players[0].trail.map(
        (cell) => [cell % game.size, Math.floor(cell / game.size)] as [number, number],
      );
      expect(isFourConnected(trailCells)).toBe(true);
    });

    it(`ramps rim boost while gliding a ${kind} edge`, () => {
      const game = makeGame(kind);
      const outline = sampleArenaOutline(game.arenaShape, 80);
      const rim = outline[12];
      const n = {
        x: rim.x - game.arenaCx,
        y: rim.y - game.arenaCy,
      };
      const nLen = Math.hypot(n.x, n.y) || 1;
      const startX = rim.x - (n.x / nLen) * (WALL_MARGIN + 0.08);
      const startY = rim.y - (n.y / nLen) * (WALL_MARGIN + 0.08);
      placeWithHome(game, 1, game.arenaCx, game.arenaCy);
      placeWithHome(game, 2, game.arenaCx + 12, game.arenaCy);
      forcePlayer(game, 1, startX, startY);
      game.players[0].hasInput = true;
      const tangent = Math.atan2(outline[13].y - outline[11].y, outline[13].x - outline[11].x);
      game.players[0].angle = tangent;
      game.players[0].targetAngle = tangent;

      const early: number[] = [];
      const late: number[] = [];
      for (let i = 0; i < 72; i++) {
        const p = game.players[0];
        const look = sampleArenaOutline(game.arenaShape, 80);
        let best = 0;
        let bestD = Infinity;
        for (let k = 0; k < look.length; k++) {
          const d = Math.hypot(look[k].x - p.x, look[k].y - p.y);
          if (d < bestD) {
            bestD = d;
            best = k;
          }
        }
        const a = look[(best + look.length - 1) % look.length];
        const b = look[(best + 1) % look.length];
        setPlayerAngle(game, 1, Math.atan2(b.y - a.y, b.x - a.x));
        setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
        const x0 = p.x;
        const y0 = p.y;
        tickGame(game);
        const stepped = Math.hypot(p.x - x0, p.y - y0);
        if (i < 8) early.push(stepped);
        if (i >= 60) late.push(stepped);
        expect(p.alive).toBe(true);
      }
      const earlyAvg = early.reduce((a, b) => a + b, 0) / early.length;
      const lateAvg = late.reduce((a, b) => a + b, 0) / late.length;
      expect(lateAvg).toBeGreaterThan(earlyAvg * 1.25);
      expect(snapshotGame(game).players.find((p) => p.id === 1)!.edgeBoost).toBeGreaterThan(0.7);
    });
  }
});

describe("watertight capture on non-circular edges", () => {
  it("captures a loop anchored against a hexagonal wall", () => {
    const game = makeGame("roundedHex", 96, 6);
    const homeX = game.arenaCx;
    const homeY = game.arenaCy;
    placeWithHome(game, 1, homeX, homeY);
    placeWithHome(game, 2, game.arenaCx + 14, game.arenaCy + 10);

    const outline = sampleArenaOutline(game.arenaShape, 72);
    let wall = outline[0];
    for (const p of outline) {
      if (p.x < wall.x) wall = p;
    }
    const wallX = wall.x + WALL_MARGIN + 0.35;
    const ownedBefore = (() => {
      let n = 0;
      for (let i = 0; i < game.territory.length; i++) if (game.territory[i] === 1) n++;
      return n;
    })();

    const path: Array<[number, number]> = [
      [wallX, homeY],
      [wallX, homeY + 12],
      [homeX, homeY + 12],
      [homeX, homeY],
    ];
    for (const [tx, ty] of path) {
      for (let i = 0; i < 900; i++) {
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
    let ownedAfter = 0;
    for (let i = 0; i < game.territory.length; i++) if (game.territory[i] === 1) ownedAfter++;
    expect(ownedAfter).toBeGreaterThan(ownedBefore + 16);
  });

  it("fills enclosed cells when captureLoop treats outside-shape cells as exterior", () => {
    const shape = shapeOf("diamond", 3);
    const size = 64;
    const territory = new Uint8Array(size * size);
    const trailOwner = new Uint8Array(size * size);
    const cx = Math.floor(shape.cx);
    const cy = Math.floor(shape.cy);
    territory[idx(size, cx, cy)] = 1;
    const raw: Array<[number, number]> = [];
    for (let i = 0; i <= 6; i++) raw.push([cx + i, cy - i]);
    for (let i = 1; i <= 6; i++) raw.push([cx + 6 + i, cy - 6 + i]);
    for (let i = 1; i <= 6; i++) raw.push([cx + 12 - i, cy + i]);
    for (let i = 1; i <= 6; i++) raw.push([cx + 6 - i, cy + 6 - i]);
    const connected: Array<[number, number]> = [];
    for (let i = 0; i < raw.length - 1; i++) {
      for (const cell of rasterLine(raw[i][0], raw[i][1], raw[i + 1][0], raw[i + 1][1])) {
        const last = connected[connected.length - 1];
        if (!last || last[0] !== cell[0] || last[1] !== cell[1]) connected.push(cell);
      }
    }
    const trail: number[] = [];
    for (const [x, y] of connected) {
      if (!insideArena(size, x, y, shape)) continue;
      const cell = idx(size, x, y);
      trailOwner[cell] = 1;
      trail.push(cell);
    }
    captureLoop(territory, trailOwner, size, 1, trail, shape);
    expect(territory[idx(size, cx + 6, cy)]).toBe(1);
  });
});

describe("own trail crossing", () => {
  it("does not self-kill when crossing a recent own trail on a blob arena", () => {
    const game = makeGame("blob", 96, 15);
    placeWithHome(game, 1, game.arenaCx, game.arenaCy);
    placeWithHome(game, 2, game.arenaCx, game.arenaCy + 18);
    const p = game.players[0];
    setPlayerAngle(game, 1, 0);
    for (let i = 0; i < 48; i++) {
      setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
      tickGame(game);
    }
    expect(p.alive).toBe(true);
    expect(p.outside).toBe(true);
    expect(p.trail.length).toBeGreaterThan(2);
    setPlayerAngle(game, 1, Math.PI);
    for (let i = 0; i < 10; i++) {
      setPlayerAngle(game, 2, Math.atan2(game.players[1].spawnY - game.players[1].y, game.players[1].spawnX - game.players[1].x));
      tickGame(game);
    }
    expect(game.players[0].alive).toBe(true);
  });
});

describe("shape helpers", () => {
  it("clamps an outside point back onto the playable rim", () => {
    const shape = shapeOf("oval", 8);
    const outside = { x: shape.cx + arenaBoundRadius(shape) + 6, y: shape.cy };
    expect(isInsidePlayable(outside.x, outside.y, shape)).toBe(false);
    const clamped = clampToPlayableShape(outside.x, outside.y, shape);
    expect(isInsidePlayable(clamped.x, clamped.y, shape)).toBe(true);
    expect(playableBoundaryDistance(clamped.x, clamped.y, shape)).toBeLessThan(0.2);
    expect(boundaryDistance(shape.cx, shape.cy, shape)).toBeGreaterThan(RADIUS * 0.4);
  });

  it("keeps playableRadius available for circular arenas", () => {
    expect(playableRadius(RADIUS)).toBeCloseTo(RADIUS - WALL_MARGIN, 5);
  });
});
