import { describe, expect, it } from "vitest";
import { generateRoomCode, isValidRoomCode, ROOM_ALPHABET } from "../shared/rooms";

describe("room codes", () => {
  it("generates 4-letter codes without ambiguous glyphs", () => {
    for (let i = 0; i < 40; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(4);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[O0I1]/);
      for (const ch of code) expect(ROOM_ALPHABET.includes(ch)).toBe(true);
    }
  });

  it("rejects invalid codes", () => {
    expect(isValidRoomCode("AB")).toBe(false);
    expect(isValidRoomCode("ABIO")).toBe(false);
    expect(isValidRoomCode("abcd")).toBe(false);
  });
});
