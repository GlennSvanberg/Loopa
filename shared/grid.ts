import { circleArenaShape, isInsideArena, type ArenaShape } from "./arena";

export function idx(size: number, x: number, y: number): number {
  return y * size + x;
}

export function inBounds(size: number, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < size && y < size;
}

export function cellCenter(x: number, y: number): { x: number; y: number } {
  return { x: x + 0.5, y: y + 0.5 };
}

function resolveArenaShape(
  shapeOrCx: ArenaShape | number,
  cy?: number,
  radius?: number,
): ArenaShape {
  if (typeof shapeOrCx === "object") return shapeOrCx;
  return circleArenaShape(shapeOrCx, cy ?? 0, radius ?? 0);
}

export function insideArena(
  size: number,
  x: number,
  y: number,
  shapeOrCx: ArenaShape | number,
  cy?: number,
  radius?: number,
): boolean {
  if (!inBounds(size, x, y)) return false;
  const shape = resolveArenaShape(shapeOrCx, cy, radius);
  return isInsideArena(x + 0.5, y + 0.5, shape);
}

export function countOwned(territory: Uint8Array, owner: number): number {
  let n = 0;
  for (let i = 0; i < territory.length; i++) {
    if (territory[i] === owner) n++;
  }
  return n;
}

export interface IslandScratch {
  queue: Int32Array;
  parent: Int32Array;
  componentOf: Int16Array;
  sizes: Int32Array;
  seeds: Int32Array;
  sumX: Float64Array;
  sumY: Float64Array;
}

export function createIslandScratch(cellCount: number): IslandScratch {
  return {
    queue: new Int32Array(cellCount),
    parent: new Int32Array(cellCount),
    componentOf: new Int16Array(cellCount),
    sizes: new Int32Array(cellCount),
    seeds: new Int32Array(cellCount),
    sumX: new Float64Array(cellCount),
    sumY: new Float64Array(cellCount),
  };
}

/** Labels 4-connected components of `owner`. Component ids are 1..count. */
export function labelOwnerComponents(
  territory: Uint8Array,
  size: number,
  owner: number,
  scratch: IslandScratch,
): number {
  const { componentOf, queue, sizes, seeds, sumX, sumY } = scratch;
  componentOf.fill(0);
  let count = 0;
  const total = size * size;
  for (let start = 0; start < total; start++) {
    if (territory[start] !== owner || componentOf[start] !== 0) continue;
    count += 1;
    let qh = 0;
    let qt = 0;
    queue[qt++] = start;
    componentOf[start] = count;
    let n = 0;
    let sx = 0;
    let sy = 0;
    while (qh < qt) {
      const cell = queue[qh++];
      n += 1;
      const x = cell % size;
      const y = (cell / size) | 0;
      sx += x;
      sy += y;
      if (x + 1 < size) {
        const ni = cell + 1;
        if (componentOf[ni] === 0 && territory[ni] === owner) {
          componentOf[ni] = count;
          queue[qt++] = ni;
        }
      }
      if (x > 0) {
        const ni = cell - 1;
        if (componentOf[ni] === 0 && territory[ni] === owner) {
          componentOf[ni] = count;
          queue[qt++] = ni;
        }
      }
      if (y + 1 < size) {
        const ni = cell + size;
        if (componentOf[ni] === 0 && territory[ni] === owner) {
          componentOf[ni] = count;
          queue[qt++] = ni;
        }
      }
      if (y > 0) {
        const ni = cell - size;
        if (componentOf[ni] === 0 && territory[ni] === owner) {
          componentOf[ni] = count;
          queue[qt++] = ni;
        }
      }
    }
    sizes[count] = n;
    seeds[count] = start;
    sumX[count] = sx;
    sumY[count] = sy;
  }
  return count;
}

export function componentTouchesOwner(
  territory: Uint8Array,
  size: number,
  componentOf: Int16Array,
  componentId: number,
  owner: number,
): boolean {
  for (let cell = 0; cell < territory.length; cell++) {
    if (componentOf[cell] !== componentId) continue;
    const x = cell % size;
    const y = (cell / size) | 0;
    if (x + 1 < size && territory[cell + 1] === owner) return true;
    if (x > 0 && territory[cell - 1] === owner) return true;
    if (y + 1 < size && territory[cell + size] === owner) return true;
    if (y > 0 && territory[cell - size] === owner) return true;
  }
  return false;
}

export function recolorComponent(
  territory: Uint8Array,
  componentOf: Int16Array,
  componentId: number,
  nextOwner: number,
): void {
  for (let i = 0; i < territory.length; i++) {
    if (componentOf[i] === componentId) territory[i] = nextOwner;
  }
}

export function cellTouchesComponentOrOwner(
  size: number,
  cell: number,
  componentOf: Int16Array,
  componentId: number,
  territory: Uint8Array,
  owner: number,
): boolean {
  const x = cell % size;
  const y = (cell / size) | 0;
  const hits = (nx: number, ny: number) => {
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) return false;
    const ni = ny * size + nx;
    return componentOf[ni] === componentId || territory[ni] === owner;
  };
  return hits(x, y) || hits(x + 1, y) || hits(x - 1, y) || hits(x, y + 1) || hits(x, y - 1);
}

export function countArenaCells(
  size: number,
  shapeOrCx: ArenaShape | number,
  cy?: number,
  radius?: number,
): number {
  const shape = resolveArenaShape(shapeOrCx, cy, radius);
  let n = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (insideArena(size, x, y, shape)) n++;
    }
  }
  return n;
}

