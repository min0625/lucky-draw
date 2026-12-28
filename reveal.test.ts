import { describe, expect, test } from "bun:test";
import { createRollDelays, createRollNames } from "./reveal";

describe("createRollDelays", () => {
  test("先維持固定速度，再逐次放慢", () => {
    const delays = createRollDelays(3, 4);
    expect(delays).toHaveLength(7);
    expect(delays.slice(0, 3)).toEqual([50, 50, 50]);
    for (let i = 3; i < delays.length; i++) {
      expect(delays[i]).toBeGreaterThan(delays[i - 1]);
    }
  });

  test("沒有減速次數時全程等速", () => {
    expect(createRollDelays(3, 0)).toEqual([50, 50, 50]);
  });
});

describe("createRollNames", () => {
  const candidates = ["A", "B", "C"];

  test("最後停在得獎者，且只出現候選人", () => {
    for (let i = 0; i < 100; i++) {
      const names = createRollNames(candidates, "B", 12);
      expect(names).toHaveLength(12);
      expect(names.at(-1)).toBe("B");
      expect(candidates).toEqual(expect.arrayContaining(names));
    }
  });

  test("相鄰的名字不重複", () => {
    for (let i = 0; i < 100; i++) {
      const names = createRollNames(["A", "B"], "A", 12);
      for (let j = 1; j < names.length; j++) {
        expect(names[j]).not.toBe(names[j - 1]);
      }
    }
  });

  test("只有一位候選人時也能正常產生", () => {
    expect(createRollNames(["A"], "A", 3)).toEqual(["A", "A", "A"]);
  });
});
