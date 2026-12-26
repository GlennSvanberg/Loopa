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

function gridPath(size: number): Path2D {
  if (cachedGridPath && cachedGridSize === size) return cachedGridPath;
  const path = new Path2D();
  for (let i = 0; i <= size; i += 2) {
    path.moveTo(i, 0);
    path.lineTo(i, size);
    path.moveTo(0, i);
    path.lineTo(size, i);
  }
  cachedGridPath = path;
  cachedGridSize = size;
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
  ctx.fillStyle = "#c9b79a";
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
  ctx.setTransform(
    dpr * scale,
    0,
    0,
    dpr * scale,
    dpr * (width / 2 - camera.x * scale),
    dpr * (height / 2 - camera.y * scale),
  );

  ctx.save();
  ctx.beginPath();
  ctx.arc(snap.arenaCx + 0.15, snap.arenaCy + 0.55, snap.arenaRadius + 0.2, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(40, 28, 12, 0.16)";
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = "#f7f3ea";
  ctx.fillRect(0, 0, snap.gridSize, snap.gridSize);

  ctx.strokeStyle = "rgba(90, 74, 48, 0.07)";
  ctx.lineWidth = 0.035;
  ctx.stroke(gridPath(snap.gridSize));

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
  ctx.beginPath();
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius + 1.35, 0, Math.PI * 2);
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius, 0, Math.PI * 2, true);
  ctx.fillStyle = "rgba(176, 48, 42, 0.38)";
  ctx.fill("evenodd");
  ctx.restore();

  ctx.beginPath();
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius + 0.72, 0, Math.PI * 2);
  ctx.setLineDash([1.15, 0.7]);
  ctx.strokeStyle = "rgba(140, 28, 24, 0.82)";
  ctx.lineWidth = 0.85;
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius, 0, Math.PI * 2);
  ctx.strokeStyle = "#2a241c";
  ctx.lineWidth = 0.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius + 1.4, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(90, 24, 20, 0.45)";
  ctx.lineWidth = 0.28;
  ctx.stroke();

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
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 0.08;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    roundRectPath(ctx, -0.72, -0.78, 1.15, 0.42, 0.2);
    ctx.fill();
    ctx.restore();

    if (youId === p.id) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.55 + pulse * 0.35, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(28,23,18,0.55)";
      ctx.lineWidth = 0.1;
      ctx.stroke();
    }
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
    ctx.fillStyle = "#1c1712";
    ctx.strokeText(p.name, sx, sy - lift);
    ctx.fillText(p.name, sx, sy - lift);
  }

  for (const pt of particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.translate(pt.x * scale + width / 2 - camera.x * scale, pt.y * scale + height / 2 - camera.y * scale);
    ctx.rotate(pt.rot);
    ctx.fillStyle = pt.color;
    ctx.fillRect(-pt.w / 2, -pt.h / 2, pt.w, pt.h);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

export function burst(particles: Particle[], x: number, y: number, color: string) {
  for (let i = 0; i < 28; i++) {
    const a = (Math.PI * 2 * i) / 28 + Math.random() * 0.2;
    const sp = 2.4 + Math.random() * 6.2;
    particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 1,
      color: i % 3 === 0 ? "#fffaf0" : color,
      spin: (Math.random() - 0.5) * 10,
      rot: Math.random() * Math.PI,
      w: 3.2 + Math.random() * 3.4,
      h: 1.6 + Math.random() * 2.2,
    });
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
      data[o] = 247;
      data[o + 1] = 243;
      data[o + 2] = 234;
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
  const scale = (radius * 2) / (snap.arenaRadius * 2.08);

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = "#d9cbb3";
  ctx.fillRect(0, 0, css, css);

  const layer = minimapTerritoryLayer(snap);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    layer,
    cx - snap.arenaCx * scale,
    cy - snap.arenaCy * scale,
    snap.gridSize * scale,
    snap.gridSize * scale,
  );

  ctx.beginPath();
  ctx.arc(cx, cy, snap.arenaRadius * scale, 0, Math.PI * 2);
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
