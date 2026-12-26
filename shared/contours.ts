export interface Point {
  x: number;
  y: number;
}

export interface ContourOptions {
  smoothIterations?: number;
}

const DEFAULT_SMOOTH = 3;
const ISO = 0.5;

function keyOf(p: Point): string {
  return `${Math.round(p.x * 2000)}:${Math.round(p.y * 2000)}`;
}

export function chaikinSmooth(loop: Point[], iterations: number): Point[] {
  if (loop.length < 3 || iterations <= 0) return loop.map((p) => ({ ...p }));
  let pts = loop;
  if (pts.length > 1) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) pts = pts.slice(0, -1);
  }
  for (let n = 0; n < iterations; n++) {
    const next: Point[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    pts = next;
  }
  return pts;
}

function stitchLoops(segments: Array<[Point, Point]>): Point[][] {
  const nodes = new Map<string, { p: Point; edges: Array<{ to: string; id: number }> }>();
  const edges: Array<{ a: string; b: string; used: boolean }> = [];

  for (const [pa, pb] of segments) {
    const a = keyOf(pa);
    const b = keyOf(pb);
    if (a === b) continue;
    if (!nodes.has(a)) nodes.set(a, { p: { ...pa }, edges: [] });
    if (!nodes.has(b)) nodes.set(b, { p: { ...pb }, edges: [] });
    const id = edges.length;
    edges.push({ a, b, used: false });
    nodes.get(a)!.edges.push({ to: b, id });
    nodes.get(b)!.edges.push({ to: a, id });
  }

  const loops: Point[][] = [];
  for (let i = 0; i < edges.length; i++) {
    if (edges[i].used) continue;
    const start = edges[i].a;
    let prev = start;
    let current = edges[i].b;
    edges[i].used = true;
    const loop: Point[] = [{ ...nodes.get(start)!.p }, { ...nodes.get(current)!.p }];
    let guard = 0;
    while (current !== start && guard++ <= edges.length) {
      const node = nodes.get(current);
      if (!node) break;
      const open = node.edges.filter((e) => !edges[e.id].used);
      const chosen = open.find((e) => e.to !== prev) ?? open[0];
      if (!chosen) break;
      edges[chosen.id].used = true;
      prev = current;
      current = chosen.to;
      loop.push({ ...nodes.get(current)!.p });
    }
    if (loop.length >= 4 && current === start) loops.push(loop);
  }
  return loops;
}

function buildField(territory: Uint8Array, size: number, owner: number): Float32Array {
  const field = new Float32Array(size * size);
  for (let i = 0; i < territory.length; i++) {
    field[i] = territory[i] === owner ? 1 : 0;
  }
  return field;
}

function blurField(field: Float32Array, size: number): Float32Array {
  const tmp = new Float32Array(field.length);
  const out = new Float32Array(field.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      let n = 0;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= size) continue;
        sum += field[y * size + xx];
        n++;
      }
      tmp[y * size + x] = sum / n;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= size) continue;
        sum += tmp[yy * size + x];
        n++;
      }
      out[y * size + x] = sum / n;
    }
  }
  return out;
}

function sample(field: Float32Array, size: number, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= size || y >= size) return 0;
  return field[y * size + x];
}

function interp(ax: number, ay: number, av: number, bx: number, by: number, bv: number): Point {
  const d = bv - av;
  const t = Math.abs(d) < 1e-6 ? 0.5 : (ISO - av) / d;
  const u = Math.max(0, Math.min(1, t));
  return { x: ax + (bx - ax) * u, y: ay + (by - ay) * u };
}

export function extractOwnerContours(
  territory: Uint8Array,
  size: number,
  owner: number,
  options: ContourOptions = {},
): Point[][] {
  let field = buildField(territory, size, owner);
  field = blurField(field, size);
  field = blurField(field, size);
  // Keep owned cells above the iso so 1-cell bridges stay visible after blur.
  for (let i = 0; i < territory.length; i++) {
    if (territory[i] === owner) field[i] = Math.max(field[i], ISO);
  }

  const segments: Array<[Point, Point]> = [];

  for (let y = -1; y < size; y++) {
    for (let x = -1; x < size; x++) {
      const tl = sample(field, size, x, y);
      const tr = sample(field, size, x + 1, y);
      const br = sample(field, size, x + 1, y + 1);
      const bl = sample(field, size, x, y + 1);
      const c =
        (tl >= ISO ? 1 : 0) | (tr >= ISO ? 2 : 0) | (br >= ISO ? 4 : 0) | (bl >= ISO ? 8 : 0);
      if (c === 0 || c === 15) continue;

      const top = interp(x + 0.5, y + 0.5, tl, x + 1.5, y + 0.5, tr);
      const right = interp(x + 1.5, y + 0.5, tr, x + 1.5, y + 1.5, br);
      const bottom = interp(x + 0.5, y + 1.5, bl, x + 1.5, y + 1.5, br);
      const left = interp(x + 0.5, y + 0.5, tl, x + 0.5, y + 1.5, bl);
      const centerInside = tl + tr + br + bl >= 2;

      switch (c) {
        case 1:
        case 14:
          segments.push([left, top]);
          break;
        case 2:
        case 13:
          segments.push([top, right]);
          break;
        case 3:
        case 12:
          segments.push([left, right]);
          break;
        case 4:
        case 11:
          segments.push([right, bottom]);
          break;
        case 5:
          if (centerInside) segments.push([top, right], [left, bottom]);
          else segments.push([left, top], [right, bottom]);
          break;
        case 6:
        case 9:
          segments.push([top, bottom]);
          break;
        case 7:
        case 8:
          segments.push([left, bottom]);
          break;
        case 10:
          if (centerInside) segments.push([left, top], [right, bottom]);
          else segments.push([top, right], [left, bottom]);
          break;
        default:
          break;
      }
    }
  }

  const raw = stitchLoops(segments);
  const iterations = options.smoothIterations ?? DEFAULT_SMOOTH;
  return raw.map((loop) => {
    const smoothed = chaikinSmooth(loop, iterations);
    if (smoothed.length === 0) return smoothed;
    const first = smoothed[0];
    const last = smoothed[smoothed.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) > 1e-6) {
      smoothed.push({ x: first.x, y: first.y });
    }
    return smoothed;
  });
}
