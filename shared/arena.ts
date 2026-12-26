export const WALL_MARGIN = 1.15;
/** Keep the outline at least this far inside the square grid so tips are never clipped. */
export const ARENA_GRID_INSET = 2;

export const ARENA_SHAPE_KINDS = [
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
] as const;

export type ArenaShapeKind = (typeof ARENA_SHAPE_KINDS)[number];

export interface ArenaShape {
  kind: ArenaShapeKind;
  cx: number;
  cy: number;
  radius: number;
  boundRadius: number;
  rotation: number;
  aspect: number;
  pinch: number;
  lobes: number;
  roundness: number;
  harmonics: number[];
  seed: number;
}

export interface GenerateArenaShapeOptions {
  cx: number;
  cy: number;
  radius: number;
  rng: () => number;
  kind?: ArenaShapeKind;
  previous?: ArenaShape | null;
  gridSize?: number;
}

const TWO_PI = Math.PI * 2;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrapAngle(theta: number): number {
  let t = theta % TWO_PI;
  if (t < 0) t += TWO_PI;
  return t;
}

export function circleArenaShape(cx: number, cy: number, radius: number): ArenaShape {
  return {
    kind: "circle",
    cx,
    cy,
    radius,
    boundRadius: radius,
    rotation: 0,
    aspect: 1,
    pinch: 0,
    lobes: 0,
    roundness: 1,
    harmonics: [],
    seed: 0,
  };
}

export function shapeFingerprint(shape: ArenaShape): string {
  return [
    shape.kind,
    shape.rotation.toFixed(3),
    shape.aspect.toFixed(3),
    shape.pinch.toFixed(3),
    shape.lobes,
    shape.roundness.toFixed(3),
    shape.seed,
    shape.harmonics.map((n) => n.toFixed(3)).join(","),
  ].join("|");
}

export function arenaShapesEqual(a: ArenaShape, b: ArenaShape): boolean {
  return shapeFingerprint(a) === shapeFingerprint(b);
}

function roundedPolygonUnit(sides: number, theta: number, roundness: number): number {
  const sector = TWO_PI / sides;
  let a = wrapAngle(theta) % sector;
  a -= sector / 2;
  const poly = Math.cos(Math.PI / sides) / Math.max(0.18, Math.cos(a));
  return poly * (1 - roundness) + 1 * roundness;
}

function superellipseUnit(theta: number, n: number): number {
  const c = Math.abs(Math.cos(theta));
  const s = Math.abs(Math.sin(theta));
  return 1 / Math.pow(Math.pow(c, n) + Math.pow(s, n), 1 / n);
}

function ellipseUnit(theta: number, aspect: number): number {
  const a = 1;
  const b = aspect;
  return (a * b) / Math.hypot(b * Math.cos(theta), a * Math.sin(theta));
}

function capsuleUnit(theta: number, aspect: number): number {
  const rad = 0.66 + (1 - aspect) * 0.05;
  const half = Math.max(0.28, 0.9 - rad);
  const dx = Math.cos(theta);
  const dy = Math.sin(theta);
  let lo = 0;
  let hi = half + rad + 0.4;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    const px = dx * mid;
    const py = dy * mid;
    const cx = clamp(px, -half, half);
    const inside = Math.hypot(px - cx, py) <= rad;
    if (inside) lo = mid;
    else hi = mid;
  }
  return lo;
}

function blobUnit(theta: number, harmonics: number[]): number {
  let r = 1;
  for (let i = 0; i + 1 < harmonics.length; i += 2) {
    const harmonic = 2 + i / 2;
    r += harmonics[i] * Math.cos(harmonic * theta + harmonics[i + 1]);
  }
  return Math.max(0.55, r);
}

function unitRadius(shape: ArenaShape, theta: number): number {
  switch (shape.kind) {
    case "circle":
      return 1;
    case "blob":
      return blobUnit(theta, shape.harmonics);
    case "roundedSquare":
      return superellipseUnit(theta, 4.15);
    case "diamond":
      return superellipseUnit(theta, 2.45);
    case "roundedHex":
      return roundedPolygonUnit(6, theta, shape.roundness);
    case "roundedOct":
      return roundedPolygonUnit(8, theta, shape.roundness);
    case "oval":
      return ellipseUnit(theta, shape.aspect);
    case "capsule":
      return capsuleUnit(theta, shape.aspect);
    case "clover":
    case "star":
      return Math.max(0.58, 1 + shape.pinch * Math.cos(shape.lobes * theta));
    case "peanut":
      return Math.max(0.58, 1 - shape.pinch * Math.cos(2 * theta));
    case "kidney":
      return Math.max(
        0.56,
        1 - shape.pinch * Math.cos(2 * theta) + 0.045 * Math.cos(theta) - 0.03 * Math.cos(3 * theta),
      );
    default:
      return 1;
  }
}

