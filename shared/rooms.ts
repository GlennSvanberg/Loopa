import { ROOM_ALPHABET } from "./types";

export { ROOM_ALPHABET };

export function generateRoomCode(random: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[Math.floor(random() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== 4) return false;
  for (const ch of code) {
    if (!ROOM_ALPHABET.includes(ch)) return false;
  }
  return true;
}

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}
