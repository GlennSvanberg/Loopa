export function idx(size: number, x: number, y: number): number {
  return y * size + x;
}

export function inBounds(size: number, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < size && y < size;
}

export function cellCenter(x: number, y: number): { x: number; y: number } {
  return { x: x + 0.5, y: y + 0.5 };
}

export function insideArena(
  size: number,
  x: number,
  y: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  if (!inBounds(size, x, y)) return false;
  const dx = x + 0.5 - cx;
  const dy = y + 0.5 - cy;
  return dx * dx + dy * dy <= radius * radius;
}

export function countOwned(territory: Uint8Array, owner: number): number {
  let n = 0;
  for (let i = 0; i < territory.length; i++) {
    if (territory[i] === owner) n++;
  }
  return n;
}

export function countArenaCells(
  size: number,
  cx: number,
  cy: number,
  radius: number,
): number {
  let n = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (insideArena(size, x, y, cx, cy, radius)) n++;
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
  arenaCx: number,
  arenaCy: number,
  arenaRadius: number,
): void {
  const r2 = radius * radius;
  const minX = Math.max(0, Math.floor(cx - radius - 1));
  const maxX = Math.min(size - 1, Math.ceil(cx + radius + 1));
  const minY = Math.max(0, Math.floor(cy - radius - 1));
  const maxY = Math.min(size - 1, Math.ceil(cy + radius + 1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!insideArena(size, x, y, arenaCx, arenaCy, arenaRadius)) continue;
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
  arenaCx: number,
  arenaCy: number,
  arenaRadius: number,
): number {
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
      if (!insideArena(size, x, y, arenaCx, arenaCy, arenaRadius)) {
        tryEnqueue(x, y);
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!insideArena(size, x, y, arenaCx, arenaCy, arenaRadius)) continue;
      if (territory[idx(size, x, y)] === playerId) continue;
      const touchesOutside =
        !insideArena(size, x + 1, y, arenaCx, arenaCy, arenaRadius) ||
        !insideArena(size, x - 1, y, arenaCx, arenaCy, arenaRadius) ||
        !insideArena(size, x, y + 1, arenaCx, arenaCy, arenaRadius) ||
        !insideArena(size, x, y - 1, arenaCx, arenaCy, arenaRadius);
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
      if (!insideArena(size, x, y, arenaCx, arenaCy, arenaRadius)) continue;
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