export function radiusAtAngle(shape: ArenaShape, worldTheta: number): number {
  return shape.radius * unitRadius(shape, worldTheta - shape.rotation);
}

export function arenaBoundRadius(shape: ArenaShape): number {
  return shape.boundRadius;
}

function measureBoundRadius(shape: ArenaShape, samples = 720): number {
  let max = 0;
  for (let i = 0; i < samples; i++) {
    max = Math.max(max, radiusAtAngle(shape, (i / samples) * TWO_PI));
  }
  return max;
}

export function maxArenaRadiusForGrid(cx: number, cy: number, gridSize: number): number {
  return Math.min(cx, cy, gridSize - cx, gridSize - cy) - ARENA_GRID_INSET;
}

function inferGridSize(cx: number, cy: number, gridSize?: number): number {
  if (gridSize && gridSize > 0) return gridSize;
  return Math.max(cx, cy) * 2;
}

function measureArea(shape: ArenaShape): number {
  let sum = 0;
  const samples = 180;
  for (let i = 0; i < samples; i++) {
    const r = radiusAtAngle(shape, (i / samples) * TWO_PI);
    sum += r * r;
  }
  return (sum / samples) * Math.PI;
}

function normalizeArea(shape: ArenaShape, targetRadius: number, gridSize: number): ArenaShape {
  const targetArea = Math.PI * targetRadius * targetRadius * 0.97;
  const area = Math.max(1e-6, measureArea(shape));
  const scale = Math.sqrt(targetArea / area);
  const next = { ...shape, radius: shape.radius * scale, harmonics: [...shape.harmonics] };
  next.boundRadius = measureBoundRadius(next);
  const fitLimit = maxArenaRadiusForGrid(next.cx, next.cy, gridSize);
  const maxBound = Math.min(targetRadius * 1.12, fitLimit);
  if (next.boundRadius > maxBound) {
    const shrink = maxBound / next.boundRadius;
    next.radius *= shrink;
    next.boundRadius = measureBoundRadius(next);
  }
  if (next.boundRadius > maxBound) {
    next.radius *= maxBound / next.boundRadius;
    next.boundRadius = measureBoundRadius(next);
  }
  return next;
}

function pickKind(rng: () => number, previous?: ArenaShape | null, forced?: ArenaShapeKind): ArenaShapeKind {
  if (forced) return forced;
  for (let i = 0; i < 12; i++) {
    const kind = ARENA_SHAPE_KINDS[Math.floor(rng() * ARENA_SHAPE_KINDS.length)];
    if (!previous || kind !== previous.kind) return kind;
  }
  return ARENA_SHAPE_KINDS.find((kind) => kind !== previous?.kind) ?? "blob";
}

export function generateArenaShape(options: GenerateArenaShapeOptions): ArenaShape {
  const { cx, cy, radius, rng, previous } = options;
  const gridSize = inferGridSize(cx, cy, options.gridSize);
  for (let attempt = 0; attempt < 16; attempt++) {
    const kind = pickKind(rng, previous, options.kind);
    const seed = Math.floor(rng() * 1_000_000_000);
    const rotation = kind === "circle" ? 0 : rng() * TWO_PI;
    const harmonics: number[] = [];
    if (kind === "blob") {
      const amps = [0.045, 0.034, 0.024, 0.016];
      for (let i = 0; i < amps.length; i++) {
        harmonics.push(amps[i] * (0.65 + rng() * 0.7), rng() * TWO_PI);
      }
    }
    const raw: ArenaShape = {
      kind,
      cx,
      cy,
      radius,
      boundRadius: radius,
      rotation,
      aspect:
        kind === "oval" ? 0.78 + rng() * 0.08 : kind === "capsule" ? 0.74 + rng() * 0.08 : 1,
      pinch:
        kind === "clover"
          ? 0.11 + rng() * 0.03
          : kind === "star"
            ? 0.12 + rng() * 0.03
            : kind === "peanut" || kind === "kidney"
              ? 0.13 + rng() * 0.03
              : 0,
      lobes: kind === "clover" ? (rng() < 0.5 ? 4 : 5) : kind === "star" ? 5 : 0,
      roundness: kind === "roundedHex" || kind === "roundedOct" ? 0.22 + rng() * 0.1 : 0.18,
      harmonics,
      seed,
    };
    const shaped = normalizeArea(raw, radius, gridSize);
    if (!previous || !arenaShapesEqual(shaped, previous)) return shaped;
  }
  return normalizeArea(
    {
      ...circleArenaShape(cx, cy, radius),
      kind: "blob",
      rotation: rng() * TWO_PI,
      harmonics: [0.08, rng() * TWO_PI, 0.05, rng() * TWO_PI, 0.03, rng() * TWO_PI],
      seed: Math.floor(rng() * 1_000_000_000),
    },
    radius,
    gridSize,
  );
}

