import { describe, expect, it } from "vitest";
import { chaikinSmooth, extractOwnerContours, type Point } from "../shared/contours";
import { idx } from "../shared/grid";

function paintRect(
  territory: Uint8Array,
  size: number,
  owner: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      territory[idx(size, x, y)] = owner;
    }
  }
}

function paintDiskMask(
  territory: Uint8Array,
  size: number,
  owner: number,
  cx: number,
  cy: number,
  radius: number,
) {
  const r2 = radius * radius;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) territory[idx(size, x, y)] = owner;
    }
  }
}

function loopLength(loop: Point[]): number {
  let len = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    len += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return len;
}

function maxTurn(loop: Point[]): number {
  let worst = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[(i + loop.length - 1) % loop.length];
    const b = loop[i];
    const c = loop[(i + 1) % loop.length];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const bcx = c.x - b.x;
    const bcy = c.y - b.y;
    const cross = abx * bcy - aby * bcx;
    const dot = abx * bcx + aby * bcy;
    worst = Math.max(worst, Math.abs(Math.atan2(cross, dot)));
  }
  return worst;
}

describe("territory contours", () => {
  it("extracts a closed loop around a rectangular claim", () => {
    const size = 16;
    const territory = new Uint8Array(size * size);
    paintRect(territory, size, 1, 4, 4, 10, 9);
    const loops = extractOwnerContours(territory, size, 1);
    expect(loops.length).toBe(1);
    expect(loops[0].length).toBeGreaterThanOrEqual(4);
    const first = loops[0][0];
    const last = loops[0][loops[0].length - 1];
    expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeLessThan(0.05);
  });

  it("smooths a circular home so the boundary is not stair-stepped", () => {
    const size = 32;
    const territory = new Uint8Array(size * size);
    paintDiskMask(territory, size, 1, 16, 16, 6.2);
    const raw = extractOwnerContours(territory, size, 1, { smoothIterations: 0 });
    const smooth = extractOwnerContours(territory, size, 1, { smoothIterations: 3 });
    expect(raw.length).toBe(1);
    expect(smooth.length).toBe(1);
    expect(smooth[0].length).toBeGreaterThan(raw[0].length);
    expect(maxTurn(smooth[0])).toBeLessThan(maxTurn(raw[0]) * 0.72);
    expect(loopLength(smooth[0])).toBeGreaterThan(30);
  });

  it("keeps a hole as a second closed contour", () => {
    const size = 20;
    const territory = new Uint8Array(size * size);
    paintRect(territory, size, 1, 3, 3, 17, 17);
    paintRect(territory, size, 0, 8, 8, 12, 12);
    const loops = extractOwnerContours(territory, size, 1, { smoothIterations: 1 });
    expect(loops.length).toBe(2);
  });

  it("keeps a production-size circular home close to a true circle", () => {
    const size = 192;
    const territory = new Uint8Array(size * size);
    const radius = Math.max(8, size * 0.055);
    paintDiskMask(territory, size, 1, 96, 96, radius);
    const loops = extractOwnerContours(territory, size, 1, { smoothIterations: 3 });
    expect(loops.length).toBe(1);
    const radii = loops[0].map((p) => Math.hypot(p.x - 96, p.y - 96));
    const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
    const variance = radii.reduce((a, r) => a + (r - mean) ** 2, 0) / radii.length;
    expect(Math.sqrt(variance)).toBeLessThan(0.22);
    expect(mean).toBeGreaterThan(radius - 1.2);
    expect(maxTurn(loops[0])).toBeLessThan(0.12);
  });

  it("returns no loops for an empty owner", () => {
    const size = 8;
    const territory = new Uint8Array(size * size);
    expect(extractOwnerContours(territory, size, 3)).toEqual([]);
  });

  it("keeps a 1-cell bridge visible as one connected contour", () => {
    const size = 32;
    const territory = new Uint8Array(size * size);
    paintRect(territory, size, 1, 4, 12, 12, 20);
    paintRect(territory, size, 1, 20, 12, 28, 20);
    for (let x = 12; x < 20; x++) territory[idx(size, x, 16)] = 1;
    const loops = extractOwnerContours(territory, size, 1, { smoothIterations: 3 });
    expect(loops.length).toBe(1);
    expect(loopLength(loops[0])).toBeGreaterThan(40);
  });
});

describe("chaikin smoothing", () => {
  it("cuts sharp corners while keeping a closed ring", () => {
    const square: Point[] = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
      { x: 0, y: 4 },
    ];
    const smoothed = chaikinSmooth(square, 2);
    expect(smoothed.length).toBeGreaterThan(square.length);
    expect(maxTurn(smoothed)).toBeLessThan(Math.PI / 2 - 0.2);
  });
});
