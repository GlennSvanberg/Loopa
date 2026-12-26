import type { GameSnapshot, PublicPlayer } from "../shared/types";

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

const COLOR_CACHE = new Map<number, string>();

export function colorForOwner(players: PublicPlayer[], owner: number): string {
  if (owner === 0) return "#efe4cc";
  const cached = COLOR_CACHE.get(owner);
  const found = players.find((p) => p.id === owner)?.color;
  if (found) {
    COLOR_CACHE.set(owner, found);
    return found;
  }
  return cached ?? "#999";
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
  ctx.fillStyle = "#efe4cc";
  ctx.fillRect(0, 0, width, height);

  const scale = camera.zoom;
  ctx.setTransform(
    dpr * scale,
    0,
    0,
    dpr * scale,
    dpr * (width / 2 - camera.x * scale),
    dpr * (height / 2 - camera.y * scale),
  );

  // Studio floor
  ctx.fillStyle = "#e7d7b8";
  ctx.fillRect(-40, -40, snap.gridSize + 80, snap.gridSize + 80);

  ctx.save();
  ctx.beginPath();
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius + 0.4, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = "#f7f0de";
  ctx.fillRect(0, 0, snap.gridSize, snap.gridSize);

  const img = territoryImage(snap);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);

  // paper grid
  ctx.strokeStyle = "rgba(80, 60, 30, 0.08)";
  ctx.lineWidth = 0.04;
  ctx.beginPath();
  for (let i = 0; i <= snap.gridSize; i++) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i, snap.gridSize);
    ctx.moveTo(0, i);
    ctx.lineTo(snap.gridSize, i);
  }
  ctx.stroke();

  // trails
  for (const p of snap.players) {
    if (!p.alive) continue;
    ctx.fillStyle = p.color;
    ctx.globalAlpha = 0.95;
    for (let i = 0; i < snap.trailOwner.length; i++) {
      if (snap.trailOwner[i] !== p.id) continue;
      const x = i % snap.gridSize;
      const y = Math.floor(i / snap.gridSize);
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  ctx.restore();

  // arena rim
  ctx.beginPath();
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius + 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = "#1c1712";
  ctx.lineWidth = 0.55;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(snap.arenaCx, snap.arenaCy, snap.arenaRadius + 1.15, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(28,23,18,0.18)";
  ctx.lineWidth = 0.35;
  ctx.stroke();

  for (const p of snap.players) {
    if (!p.alive) continue;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.fillStyle = "rgba(28,23,18,0.18)";
    ctx.beginPath();
    ctx.ellipse(0.12, 0.18, 1.15, 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(0, 0, 1.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 0.16;
    ctx.strokeStyle = "#1c1712";
    ctx.stroke();
    ctx.fillStyle = "#1c1712";
    ctx.beginPath();
    ctx.moveTo(1.15, 0);
    ctx.lineTo(0.35, 0.38);
    ctx.lineTo(0.35, -0.38);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.font = `${overview ? 2.1 : 1.7}px Outfit, Nunito, sans-serif`;
    ctx.textAlign = "center";
    ctx.lineWidth = 0.28;
    ctx.strokeStyle = "rgba(255,250,240,0.9)";
    ctx.fillStyle = "#1c1712";
    ctx.strokeText(p.name, p.x, p.y - 1.7);
    ctx.fillText(p.name, p.x, p.y - 1.7);

    if (youId === p.id) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.45, 0, Math.PI * 2);
      ctx.strokeStyle = "#1c1712";
      ctx.lineWidth = 0.12;
      ctx.stroke();
    }
  }

  for (const pt of particles) {
    ctx.globalAlpha = Math.max(0, pt.life);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

let cachedVersion = -1;
let cachedCanvas: HTMLCanvasElement | null = null;

function territoryImage(snap: GameSnapshot): HTMLCanvasElement {
  if (cachedCanvas && cachedVersion === snap.territoryVersion && cachedCanvas.width === snap.gridSize) {
    return cachedCanvas;
  }
  const canvas = cachedCanvas ?? document.createElement("canvas");
  canvas.width = snap.gridSize;
  canvas.height = snap.gridSize;
  const c = canvas.getContext("2d")!;
  const img = c.createImageData(snap.gridSize, snap.gridSize);
  const data = img.data;
  const colors = new Map<number, [number, number, number]>();
  for (const p of snap.players) colors.set(p.id, hexToRgb(p.color));
  for (let i = 0; i < snap.territory.length; i++) {
    const owner = snap.territory[i];
    const o = i * 4;
    if (owner === 0) {
      data[o] = 247;
      data[o + 1] = 240;
      data[o + 2] = 222;
      data[o + 3] = 255;
    } else {
      const rgb = colors.get(owner) ?? [180, 180, 180];
      data[o] = rgb[0];
      data[o + 1] = rgb[1];
      data[o + 2] = rgb[2];
      data[o + 3] = 235;
    }
  }
  c.putImageData(img, 0, 0);
  cachedCanvas = canvas;
  cachedVersion = snap.territoryVersion;
  return canvas;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function burst(particles: Particle[], x: number, y: number, color: string) {
  for (let i = 0; i < 22; i++) {
    const a = (Math.PI * 2 * i) / 22;
    const sp = 2 + Math.random() * 5;
    particles.push({
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 1,
      color,
    });
  }
}

export function stepParticles(particles: Particle[], dt: number) {
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt * 1.8;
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