export function isInsideArena(x: number, y: number, shape: ArenaShape): boolean {
  const dx = x - shape.cx;
  const dy = y - shape.cy;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-9) return true;
  return dist <= radiusAtAngle(shape, Math.atan2(dy, dx)) + 1e-6;
}

export function isInsidePlayable(
  x: number,
  y: number,
  shape: ArenaShape,
  inset = WALL_MARGIN,
): boolean {
  const dx = x - shape.cx;
  const dy = y - shape.cy;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-9) return true;
  return dist <= Math.max(0.8, radiusAtAngle(shape, Math.atan2(dy, dx)) - inset) + 1e-6;
}

export function boundaryDistance(x: number, y: number, shape: ArenaShape): number {
  const dx = x - shape.cx;
  const dy = y - shape.cy;
  const dist = Math.hypot(dx, dy);
  const theta = dist <= 1e-9 ? 0 : Math.atan2(dy, dx);
  return radiusAtAngle(shape, theta) - dist;
}

export function playableBoundaryDistance(
  x: number,
  y: number,
  shape: ArenaShape,
  inset = WALL_MARGIN,
): number {
  return boundaryDistance(x, y, shape) - inset;
}

export function outwardNormal(x: number, y: number, shape: ArenaShape): { x: number; y: number } {
  const eps = 0.08;
  const dx = boundaryDistance(x + eps, y, shape) - boundaryDistance(x - eps, y, shape);
  const dy = boundaryDistance(x, y + eps, shape) - boundaryDistance(x, y - eps, shape);
  // Distance decreases outward, so the outward normal is the negative gradient.
  const nx = -dx;
  const ny = -dy;
  const len = Math.hypot(nx, ny);
  if (len < 1e-8) {
    const dist = Math.hypot(x - shape.cx, y - shape.cy) || 1;
    return { x: (x - shape.cx) / dist, y: (y - shape.cy) / dist };
  }
  return { x: nx / len, y: ny / len };
}

export function clampToPlayableShape(
  x: number,
  y: number,
  shape: ArenaShape,
  inset = WALL_MARGIN,
): { x: number; y: number } {
  if (isInsidePlayable(x, y, shape, inset)) return { x, y };
  const dx = x - shape.cx;
  const dy = y - shape.cy;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-9) return { x: shape.cx, y: shape.cy };
  const theta = Math.atan2(dy, dx);
  const maxR = Math.max(0.8, radiusAtAngle(shape, theta) - inset);
  return {
    x: shape.cx + Math.cos(theta) * maxR,
    y: shape.cy + Math.sin(theta) * maxR,
  };
}

export function sampleArenaOutline(
  shape: ArenaShape,
  samples = 128,
  radiusOffset = 0,
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * TWO_PI;
    const r = Math.max(0.4, radiusAtAngle(shape, theta) + radiusOffset);
    pts.push({
      x: shape.cx + Math.cos(theta) * r,
      y: shape.cy + Math.sin(theta) * r,
    });
  }
  return pts;
}

export function randomPointInside(
  shape: ArenaShape,
  rng: () => number,
  margin: number,
): { x: number; y: number } {
  const bound = shape.boundRadius;
  for (let i = 0; i < 80; i++) {
    const x = shape.cx + (rng() * 2 - 1) * bound;
    const y = shape.cy + (rng() * 2 - 1) * bound;
    if (playableBoundaryDistance(x, y, shape) >= margin) return { x, y };
  }
  return { x: shape.cx, y: shape.cy };
}
