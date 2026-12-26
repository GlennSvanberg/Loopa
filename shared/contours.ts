export interface Point {
  x: number;
  y: number;
}

export interface ContourOptions {
  smoothIterations?: number;
}

const DEFAULT_SMOOTH = 4;

function keyOf(p: Point): string {
  return `${Math.round(p.x * 2000)}:${Math.round(p.y * 2000)}`;
}

function occupied(territory: Uint8Array, size: number, owner: number, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= size || y >= size) return false;
  return territory[y * size + x] === owner;
}

function midpoint(ax: number, ay: number, bx: number, by: number): Point {
  return { x: (ax + bx) / 2, y: (ay + by) / 2 };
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

export function extractOwnerContours(
  territory: Uint8Array,
  size: number,
  owner: number,
  options: ContourOptions = {},
): Point[][] {
  const segments: Array<[Point, Point]> = [];

  for (let y = -1; y < size; y++) {
    for (let x = -1; x < size; x++) {
      const tl = occupied(territory, size, owner, x, y);
      const tr = occupied(territory, size, owner, x + 1, y);
      const br = occupied(territory, size, owner, x + 1, y + 1);
      const bl = occupied(territory, size, owner, x, y + 1);
      const c = (tl ? 1 : 0) | (tr ? 2 : 0) | (br ? 4 : 0) | (bl ? 8 : 0);
      if (c === 0 || c === 15) continue;

      const top = midpoint(x + 0.5, y + 0.5, x + 1.5, y + 0.5);
      const right = midpoint(x + 1.5, y + 0.5, x + 1.5, y + 1.5);
      const bottom = midpoint(x + 0.5, y + 1.5, x + 1.5, y + 1.5);
      const left = midpoint(x + 0.5, y + 0.5, x + 0.5, y + 1.5);
      const centerInside = Number(tl) + Number(tr) + Number(br) + Number(bl) >= 2;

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
