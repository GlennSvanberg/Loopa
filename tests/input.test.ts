import { describe, expect, it } from "vitest";
import { angleFromSteer, createSteer } from "../src/input";

describe("free 360 steering input", () => {
  it("aims the mouse in a continuous angle around the player", () => {
    const steer = createSteer();
    steer.pointer = { x: 180, y: 40 };
    const angle = angleFromSteer(steer, { x: 100, y: 100 });
    expect(angle).not.toBeNull();
    expect(angle!).toBeCloseTo(Math.atan2(40 - 100, 180 - 100), 5);
    expect(Math.abs(angle! % (Math.PI / 4))).toBeGreaterThan(0.05);
  });

  it("uses the exact touch drag vector without 8-way quantization", () => {
    const steer = createSteer();
    steer.joy = { x: 0.42, y: -0.81 };
    const angle = angleFromSteer(steer, { x: 0, y: 0 });
    expect(angle).toBeCloseTo(Math.atan2(-0.81, 0.42), 5);
  });

  it("maps WASD to eight headings that the engine can arc between", () => {
    const steer = createSteer();
    steer.keys.add("w");
    steer.keys.add("d");
    expect(angleFromSteer(steer, null)).toBeCloseTo(-Math.PI / 4, 5);
  });
});
