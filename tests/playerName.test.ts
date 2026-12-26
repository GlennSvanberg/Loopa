import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLAYER_NAME,
  displayPlayerName,
  readStoredPlayerName,
  resolvePlayerName,
  sanitizeLobbyNameInput,
} from "../shared/playerName";

describe("playerName", () => {
  it("reads stored name as empty string instead of defaulting in the input", () => {
    expect(readStoredPlayerName(null)).toBe("");
    expect(readStoredPlayerName("Ada")).toBe("Ada");
  });

  it("allows empty lobby customize payloads without snapping back", () => {
    const cleared = sanitizeLobbyNameInput("");
    expect(cleared).toBe("");
    expect(resolvePlayerName(cleared)).toBe(DEFAULT_PLAYER_NAME);
  });

  it("only falls back when resolving for gameplay", () => {
    expect(resolvePlayerName("")).toBe(DEFAULT_PLAYER_NAME);
    expect(resolvePlayerName("   ")).toBe(DEFAULT_PLAYER_NAME);
    expect(resolvePlayerName("Glenn")).toBe("Glenn");
  });

  it("shows default in lists while lobby name is still empty", () => {
    expect(displayPlayerName("")).toBe(DEFAULT_PLAYER_NAME);
    expect(displayPlayerName("  ")).toBe(DEFAULT_PLAYER_NAME);
    expect(displayPlayerName("Bo")).toBe("Bo");
  });
});