import { TICK_DT } from "../shared/engine";
import type { GameSnapshot, PublicPlayer } from "../shared/types";

export interface RenderBuffer {
  prev: GameSnapshot | null;
  curr: GameSnapshot | null;
  arrivedAt: number;
}

function lerpAngle(from: number, to: number, t: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * t;
}

function interpolatePlayer(prev: PublicPlayer | undefined, curr: PublicPlayer, t: number): PublicPlayer {
  if (!prev || !curr.alive || !prev.alive) {
    return {
      ...curr,
      trailPath: curr.trailPath.map((pt) => ({ x: pt.x, y: pt.y })),
    };
  }
  const clamped = Math.max(0, Math.min(1.12, t));
  const x = prev.x + (curr.x - prev.x) * clamped;
  const y = prev.y + (curr.y - prev.y) * clamped;
  const trailPath = curr.trailPath.map((pt) => ({ x: pt.x, y: pt.y }));
  if (curr.outside) {
    if (trailPath.length === 0) trailPath.push({ x, y });
    else {
      const last = trailPath[trailPath.length - 1];
      last.x = x;
      last.y = y;
    }
  }
  return {
    ...curr,
    x,
    y,
    angle: lerpAngle(prev.angle, curr.angle, Math.min(1, clamped)),
    trailPath,
    edgeBoost: (prev.edgeBoost ?? 0) + ((curr.edgeBoost ?? 0) - (prev.edgeBoost ?? 0)) * Math.min(1, clamped),
  };
}

export function interpolateSnapshots(
  prev: GameSnapshot | null,
  curr: GameSnapshot,
  arrivedAt: number,
  now: number,
): GameSnapshot {
  const t = arrivedAt <= 0 ? 1 : (now - arrivedAt) / (TICK_DT * 1000);
  const prevById = new Map((prev?.players ?? []).map((p) => [p.id, p]));
  return {
    ...curr,
    players: curr.players.map((p) => interpolatePlayer(prevById.get(p.id), p, t)),
  };
}

export function hudSignature(view: {
  phase: string;
  error: string | null;
  snapshot: GameSnapshot | null;
  lobbyPlayers: Array<{ id: number; name: string; color: string; connected: boolean }>;
}): string {
  const snap = view.snapshot;
  const timerSec = snap ? Math.ceil(snap.timeLeftMs / 1000) : -1;
  const board = (snap?.players ?? [])
    .map(
      (p) =>
        `${p.id}:${p.pct.toFixed(1)}:${p.alive ? 1 : 0}:${p.eliminated ? 1 : 0}:${p.respawnInMs > 0 ? 1 : 0}:${p.kills}:${p.deathReason ?? ""}`,
    )
    .join(",");
  const lobby = view.lobbyPlayers.map((p) => `${p.id}:${p.name}:${p.color}:${p.connected ? 1 : 0}`).join(",");
  return [
    view.phase,
    view.error ?? "",
    timerSec,
    snap?.killFeed.length ?? 0,
    snap?.killFeed[0]?.tick ?? 0,
    board,
    lobby,
    snap?.phase ?? "",
  ].join("|");
}
