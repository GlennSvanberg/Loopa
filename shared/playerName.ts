export const DEFAULT_PLAYER_NAME = "Spelare";

/** Raw value for a name input (localStorage may be empty). */
export function readStoredPlayerName(raw: string | null): string {
  return raw ?? "";
}

/** Lobby customize / wire protocol: allow empty while editing. */
export function sanitizeLobbyNameInput(raw: string): string {
  return raw.slice(0, 16);
}

/** Fallback only when joining or starting a round. */
export function resolvePlayerName(raw: string): string {
  const trimmed = raw.trim();
  return trimmed || DEFAULT_PLAYER_NAME;
}

/** Player list / HUD when an empty lobby name is stored. */
export function displayPlayerName(name: string): string {
  return name.trim() || DEFAULT_PLAYER_NAME;
}