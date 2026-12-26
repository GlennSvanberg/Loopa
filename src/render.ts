import { circleArenaShape, sampleArenaOutline, type ArenaShape } from "../shared/arena";
import { extractOwnerContours, type Point } from "../shared/contours";
import type { GameSnapshot, PublicPlayer } from "../shared/types";

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  spin: number;
  rot: number;
  w: number;
  h: number;
  spark?: boolean;
}

interface FloatLabel {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

interface PulseRing {
  x: number;
  y: number;
  life: number;
  color: string;
  big: boolean;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

interface VisualPlayer {
  angle: number;
  squash: number;
}

const COLOR_CACHE = new Map<number, string>();
const visualPlayers = new Map<number, VisualPlayer>();
const contourCache = new Map<string, Point[][]>();
const pathCache = new Map<string, Path2D>();
let cachedTerritoryVersion = -1;
let cachedGridPath: Path2D | null = null;
let cachedGridSize = -1;
let pulse = 0;
let lastPulseVersion = -1;
const lastPct = new Map<number, number>();
const floatLabels: FloatLabel[] = [];
const pulseRings: PulseRing[] = [];
const shimmerLife = new Map<number, number>();
let shakeLife = 0;
const SHAKE_MS = 0.15;

export function colorForOwner(players: PublicPlayer[], owner: number): string {
  if (owner === 0) return "#f6f0e4";
  const cached = COLOR_CACHE.get(owner);
  const found = players.find((p) => p.id === owner)?.color;
  if (found) {
    COLOR_CACHE.set(owner, found);
    return found;
  }
  return cached ?? "#999";
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const mix = (c: number) => Math.max(0, Math.min(255, Math.round(c + amount)));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

function tintTowardWhite(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function lerpAngle(from: number, to: number, t: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * t;
}

function contoursFor(snap: GameSnapshot, owner: number): Point[][] {
  if (cachedTerritoryVersion !== snap.territoryVersion) {
    contourCache.clear();
    pathCache.clear();
    cachedTerritoryVersion = snap.territoryVersion;
  }
  const key = `${snap.territoryVersion}:${owner}:${snap.gridSize}`;
  const hit = contourCache.get(key);
  if (hit) return hit;
  const loops = extractOwnerContours(snap.territory, snap.gridSize, owner, { smoothIterations: 3 });
  contourCache.set(key, loops);
  return loops;
}

function pathFor(snap: GameSnapshot, owner: number): Path2D {
  if (cachedTerritoryVersion !== snap.territoryVersion) {
    contourCache.clear();
    pathCache.clear();
    cachedTerritoryVersion = snap.territoryVersion;
  }
  const key = `${snap.territoryVersion}:${owner}:${snap.gridSize}`;
  const hit = pathCache.get(key);
  if (hit) return hit;
  const loops = contoursFor(snap, owner);
  const path = new Path2D();
  if (loops.length > 0) addLoops(path, loops);
  pathCache.set(key, path);
  return path;
}

function gridPath(
  size: number,
  minX = 0,
  minY = 0,
  maxX = size,
  maxY = size,
): Path2D {
  if (
    cachedGridPath &&
    cachedGridSize === size &&
    minX === 0 &&
    minY === 0 &&
    maxX === size &&
    maxY === size
  ) {
    return cachedGridPath;
  }
  const path = new Path2D();
  const startX = Math.floor(minX / 2) * 2;
  const startY = Math.floor(minY / 2) * 2;
  for (let x = startX; x <= maxX; x += 2) {
    path.moveTo(x, minY);
    path.lineTo(x, maxY);
  }
  for (let y = startY; y <= maxY; y += 2) {
    path.moveTo(minX, y);
    path.lineTo(maxX, y);
  }
  if (minX === 0 && minY === 0 && maxX === size && maxY === size) {
    cachedGridPath = path;
    cachedGridSize = size;
  }
  return path;
}

function drawSmoothTrail(
  ctx: CanvasRenderingContext2D,
  path: Array<{ x: number; y: number }>,
  x: number,
  y: number,
) {
  const pts = path.length > 0 ? [...path, { x, y }] : [{ x, y }];
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
  } else {
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
    }
  }
}

function arenaShapeOf(snap: GameSnapshot): ArenaShape {
  return snap.arenaShape ?? circleArenaShape(snap.arenaCx, snap.arenaCy, snap.arenaRadius);
}

function outlinePath(shape: ArenaShape, radiusOffset = 0, samples = 160): Path2D {
  const path = new Path2D();
  const pts = sampleArenaOutline(shape, samples, radiusOffset);
  if (pts.length === 0) return path;
  path.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) path.lineTo(pts[i].x, pts[i].y);
  path.closePath();
  return path;
}

function addLoops(ctx: CanvasRenderingContext2D | Path2D, loops: Point[][]) {
  if ("beginPath" in ctx) ctx.beginPath();
  for (const loop of loops) {
    const pts = loop.length > 1 && Math.hypot(loop[0].x - loop[loop.length - 1].x, loop[0].y - loop[loop.length - 1].y) < 1e-6
      ? loop.slice(0, -1)
      : loop;
    if (pts.length < 3) continue;
    const last = pts[pts.length - 1];
    ctx.moveTo((last.x + pts[0].x) / 2, (last.y + pts[0].y) / 2);
    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const next = pts[(i + 1) % pts.length];
      ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) / 2, (curr.y + next.y) / 2);
    }
    ctx.closePath();
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function drawGame(
  ctx: CanvasRenderingContext2D,
  snap: GameSnapshot,
  camera: Camera,
  particles: Particle[],
  youId: number | null,
  overview: boolean,
) {
  const dpr = ctx.getTransform().a || 1;
  const width = ctx.canvas.clientWidth || ctx.canvas.width;
  const height = ctx.canvas.clientHeight || ctx.canvas.height;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#d9e4f4");
  sky.addColorStop(1, "#c3d2e8");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  if (snap.territoryVersion !== lastPulseVersion) {
    if (lastPulseVersion >= 0) {
      for (const p of snap.players) {
        const prev = lastPct.get(p.id) ?? p.pct;
        if (p.pct > prev + 0.15) pulse = 1;
        lastPct.set(p.id, p.pct);
      }
    } else {
      for (const p of snap.players) lastPct.set(p.id, p.pct);
    }
    lastPulseVersion = snap.territoryVersion;
  }
  pulse *= 0.86;

  const scale = camera.zoom;
  const shakePx = shakeLife > 0 ? (shakeLife / SHAKE_MS) * 4.2 : 0;
  const shakeX = shakePx > 0.15 ? Math.sin(performance.now() * 0.085) * shakePx : 0;
  const shakeY = shakePx > 0.15 ? Math.cos(performance.now() * 0.11) * shakePx : 0;
  ctx.setTransform(
    dpr * scale,
    0,
    0,
    dpr * scale,
    dpr * (width / 2 - camera.x * scale + shakeX),
    dpr * (height / 2 - camera.y * scale + shakeY),
  );

  const shape = arenaShapeOf(snap);

  ctx.save();
  ctx.translate(0.15, 0.55);
  ctx.fillStyle = "rgba(40, 28, 12, 0.16)";
  ctx.fill(outlinePath(shape, 0.2));
  ctx.restore();

  ctx.save();
  const floor = outlinePath(shape);
  ctx.clip(floor);

  ctx.fillStyle = "#f8fafc";
  ctx.fill(floor);
  const floorPad = Math.max(2, shape.boundRadius + 2);
  const floorMinX = Math.min(0, shape.cx - floorPad);
  const floorMinY = Math.min(0, shape.cy - floorPad);
  const floorMaxX = Math.max(snap.gridSize, shape.cx + floorPad);
  const floorMaxY = Math.max(snap.gridSize, shape.cy + floorPad);
  ctx.fillRect(floorMinX, floorMinY, floorMaxX - floorMinX, floorMaxY - floorMinY);

  ctx.strokeStyle = "rgba(90, 74, 48, 0.07)";
  ctx.lineWidth = 0.035;
  ctx.stroke(gridPath(snap.gridSize, floorMinX, floorMinY, floorMaxX, floorMaxY));

  const owners = [...new Set(snap.players.map((p) => p.id))];
  for (const owner of owners) {
    const player = snap.players.find((p) => p.id === owner);
    if (!player) continue;
    const path = pathFor(snap, owner);

    ctx.save();
    ctx.translate(0, 0.22);
    ctx.fillStyle = shade(player.color, -48);
    ctx.fill(path, "evenodd");
    ctx.restore();

    ctx.fillStyle = player.color;
    ctx.globalAlpha = 0.96;
    ctx.fill(path, "evenodd");
    ctx.globalAlpha = 1;

    ctx.strokeStyle = "rgba(255,255,255,0.42)";
    ctx.lineWidth = 0.08;
    ctx.stroke(path);
    ctx.strokeStyle = shade(player.color, -28);
    ctx.lineWidth = 0.045;
    ctx.stroke(path);

    if (pulse > 0.04) {
      ctx.strokeStyle = rgba("#ffffff", 0.18 + pulse * 0.45);
      ctx.lineWidth = 0.12 + pulse * 0.18;
      ctx.stroke(path);
    }

    const shimmer = shimmerLife.get(owner) ?? 0;
    if (shimmer > 0.04) {
      ctx.strokeStyle = rgba("#ffffff", 0.25 + shimmer * 0.55);
      ctx.lineWidth = 0.16 + shimmer * 0.22;
      ctx.stroke(path);
    }
  }

  for (const p of snap.players) {
    if (!p.alive) continue;
    const path = p.trailPath ?? [];
    if (path.length === 0 && !p.outside) continue;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const trailTint = tintTowardWhite(p.color, 0.4);
    drawSmoothTrail(ctx, path, p.x, p.y);
    ctx.strokeStyle = tintTowardWhite(p.color, 0.18);
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    drawSmoothTrail(ctx, path, p.x, p.y);
    ctx.strokeStyle = trailTint;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 0.64;
    ctx.stroke();
    drawSmoothTrail(ctx, path, p.x, p.y);
    ctx.strokeStyle = "rgba(255,255,255,0.72)";
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 0.2;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.restore();

  ctx.save();
  const ring = new Path2D();
  ring.addPath(outlinePath(shape, 1.35));
  ring.addPath(outlinePath(shape, 0));
  ctx.fillStyle = "rgba(176, 48, 42, 0.38)";
  ctx.fill(ring, "evenodd");
  ctx.restore();

  ctx.setLineDash([1.15, 0.7]);
  ctx.strokeStyle = "rgba(140, 28, 24, 0.82)";
  ctx.lineWidth = 0.85;
  ctx.stroke(outlinePath(shape, 0.72));
  ctx.setLineDash([]);

  ctx.strokeStyle = "#2a241c";
  ctx.lineWidth = 0.5;
  ctx.stroke(outlinePath(shape, 0));
  ctx.strokeStyle = "rgba(90, 24, 20, 0.45)";
  ctx.lineWidth = 0.28;
  ctx.stroke(outlinePath(shape, 1.4));

  for (const p of snap.players) {
    if (!p.alive) continue;
    let vis = visualPlayers.get(p.id);
    if (!vis) {
      vis = { angle: p.angle, squash: 1 };
      visualPlayers.set(p.id, vis);
    }
    const prev = vis.angle;
    vis.angle = lerpAngle(vis.angle, p.angle, 0.28);
    const turn = Math.abs(lerpAngle(0, vis.angle - prev, 1));
    vis.squash += ((turn > 0.08 ? 0.9 : 1) - vis.squash) * 0.2;

    const boost = p.edgeBoost ?? 0;
    if (boost > 0.08) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      const glow = ctx.createRadialGradient(0, 0, 0.2, 0, 0, 2.4 + boost * 1.6);
      glow.addColorStop(0, rgba(p.color, 0.22 + boost * 0.28));
      glow.addColorStop(0.55, rgba(p.color, 0.12 + boost * 0.18));
      glow.addColorStop(1, rgba(p.color, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.ellipse(-0.15, 0, 2.5 + boost * 1.4, 1.35 + boost * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineCap = "round";
      for (let s = 0; s < 3; s++) {
        const offset = 0.28 * (s - 1);
        const len = 1.6 + boost * 2.8 + s * 0.25;
        ctx.beginPath();
        ctx.moveTo(-0.7, offset);
        ctx.lineTo(-0.7 - len, offset * 1.15);
        ctx.strokeStyle = rgba("#ffffff", 0.18 + boost * 0.42 - s * 0.06);
        ctx.lineWidth = 0.07 + boost * 0.08;
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(vis.angle);
    ctx.scale(1.08, vis.squash);
    ctx.fillStyle = "rgba(28,23,18,0.22)";
    roundRectPath(ctx, -0.92, -0.78, 1.95, 1.7, 0.48);
    ctx.fill();
    ctx.fillStyle = shade(p.color, -42);
    roundRectPath(ctx, -1.02, -0.78, 2.04, 1.78, 0.5);
    ctx.fill();
    ctx.fillStyle = p.color;
    roundRectPath(ctx, -1.02, -0.98, 2.04, 1.78, 0.5);
    ctx.fill();
    ctx.save();
    roundRectPath(ctx, -1.02, -0.98, 2.04, 1.78, 0.5);
    ctx.clip();
    const gloss = ctx.createLinearGradient(0, -1.05, 0, 0.2);
    gloss.addColorStop(0, "rgba(255,255,255,0.62)");
    gloss.addColorStop(0.55, "rgba(255,255,255,0.12)");
    gloss.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gloss;
    ctx.fillRect(-1.1, -1.1, 2.2, 1.15);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.72)";
    ctx.lineWidth = 0.09;
    roundRectPath(ctx, -1.02, -0.98, 2.04, 1.78, 0.5);
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.42)";
    roundRectPath(ctx, -0.72, -0.78, 1.15, 0.42, 0.2);
    ctx.fill();
    ctx.restore();

    if (youId === p.id) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.55 + pulse * 0.35, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 0.12;
      ctx.stroke();
    }
  }

  for (const ring of pulseRings) {
    const t = 1 - ring.life;
    const radius = 1.1 + t * (ring.big ? 7.2 : 4.6);
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = rgba(ring.color, ring.life * 0.85);
    ctx.lineWidth = 0.16 + ring.life * 0.22;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle = rgba("#ffffff", ring.life * 0.7);
    ctx.lineWidth = 0.08;
    ctx.stroke();
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  if ("letterSpacing" in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = "0.02em";
  }
  for (const p of snap.players) {
    if (!p.alive) continue;
    const sx = width / 2 + (p.x - camera.x) * scale;
    const sy = height / 2 + (p.y - camera.y) * scale;
    const fontPx = overview ? 13 : 15;
    const lift = Math.max(overview ? 18 : 28, scale * 1.7);
    ctx.font = `800 ${fontPx}px Outfit, Nunito, sans-serif`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(255,255,255,0.98)";
    ctx.fillStyle = "#0f172a";
    ctx.strokeText(p.name, sx, sy - lift);
    ctx.fillText(p.name, sx, sy - lift);
  }

  for (const label of floatLabels) {
    const sx = width / 2 + (label.x - camera.x) * scale + shakeX;
    const sy = height / 2 + (label.y - camera.y) * scale + shakeY;
    const rise = (1 - label.life) * 34;
    ctx.save();
    ctx.globalAlpha = Math.max(0, label.life);
    ctx.font = "800 15px Outfit, Nunito, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.fillStyle = label.color;
    ctx.strokeText(label.text, sx, sy - 22 - rise);
    ctx.fillText(label.text, sx, sy - 22 - rise);
    ctx.restore();
  }

  for (const pt of particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.translate(
      pt.x * scale + width / 2 - camera.x * scale + shakeX,
      pt.y * scale + height / 2 - camera.y * scale + shakeY,
    );
    ctx.rotate(pt.rot);
    ctx.fillStyle = pt.color;
    if (pt.spark) {
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1.2, pt.w * 0.45), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath();
      ctx.arc(-0.4, -0.4, Math.max(0.5, pt.w * 0.16), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(-pt.w / 2, -pt.h / 2, pt.w, pt.h);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

function pushCapped(particles: Particle[], particle: Particle) {
  if (particles.length > 180) particles.shift();
  particles.push(particle);
}

export function burst(particles: Particle[], x: number, y: number, color: string) {
  for (let i = 0; i < 28; i++) {
    const a = (Math.PI * 2 * i) / 28 + Math.random() * 0.2;
    const sp = 2.4 + Math.random() * 6.2;
    pushCapped(particles, {
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 1,
      color: i % 3 === 0 ? "#ffffff" : color,
      spin: (Math.random() - 0.5) * 10,
      rot: Math.random() * Math.PI,
      w: 3.2 + Math.random() * 3.4,
      h: 1.6 + Math.random() * 2.2,
    });
  }
}

export function sparkBurst(particles: Particle[], x: number, y: number, color: string, count = 22) {
  for (let i = 0; i < count; i++) {
    const a = (Math.PI * 2 * i) / count + Math.random() * 0.35;
    const sp = 3.2 + Math.random() * 7.4;
    pushCapped(particles, {
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 1.2,
      life: 1,
      color: i % 4 === 0 ? "#ffffff" : color,
      spin: (Math.random() - 0.5) * 8,
      rot: Math.random() * Math.PI,
      w: 2.4 + Math.random() * 2.6,
      h: 2.4,
      spark: true,
    });
  }
}

function pushLabel(x: number, y: number, text: string, color: string) {
  if (floatLabels.length > 10) floatLabels.shift();
  floatLabels.push({ x, y, text, color, life: 1 });
}

function pushRing(x: number, y: number, color: string, big: boolean) {
  if (pulseRings.length > 8) pulseRings.shift();
  pulseRings.push({ x, y, life: 1, color, big });
}

export function noteGameplay(
  prevPct: Map<number, number>,
  snap: GameSnapshot,
  particles: Particle[],
): void {
  const fresh = prevPct.size === 0;
  const kills = snap.killFeed.filter((k) => k.tick === snap.tick);
  const cutKillers = new Set(
    kills.filter((k) => k.reason === "cut" && k.killerId !== null).map((k) => k.killerId as number),
  );

  for (const p of snap.players) {
    const before = prevPct.get(p.id);
    if (!fresh && before !== undefined && p.pct > before + 0.12) {
      const delta = p.pct - before;
      if (cutKillers.has(p.id)) {
        pushLabel(p.x, p.y, `+${delta.toFixed(1)}%`, p.color);
        pushRing(p.x, p.y, p.color, delta >= 1.5);
        shimmerLife.set(p.id, 1);
      } else {
        pushRing(p.x, p.y, p.color, delta >= 1.5);
        pushLabel(p.x, p.y, `+${delta.toFixed(1)}%`, p.color);
        shimmerLife.set(p.id, 1);
        if (delta >= 1.5) sparkBurst(particles, p.x, p.y, p.color, 18);
      }
    }
    prevPct.set(p.id, p.pct);
  }

  if (fresh) return;
  for (const k of kills) {
    const victim = snap.players.find((p) => p.id === k.victimId);
    const vx = victim?.x ?? snap.arenaCx;
    const vy = victim?.y ?? snap.arenaCy;
    if (k.reason === "cut") {
      const killer = snap.players.find((p) => p.id === k.killerId);
      sparkBurst(particles, vx, vy, killer?.color ?? victim?.color ?? "#ffffff", 26);
      pushLabel(vx, vy, "KLIPPT!", killer?.color ?? "#0f172a");
      if (killer) shimmerLife.set(killer.id, 1);
      shakeLife = SHAKE_MS;
      continue;
    }
    burst(particles, vx, vy, victim?.color ?? "#94a3b8");
    sparkBurst(particles, vx, vy, victim?.color ?? "#94a3b8", 16);
  }
}

export function stepFx(dt: number) {
  shakeLife = Math.max(0, shakeLife - dt);
  for (const label of floatLabels) label.life -= dt * 1.15;
  for (let i = floatLabels.length - 1; i >= 0; i--) {
    if (floatLabels[i].life <= 0) floatLabels.splice(i, 1);
  }
  for (const ring of pulseRings) ring.life -= dt * 1.7;
  for (let i = pulseRings.length - 1; i >= 0; i--) {
    if (pulseRings[i].life <= 0) pulseRings.splice(i, 1);
  }
  for (const [id, life] of shimmerLife) {
    const next = life - dt * 1.6;
    if (next <= 0) shimmerLife.delete(id);
    else shimmerLife.set(id, next);
  }
}

export function stepParticles(particles: Particle[], dt: number) {
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 4.5 * dt;
    p.rot += p.spin * dt;
    p.life -= dt * 1.55;
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    if (particles[i].life <= 0) particles.splice(i, 1);
  }
}

export function followCamera(camera: Camera, x: number, y: number, zoom: number) {
  camera.x += (x - camera.x) * 0.14;
  camera.y += (y - camera.y) * 0.14;
  camera.zoom += (zoom - camera.zoom) * 0.12;
}

let miniTerritoryVersion = -1;
let miniGridSize = -1;
let miniTerritoryCanvas: HTMLCanvasElement | null = null;
let miniPulse = 0;

function rebuildMinimapTerritory(snap: GameSnapshot): HTMLCanvasElement {
  const size = snap.gridSize;
  if (!miniTerritoryCanvas || miniGridSize !== size) {
    miniTerritoryCanvas = document.createElement("canvas");
    miniTerritoryCanvas.width = size;
    miniTerritoryCanvas.height = size;
    miniGridSize = size;
  }
  const ctx = miniTerritoryCanvas.getContext("2d")!;
  const image = ctx.createImageData(size, size);
  const data = image.data;
  const colors = new Map<number, [number, number, number]>();
  for (const p of snap.players) colors.set(p.id, hexToRgb(p.color));

  for (let i = 0; i < snap.territory.length; i++) {
    const owner = snap.territory[i];
    const o = i * 4;
    if (owner === 0) {
      data[o] = 248;
      data[o + 1] = 250;
      data[o + 2] = 252;
      data[o + 3] = 255;
      continue;
    }
    const rgb = colors.get(owner) ?? [153, 153, 153];
    data[o] = rgb[0];
    data[o + 1] = rgb[1];
    data[o + 2] = rgb[2];
    data[o + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  miniTerritoryVersion = snap.territoryVersion;
  return miniTerritoryCanvas;
}

function minimapTerritoryLayer(snap: GameSnapshot): HTMLCanvasElement {
  if (
    miniTerritoryCanvas &&
    miniTerritoryVersion === snap.territoryVersion &&
    miniGridSize === snap.gridSize
  ) {
    return miniTerritoryCanvas;
  }
  return rebuildMinimapTerritory(snap);
}

export function drawMinimap(
  canvas: HTMLCanvasElement,
  snap: GameSnapshot,
  youId: number | null,
) {
  const css = canvas.clientWidth || 96;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const px = Math.max(1, Math.floor(css * dpr));
  if (canvas.width !== px || canvas.height !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, css, css);

  const pad = 3;
  const radius = css / 2 - pad;
  const cx = css / 2;
  const cy = css / 2;
  const shape = arenaShapeOf(snap);
  const bound = shape.boundRadius || snap.arenaRadius;
  const scale = (radius * 2) / (bound * 2.08);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = "#dbe4f0";
  ctx.fillRect(0, 0, css, css);

  ctx.save();
  ctx.beginPath();
  const outline = sampleArenaOutline(shape, 96);
  if (outline.length > 0) {
    ctx.moveTo(cx + (outline[0].x - snap.arenaCx) * scale, cy + (outline[0].y - snap.arenaCy) * scale);
    for (let i = 1; i < outline.length; i++) {
      ctx.lineTo(cx + (outline[i].x - snap.arenaCx) * scale, cy + (outline[i].y - snap.arenaCy) * scale);
    }
    ctx.closePath();
  }
  ctx.clip();
  ctx.fillStyle = "#f8fafc";
  ctx.fill();

  const layer = minimapTerritoryLayer(snap);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    layer,
    cx - snap.arenaCx * scale,
    cy - snap.arenaCy * scale,
    snap.gridSize * scale,
    snap.gridSize * scale,
  );
  ctx.restore();

  ctx.beginPath();
  if (outline.length > 0) {
    ctx.moveTo(cx + (outline[0].x - snap.arenaCx) * scale, cy + (outline[0].y - snap.arenaCy) * scale);
    for (let i = 1; i < outline.length; i++) {
      ctx.lineTo(cx + (outline[i].x - snap.arenaCx) * scale, cy + (outline[i].y - snap.arenaCy) * scale);
    }
    ctx.closePath();
  }
  ctx.strokeStyle = "rgba(42, 36, 28, 0.7)";
  ctx.lineWidth = 1.15;
  ctx.stroke();

  miniPulse = (miniPulse + 0.08) % (Math.PI * 2);
  const pulse = 0.55 + Math.sin(miniPulse) * 0.45;

  for (const p of snap.players) {
    if (!p.alive) continue;
    const x = cx + (p.x - snap.arenaCx) * scale;
    const y = cy + (p.y - snap.arenaCy) * scale;
    const mine = youId === p.id;
    ctx.beginPath();
    ctx.arc(x, y, mine ? 3.3 : 2.35, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
    if (mine) {
      ctx.beginPath();
      ctx.arc(x, y, 4.6 + pulse * 0.7, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      ctx.strokeStyle = "rgba(28,23,18,0.45)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(28, 23, 18, 0.38)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
}
