export interface SteerState {
  angle: number | null;
  keys: Set<string>;
  pointer: { x: number; y: number } | null;
  joy: { x: number; y: number } | null;
}

export function createSteer(): SteerState {
  return { angle: null, keys: new Set(), pointer: null, joy: null };
}

export function angleFromSteer(
  steer: SteerState,
  playerScreen: { x: number; y: number } | null,
): number | null {
  if (steer.joy) {
    const mag = Math.hypot(steer.joy.x, steer.joy.y);
    if (mag > 0.18) return Math.atan2(steer.joy.y, steer.joy.x);
  }
  let kx = 0;
  let ky = 0;
  if (steer.keys.has("arrowleft") || steer.keys.has("a")) kx -= 1;
  if (steer.keys.has("arrowright") || steer.keys.has("d")) kx += 1;
  if (steer.keys.has("arrowup") || steer.keys.has("w")) ky -= 1;
  if (steer.keys.has("arrowdown") || steer.keys.has("s")) ky += 1;
  if (kx || ky) return Math.atan2(ky, kx);
  if (steer.pointer && playerScreen) {
    const dx = steer.pointer.x - playerScreen.x;
    const dy = steer.pointer.y - playerScreen.y;
    if (dx * dx + dy * dy > 16) return Math.atan2(dy, dx);
  }
  return steer.angle;
}
