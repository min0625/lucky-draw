/**
 * 抽獎與名單的核心邏輯
 * 不依賴 DOM 與瀏覽器儲存空間，可用 bun test 直接測試
 */

export interface DrawSession {
  participantsText: string;
  drawnParticipants: string[];
}

// ===== 名單 =====
// 將輸入文字拆成名字（每行一個），去除前後空白與空行，但保留重複
export function parseNames(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

// 去除重複的名字，保留第一次出現的順序
export function uniqueNames(names: string[]): string[] {
  return [...new Set(names)];
}

// 排除已抽中的參與者
export function excludeDrawn(
  participants: string[],
  drawn: string[]
): string[] {
  const drawnSet = new Set(drawn);
  return participants.filter((p) => !drawnSet.has(p));
}

// ===== 抽取人數 =====
// 取得實際會使用的抽取人數，無效或小於 1 時視為 1
export function parseDrawCount(value: string): number {
  return Math.max(1, Number.parseInt(value, 10) || 1);
}

// ===== 抽獎 =====
// 以加密等級亂數取得 0 到 max - 1 的整數，每個數字的機率相同
export function randomInt(max: number): number {
  // 直接取餘數會讓較小的數字機率略高，因此捨棄超出整數倍範圍的值並重抽
  const limit = Math.floor(2 ** 32 / max) * max;
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}

// 從候選人中抽出中獎者；不允許重複時，最多抽到候選人用完為止
export function drawWinners(
  candidates: string[],
  count: number,
  allowDuplicate: boolean
): string[] {
  const pool = [...candidates];
  const winners: string[] = [];

  while (winners.length < count && pool.length > 0) {
    const index = randomInt(pool.length);
    winners.push(pool[index]);

    if (!allowDuplicate) {
      pool.splice(index, 1);
    }
  }

  return winners;
}

// ===== 儲存的進度 =====
// 解析儲存的名單與已抽中者，內容損毀或格式不符時回傳 null
export function parseSession(saved: string | null): DrawSession | null {
  if (!saved) return null;

  let parsed: Partial<DrawSession> | null;
  try {
    parsed = JSON.parse(saved);
  } catch {
    return null;
  }

  if (
    typeof parsed?.participantsText !== "string" ||
    !Array.isArray(parsed.drawnParticipants) ||
    !parsed.drawnParticipants.every((p: unknown) => typeof p === "string")
  ) {
    return null;
  }
  return {
    participantsText: parsed.participantsText,
    drawnParticipants: parsed.drawnParticipants,
  };
}
