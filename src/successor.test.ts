import { describe, expect, it } from "vitest";
import { successor } from "./successor";

const rows = [1, 2, 3, 4].map((id) => ({ id }));

describe("successor", () => {
  it("is the first row after the removed ones that stays, else the last before them", () => {
    expect(successor(rows, [2])).toBe(3);
    expect(successor(rows, [2, 3])).toBe(4);
    expect(successor(rows, [4])).toBe(3);
    expect(successor(rows, [3, 4])).toBe(2);
    expect(successor(rows, [1, 2, 3, 4])).toBeNull();
  });
});
