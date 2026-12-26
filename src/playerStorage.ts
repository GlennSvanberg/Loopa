import { readStoredPlayerName } from "../shared/playerName";

export function storedPlayerName(): string {
  return readStoredPlayerName(localStorage.getItem("loopa-name"));
}

export function writeStoredPlayerName(raw: string): void {
  localStorage.setItem("loopa-name", raw);
}