export function paintDisk(
  territory: Uint8Array,
  size: number,
  owner: number,
  cx: number,
  cy: number,
  radius: number,
  arenaCx: number | ArenaShape,
  arenaCy?: number,
  arenaRadius?: number,
): void {
  const shape = resolveArenaShape(arenaCx, arenaCy, arenaRadius);
  const r2 = radius * radius;
  const minX = Math.max(0, Math.floor(cx - radius - 1));
  const maxX = Math.min(size - 1, Math.ceil(cx + radius + 1));
  const minY = Math.max(0, Math.floor(cy - radius - 1));
  const maxY = Math.min(size - 1, Math.ceil(cy + radius + 1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!insideArena(size, x, y, shape)) continue;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) {
        territory[idx(size, x, y)] = owner;
      }
    }
  }
}

export function clearOwner(territory: Uint8Array, owner: number): void {
  for (let i = 0; i < territory.length; i++) {
    if (territory[i] === owner) territory[i] = 0;
  }
}

function pushCell(cells: Array<[number, number]>, x: number, y: number) {
  const last = cells[cells.length - 1];
  if (last && last[0] === x && last[1] === y) return;
  cells.push([x, y]);
}

/** 4-connected supercover cells from (x0,y0) to (x1,y1), inclusive. */
export function rasterLine(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  pushCell(cells, x, y);
  while (x !== x1 || y !== y1) {
    const e2 = 2 * err;
    const stepX = e2 > -dy;
    const stepY = e2 < dx;
    if (stepX && stepY) {
      // Bridge the diagonal so a 4-way flood fill cannot leak through the corner.
      pushCell(cells, x + sx, y);
      x += sx;
      err -= dy;
      y += sy;
      err += dx;
      pushCell(cells, x, y);
    } else if (stepX) {
      err -= dy;
      x += sx;
      pushCell(cells, x, y);
    } else {
      err += dx;
      y += sy;
      pushCell(cells, x, y);
    }
  }
  return cells;
}

export function isFourConnected(cells: Array<[number, number]>): boolean {
  for (let i = 1; i < cells.length; i++) {
    const dx = Math.abs(cells[i][0] - cells[i - 1][0]);
    const dy = Math.abs(cells[i][1] - cells[i - 1][1]);
    if (dx + dy !== 1) return false;
  }
  return true;
}

export function captureLoop(
  territory: Uint8Array,
  trailOwner: Uint8Array,
  size: number,
  playerId: number,
  trail: number[],
  arenaCx: number | ArenaShape,
  arenaCy?: number,
  arenaRadius?: number,
): number {
  const shape = resolveArenaShape(arenaCx, arenaCy, arenaRadius);
  for (const cell of trail) {
    territory[cell] = playerId;
    if (trailOwner[cell] === playerId) trailOwner[cell] = 0;
  }

  const total = size * size;
  const outside = new Uint8Array(total);
  const qx = new Int16Array(total);
  const qy = new Int16Array(total);
  let qh = 0;
  let qt = 0;

  const tryEnqueue = (x: number, y: number) => {
    if (!inBounds(size, x, y)) return;
    const i = idx(size, x, y);
    if (outside[i]) return;
    if (territory[i] === playerId) return;
    outside[i] = 1;
    qx[qt] = x;
    qy[qt] = y;
    qt++;
  };

  // Virtual 1-cell outside border: every square-edge cell and every cell
  // outside the circular arena that this player does not own.
  for (let i = 0; i < size; i++) {
    tryEnqueue(i, 0);
    tryEnqueue(i, size - 1);
    tryEnqueue(0, i);
    tryEnqueue(size - 1, i);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!insideArena(size, x, y, shape)) {
        tryEnqueue(x, y);
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!insideArena(size, x, y, shape)) continue;
      if (territory[idx(size, x, y)] === playerId) continue;
      const touchesOutside =
        !insideArena(size, x + 1, y, shape) ||
        !insideArena(size, x - 1, y, shape) ||
        !insideArena(size, x, y + 1, shape) ||
        !insideArena(size, x, y - 1, shape);
      if (touchesOutside) tryEnqueue(x, y);
    }
  }

  while (qh < qt) {
    const x = qx[qh];
    const y = qy[qh];
    qh++;
    tryEnqueue(x + 1, y);
    tryEnqueue(x - 1, y);
    tryEnqueue(x, y + 1);
    tryEnqueue(x, y - 1);
  }

  let gained = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = idx(size, x, y);
      if (!insideArena(size, x, y, shape)) continue;
      if (outside[i]) continue;
      if (territory[i] !== playerId) {
        territory[i] = playerId;
        gained++;
      }
    }
  }
  return gained;
}

export function encodeRle(data: Uint8Array): number[] {
  const out: number[] = [];
  if (data.length === 0) return out;
  let current = data[0];
  let count = 1;
  for (let i = 1; i < data.length; i++) {
    if (data[i] === current && count < 65535) {
      count++;
    } else {
      out.push(current, count);
      current = data[i];
      count = 1;
    }
  }
  out.push(current, count);
  return out;
}

export function decodeRle(rle: number[], length: number): Uint8Array {
  const out = new Uint8Array(new ArrayBuffer(length));
  let o = 0;
  for (let i = 0; i < rle.length; i += 2) {
    const value = rle[i];
    const count = rle[i + 1];
    out.fill(value, o, o + count);
    o += count;
  }
  return out;
}
