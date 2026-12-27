import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
  drawWinners,
  excludeDrawn,
  groupByTitle,
  parseDrawCount,
  parseNames,
  parseSession,
  randomInt,
  uniqueNames,
} from "./draw";

// 讓 crypto.getRandomValues 依序回傳指定的值
function mockRandomValues(...values: number[]) {
  return spyOn(crypto, "getRandomValues").mockImplementation(
    <T>(array: T): T => {
      const value = values.shift();
      if (value === undefined) throw new Error("亂數用完了");
      (array as unknown as Uint32Array)[0] = value;
      return array;
    }
  );
}

let randomSpy: ReturnType<typeof mockRandomValues> | null = null;

afterEach(() => {
  randomSpy?.mockRestore();
  randomSpy = null;
});

describe("parseNames", () => {
  test("每行一個名字，去除空白與空行", () => {
    expect(parseNames("  王小明 \n\n   \n李小華\n")).toEqual([
      "王小明",
      "李小華",
    ]);
  });

  test("支援 Windows 換行", () => {
    expect(parseNames("王小明\r\n李小華\r\n")).toEqual(["王小明", "李小華"]);
  });

  test("保留重複的名字與名字中間的空白", () => {
    expect(parseNames("Amy Lin\nAmy Lin")).toEqual(["Amy Lin", "Amy Lin"]);
  });

  test("空白輸入回傳空陣列", () => {
    expect(parseNames("")).toEqual([]);
    expect(parseNames(" \n ")).toEqual([]);
  });
});

describe("uniqueNames", () => {
  test("去除重複並保留第一次出現的順序", () => {
    expect(uniqueNames(["B", "A", "B", "C", "A"])).toEqual(["B", "A", "C"]);
  });

  test("加註區分的同名者視為不同人", () => {
    const names = ["王小明", "王小明（業務部）"];
    expect(uniqueNames(names)).toEqual(names);
  });
});

describe("excludeDrawn", () => {
  test("排除已抽中的人，不更動原本的名單", () => {
    const participants = ["A", "B", "C"];
    expect(excludeDrawn(participants, ["B", "不在名單"])).toEqual(["A", "C"]);
    expect(participants).toEqual(["A", "B", "C"]);
  });
});

describe("groupByTitle", () => {
  test("依獎品分組，同一獎品分批抽出時合併", () => {
    const drawn = [
      { name: "A", title: "頭獎" },
      { name: "B", title: "幸運獎" },
      { name: "C", title: "頭獎" },
      { name: "D", title: "" },
    ];
    expect(groupByTitle(drawn)).toEqual([
      { title: "頭獎", names: ["A", "C"] },
      { title: "幸運獎", names: ["B"] },
      { title: "", names: ["D"] },
    ]);
  });

  test("數字與特殊名稱的獎品也維持抽出的順序", () => {
    const titles = ["2", "1", "__proto__", "constructor"];
    const drawn = titles.map((title) => ({ name: `${title}得主`, title }));
    expect(groupByTitle(drawn).map((group) => group.title)).toEqual(titles);
  });

  test("沒有人抽中時回傳空陣列", () => {
    expect(groupByTitle([])).toEqual([]);
  });
});

describe("parseDrawCount", () => {
  test.each([
    ["3", 3],
    ["2.9", 2],
    ["0", 1],
    ["-3", 1],
    ["", 1],
    ["abc", 1],
  ])("%p 會抽 %p 人", (value, expected) => {
    expect(parseDrawCount(value)).toBe(expected);
  });
});

