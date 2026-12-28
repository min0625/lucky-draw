/**
 * 抽獎動畫的節奏與滾動內容
 * 得獎者在動畫開始前就已抽出，這裡只決定如何呈現，不影響中獎機率
 */

import { randomInt } from "./draw";

const FAST_INTERVAL = 50; // 快速滾動時，每個名字停留的時間（毫秒）
const SLOWDOWN_RATE = 1.25; // 減速時，每次停留時間增加的倍率

// 先快速滾動，再逐次放慢；回傳每個名字停留的時間（毫秒）
export function createRollDelays(
  fastRolls: number,
  slowRolls: number
): number[] {
  const fast = Array.from({ length: fastRolls }, () => FAST_INTERVAL);
  const slow = Array.from({ length: slowRolls }, (_, i) =>
    Math.round(FAST_INTERVAL * SLOWDOWN_RATE ** (i + 1))
  );
  return [...fast, ...slow];
}

// 產生依序滾過的名字，最後停在得獎者；相鄰的名字不重複，才看得出有在切換
export function createRollNames(
  candidates: string[],
  winner: string,
  count: number
): string[] {
  const names = [winner];
  while (names.length < count) {
    const index = randomInt(candidates.length);
    const next = names[names.length - 1];
    names.push(
      candidates[index] === next
        ? candidates[(index + 1) % candidates.length]
        : candidates[index]
    );
  }
  // 從得獎者往回產生，最後反轉成播放順序
  return names.reverse();
}