describe("randomInt", () => {
  test("捨棄會造成偏差的亂數並重抽", () => {
    // max 為 5 時，2^32 - 1 超出 5 的整數倍範圍，若不捨棄會讓 0 的機率較高
    randomSpy = mockRandomValues(2 ** 32 - 1, 7);
    expect(randomInt(5)).toBe(2);
    expect(randomSpy).toHaveBeenCalledTimes(2);
  });

  test("保留整數倍範圍內的最大值", () => {
    randomSpy = mockRandomValues(2 ** 32 - 2);
    expect(randomInt(5)).toBe(4);
  });

  test("只有一個選項時回傳 0", () => {
    expect(randomInt(1)).toBe(0);
  });

  test("每個數字出現的次數相近", () => {
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 60_000; i++) counts[randomInt(6)]++;
    // 期望值 10,000、標準差約 91，容許 7 個標準差，正常情況下不會誤判
    for (const count of counts) {
      expect(Math.abs(count - 10_000)).toBeLessThan(640);
    }
  });
});

describe("drawWinners", () => {
  const people = ["A", "B", "C", "D"];

  test("不允許重複時，中獎者都不同且來自候選人", () => {
    for (let i = 0; i < 200; i++) {
      const winners = drawWinners(people, 3, false);
      expect(winners).toHaveLength(3);
      expect(new Set(winners).size).toBe(3);
      expect(people).toEqual(expect.arrayContaining(winners));
    }
  });

  test("不允許重複時，最多抽出全部候選人", () => {
    expect(drawWinners(people, 10, false).sort()).toEqual(people);
  });

  test("允許重複時，可抽出超過候選人的數量", () => {
    expect(drawWinners(["A"], 3, true)).toEqual(["A", "A", "A"]);
  });

  test("沒有候選人時回傳空陣列", () => {
    expect(drawWinners([], 3, false)).toEqual([]);
    expect(drawWinners([], 3, true)).toEqual([]);
  });

  test("依亂數選人，抽中後從候選人移除", () => {
    // 依序選第 1、第 1、第 0 個：[A,B,C,D] → B，[A,C,D] → C，[A,D] → A
    randomSpy = mockRandomValues(1, 1, 0);
    expect(drawWinners(people, 3, false)).toEqual(["B", "C", "A"]);
  });

  test("不更動傳入的候選人", () => {
    const candidates = [...people];
    drawWinners(candidates, 2, false);
    expect(candidates).toEqual(people);
  });

  test("一次抽多人時，每個人的中獎機率相近", () => {
    const wins: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
    for (let i = 0; i < 40_000; i++) {
      for (const winner of drawWinners(people, 2, false)) wins[winner]++;
    }
    // 期望值 20,000、標準差 100，容許 7 個標準差
    for (const person of people) {
      expect(Math.abs(wins[person] - 20_000)).toBeLessThan(700);
    }
  });

  test("分批抽獎並排除已抽中者，不會有人重複中獎", () => {
    const participants = Array.from({ length: 30 }, (_, i) => `P${i}`);
    const drawn: string[] = [];
    for (let round = 0; round < 6; round++) {
      drawn.push(...drawWinners(excludeDrawn(participants, drawn), 5, false));
    }
    expect(new Set(drawn).size).toBe(30);
    expect(excludeDrawn(participants, drawn)).toEqual([]);
  });
});

describe("parseSession", () => {
  test("還原儲存的名單與已抽中者", () => {
    const session = {
      participantsText: "A\nB",
      drawnParticipants: [{ name: "A", title: "頭獎" }],
    };
    expect(parseSession(JSON.stringify(session))).toEqual(session);
  });

  test("相容只儲存名字的舊格式", () => {
    const saved = '{"participantsText":"A\\nB","drawnParticipants":["A","B"]}';
    expect(parseSession(saved)).toEqual({
      participantsText: "A\nB",
      drawnParticipants: [
        { name: "A", title: "" },
        { name: "B", title: "" },
      ],
    });
  });

  test.each([
    [null],
    [""],
    ["{bad"],
    ["null"],
    ["5"],
    ['{"participantsText":"A"}'],
    ['{"participantsText":1,"drawnParticipants":[]}'],
    ['{"participantsText":"A","drawnParticipants":[1]}'],
    ['{"participantsText":"A","drawnParticipants":[null]}'],
    ['{"participantsText":"A","drawnParticipants":[{"name":"A"}]}'],
  ])("忽略無效的內容 %p", (saved) => {
    expect(parseSession(saved)).toBeNull();
  });
});
