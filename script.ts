/**
 * Lucky Draw - 抽獎工具
 * 純前端實作，所有資料僅存於瀏覽器本地
 */

import {
  type DrawnGroup,
  type DrawnParticipant,
  type DrawSession,
  drawWinners,
  excludeDrawn,
  groupByTitle,
  parseDrawCount,
  parseNames,
  parseSession,
  randomInt,
  uniqueNames,
} from "./draw";

// ===== 常數定義 =====
const STORAGE_KEY = "luckyDrawHistory";
const SESSION_KEY = "luckyDrawSession"; // 名單與已抽中者，供重新整理後還原
const MAX_HISTORY = 50;
const DRAW_ANIMATION_DURATION = 1500; // 抽獎動畫持續時間（毫秒）
const MAX_ROLLS = 30; // 名單滾動次數
const ROLL_INTERVAL = 50; // 滾動間隔（毫秒）
const RESULT_ITEM_DELAY = 200; // 結果項目顯示間隔（毫秒）
const MAX_REVEAL_DURATION = 3000; // 結果全部顯示完的時間上限（毫秒）

// ===== 型別定義 =====
interface DrawRecord {
  timestamp: string;
  title: string;
  winners: string[];
  count: number;
}

// 按下抽獎當下的設定快照，避免動畫期間的變更影響結果
interface DrawRequest {
  candidates: string[];
  count: number;
  allowDuplicate: boolean;
  title: string;
}

interface Elements {
  participantsInput: HTMLTextAreaElement;
  participantCount: HTMLElement;
  remainingInfo: HTMLElement;
  duplicateInfo: HTMLElement;
  drawTitleInput: HTMLInputElement;
  drawCountInput: HTMLInputElement;
  allowDuplicateCheckbox: HTMLInputElement;
  enableSoundCheckbox: HTMLInputElement;
  drawBtn: HTMLButtonElement;
  clearBtn: HTMLButtonElement;
  resetBtn: HTMLButtonElement;
  copyBtn: HTMLButtonElement;
  clearHistoryBtn: HTMLButtonElement;
  resultDisplay: HTMLElement;
  resultActions: HTMLElement;
  drawnSection: HTMLElement;
  drawnCount: HTMLElement;
  drawnList: HTMLElement;
  historyList: HTMLElement;
  historySection: HTMLElement;
}

interface AppState {
  participants: string[];
  drawnParticipants: DrawnParticipant[];
  history: DrawRecord[];
  isDrawing: boolean;
  activeTimeouts: ReturnType<typeof setTimeout>[];
  activeIntervals: ReturnType<typeof setInterval>[];
}

// ===== DOM 元素 =====
const elements: Elements = {
  participantsInput: document.getElementById(
    "participants"
  ) as HTMLTextAreaElement,
  participantCount: document.getElementById("count") as HTMLElement,
  remainingInfo: document.getElementById("remaining-info") as HTMLElement,
  duplicateInfo: document.getElementById("duplicate-info") as HTMLElement,
  drawTitleInput: document.getElementById("draw-title") as HTMLInputElement,
  drawCountInput: document.getElementById("draw-count") as HTMLInputElement,
  allowDuplicateCheckbox: document.getElementById(
    "allow-duplicate"
  ) as HTMLInputElement,
  enableSoundCheckbox: document.getElementById(
    "enable-sound"
  ) as HTMLInputElement,
  drawBtn: document.getElementById("draw-btn") as HTMLButtonElement,
  clearBtn: document.getElementById("clear-btn") as HTMLButtonElement,
  resetBtn: document.getElementById("reset-btn") as HTMLButtonElement,
  copyBtn: document.getElementById("copy-btn") as HTMLButtonElement,
  clearHistoryBtn: document.getElementById(
    "clear-history-btn"
  ) as HTMLButtonElement,
  resultDisplay: document.getElementById("result-display") as HTMLElement,
  resultActions: document.getElementById("result-actions") as HTMLElement,
  drawnSection: document.getElementById("drawn-section") as HTMLElement,
  drawnCount: document.getElementById("drawn-count") as HTMLElement,
  drawnList: document.getElementById("drawn-list") as HTMLElement,
  historyList: document.getElementById("history-list") as HTMLElement,
  historySection: document.getElementById("history-section") as HTMLElement,
};

// ===== 狀態管理 =====
const state: AppState = {
  participants: [],
  drawnParticipants: [],
  history: [],
  isDrawing: false,
  activeTimeouts: [],
  activeIntervals: [],
};

// ===== 音效管理 =====
let audioContext: AudioContext | null = null;

function initAudioContext(): AudioContext {
  if (!audioContext) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextClass) throw new Error("AudioContext not supported");
    audioContext = new AudioContextClass();
  }
  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
  return audioContext;
}

function playSound(
  frequency: number,
  duration: number,
  type: OscillatorType = "sine"
): void {
  if (!elements.enableSoundCheckbox?.checked) return;

  try {
    const ctx = initAudioContext();
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.frequency.value = frequency;
    oscillator.type = type;

    gainNode.gain.setValueAtTime(0.3, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(
      0.01,
      ctx.currentTime + duration
    );

    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + duration);
  } catch (err) {
    console.error("Failed to play sound:", err);
  }
}

function playRollingSound(): void {
  playSound(400, 0.05, "square");
}

function playWinSound(): void {
  playSound(800, 0.3, "sine");
  setTimeout(() => playSound(1000, 0.3, "sine"), 100);
  setTimeout(() => playSound(1200, 0.4, "sine"), 200);
}

// ===== 通知提示 =====
let notificationHideTimeout: ReturnType<typeof setTimeout> | null = null;

function showNotification(message: string): void {
  const notification = document.getElementById("notification") as HTMLElement;
  notification.textContent = message;
  notification.classList.add("show");

  if (notificationHideTimeout !== null) {
    clearTimeout(notificationHideTimeout);
  }

  notificationHideTimeout = setTimeout(() => {
    notification.classList.remove("show");
    notificationHideTimeout = null;
  }, 3000);
}

// ===== 確認對話框 =====
function showConfirm(message: string, onConfirm: () => void): void {
  const dialog = document.getElementById("confirm-modal") as HTMLDialogElement;
  const messageEl = document.getElementById("confirm-message") as HTMLElement;

  messageEl.textContent = message;
  // 按 Esc 關閉時不會更新 returnValue，需先清除上一次的結果以免誤判為確定
  dialog.returnValue = "";
  dialog.addEventListener(
    "close",
    () => {
      if (dialog.returnValue === "ok") onConfirm();
    },
    { once: true }
  );
  dialog.showModal();
}

// ===== 初始化 =====
function init(): void {
  loadHistory();
  // 部分瀏覽器重新整理後會保留表單的 disabled 狀態，需明確還原
  setDrawing(false);
  restoreSession();
  updateParticipantCount();
  renderDrawnList();
  renderHistory();
  attachEventListeners();
  updateCopyrightYear();
}

// ===== 事件監聽 =====
function attachEventListeners(): void {
  elements.participantsInput.addEventListener("input", () => {
    updateParticipantCount();
    saveSession();
  });
  elements.drawBtn.addEventListener("click", handleDraw);
  elements.clearBtn.addEventListener("click", handleClear);
  elements.resetBtn.addEventListener("click", handleReset);
  elements.copyBtn.addEventListener("click", handleCopy);
  elements.clearHistoryBtn.addEventListener("click", handleClearHistory);
  elements.drawCountInput.addEventListener("input", validateDrawCount);
  // 離開欄位時補上實際會使用的數字（例如留空或輸入小數）
  elements.drawCountInput.addEventListener("change", () => {
    elements.drawCountInput.value = String(
      parseDrawCount(elements.drawCountInput.value)
    );
  });
  elements.allowDuplicateCheckbox.addEventListener("change", () => {
    updateParticipantCount();
    validateDrawCount();
  });
}

// ===== 更新參與人數 =====
function updateParticipantCount(): void {
  const names = parseNames(elements.participantsInput.value);
  const participants = uniqueNames(names);
  state.participants = participants;
  elements.participantCount.textContent = String(participants.length);

  // 有人已抽中而不會再被抽到時，顯示剩餘人數
  const remaining = excludeDrawn(participants, getDrawnNames()).length;
  const showRemaining =
    !elements.allowDuplicateCheckbox.checked && remaining < participants.length;
  elements.remainingInfo.textContent = showRemaining
    ? `（剩餘可抽 ${remaining} 人）`
    : "";

  const duplicateCount = names.length - participants.length;
  elements.duplicateInfo.textContent =
    duplicateCount > 0
      ? `已移除 ${duplicateCount} 筆重複。若是同名的不同人，請加註區分，例如「王小明（業務部）」。`
      : "";

  updateDrawButton();
}

// ===== 更新抽獎按鈕 =====
// 抽取人數是否足夠由 handleDraw 檢查並提示原因，不在此停用按鈕
function updateDrawButton(): void {
  elements.drawBtn.disabled =
    state.isDrawing || state.participants.length === 0;
  elements.drawBtn.textContent = state.isDrawing
    ? "🎲 抽獎中..."
    : "🎲 開始抽獎";
}

// ===== 切換抽獎中狀態 =====
// 從按下抽獎到結果全部顯示完為止，鎖定會影響抽獎的輸入
function setDrawing(isDrawing: boolean): void {
  state.isDrawing = isDrawing;
  elements.participantsInput.disabled = isDrawing;
  elements.clearBtn.disabled = isDrawing;
  elements.drawTitleInput.disabled = isDrawing;
  elements.drawCountInput.disabled = isDrawing;
  elements.allowDuplicateCheckbox.disabled = isDrawing;
  updateDrawButton();
}

// ===== 取得已抽中者的名字 =====
function getDrawnNames(): string[] {
  return state.drawnParticipants.map((drawn) => drawn.name);
}

// ===== 驗證抽取人數 =====
function validateDrawCount(): void {
  const drawCount = Number.parseInt(elements.drawCountInput.value, 10);
  const maxCount = state.participants.length;
  const allowDuplicate = elements.allowDuplicateCheckbox.checked;

  if (drawCount < 1) {
    elements.drawCountInput.value = "1";
    return;
  }

  if (!allowDuplicate && maxCount > 0 && drawCount > maxCount) {
    elements.drawCountInput.value = String(maxCount);
  }
}

// ===== 開始抽獎 =====
function handleDraw(): void {
  if (state.isDrawing) return;

  const drawCount = parseDrawCount(elements.drawCountInput.value);
  const allowDuplicate = elements.allowDuplicateCheckbox.checked;

  if (state.participants.length === 0) {
    showNotification("請先輸入參與者名單");
    return;
  }

  const candidates = allowDuplicate
    ? [...state.participants]
    : excludeDrawn(state.participants, getDrawnNames());

  if (!allowDuplicate) {
    if (candidates.length === 0) {
      showNotification("所有參與者都已抽中！");
      return;
    }
    if (drawCount > candidates.length) {
      showNotification(
        `抽取人數（${drawCount}）不能超過剩餘可抽人數（${candidates.length}）`
      );
      return;
    }
  }

  // 執行抽獎動畫
  performDrawAnimation({
    candidates,
    count: drawCount,
    allowDuplicate,
    title: elements.drawTitleInput.value.trim(),
  });
}

// ===== 清除動畫計時器 =====
function clearAnimationTimers(): void {
  // 清除所有待執行的 timeout
  for (const timeoutId of state.activeTimeouts) {
    clearTimeout(timeoutId);
  }
  state.activeTimeouts = [];

  // 清除所有執行中的 interval
  for (const intervalId of state.activeIntervals) {
    clearInterval(intervalId);
  }
  state.activeIntervals = [];
}

// ===== 抽獎動畫 =====
function performDrawAnimation(request: DrawRequest): void {
  // 清除之前的動畫計時器
  clearAnimationTimers();

  setDrawing(true);
  elements.resultActions.classList.remove("show");

  // 顯示滾動動畫
  showRollingAnimation(request.candidates);
  scrollToResult();

  // 在動畫結束後顯示結果
  const timeoutId = setTimeout(() => {
    // 執行抽獎
    const winners = drawWinners(
      request.candidates,
      request.count,
      request.allowDuplicate
    );

    // 顯示結果（全部顯示完後才解除鎖定）
    displayResults(winners, request.title);

    // 儲存記錄
    saveToHistory(winners, request.title);

    // 首次抽獎前頁面較短，可能捲不到定位；結果出現後再對齊一次
    scrollToResult();

    // 更新已抽中名單
    if (!request.allowDuplicate) {
      const { title } = request;
      state.drawnParticipants.push(...winners.map((name) => ({ name, title })));
      updateParticipantCount();
      saveSession();
    }
  }, DRAW_ANIMATION_DURATION);

  state.activeTimeouts.push(timeoutId);
}

// ===== 顯示滾動動畫 =====
function showRollingAnimation(candidates: string[]): void {
  // 使用者偏好減少動態效果時，以靜態文字取代快速切換的名字
  const reduceMotion = prefersReducedMotion();

  elements.resultDisplay.innerHTML = '<div class="rolling-animation"></div>';
  const rollingElement = elements.resultDisplay.querySelector(
    ".rolling-animation"
  ) as HTMLElement;

  if (reduceMotion) {
    rollingElement.textContent = "🎯 抽獎中...";
  }

  let counter = 0;
  const interval = setInterval(() => {
    if (!reduceMotion) {
      const randomName = candidates[randomInt(candidates.length)];
      rollingElement.textContent = `🎯 ${randomName}`;
    }

    // 播放滾動音效
    playRollingSound();

    counter++;
    if (counter >= MAX_ROLLS) {
      clearInterval(interval);
      // 從追蹤清單移除
      const index = state.activeIntervals.indexOf(interval);
      if (index > -1) {
        state.activeIntervals.splice(index, 1);
      }
    }
  }, ROLL_INTERVAL);

  state.activeIntervals.push(interval);
}

// ===== 捲動到結果 =====
// 結果不在畫面上半部時（常見於手機），將抽獎按鈕捲到頂端，
// 讓結果緊接在下方，也能直接再抽一次
function scrollToResult(): void {
  const { top } = elements.resultDisplay.getBoundingClientRect();
  if (top >= 0 && top <= window.innerHeight / 2) return;

  elements.drawBtn.scrollIntoView({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    block: "start",
  });
}

// ===== 顯示結果 =====
function displayResults(winners: string[], drawTitle: string): void {
  if (winners.length === 0) {
    elements.resultDisplay.innerHTML = '<p class="empty-state">抽獎失敗</p>';
    setDrawing(false);
    return;
  }

  elements.resultDisplay.innerHTML = "";

  // 播放勝利音效
  playWinSound();

  // 如果有標題，先顯示標題
  if (drawTitle) {
    const titleElement = document.createElement("div");
    titleElement.className = "result-title";
    titleElement.innerHTML = `【${escapeHtml(drawTitle)}】`;
    elements.resultDisplay.appendChild(titleElement);
  }

  // 使用階梯式動畫顯示每個結果，人數多時縮短間隔以免等待過久
  const itemDelay = Math.min(
    RESULT_ITEM_DELAY,
    MAX_REVEAL_DURATION / winners.length
  );
  winners.forEach((winner, index) => {
    const timeoutId = setTimeout(() => {
      const resultItem = document.createElement("div");
      resultItem.className = "result-item";
      resultItem.innerHTML = `🎉 ${index + 1}. ${escapeHtml(winner)}`;
      elements.resultDisplay.appendChild(resultItem);

      // 在最後一個項目顯示後顯示操作按鈕並解除鎖定
      if (index === winners.length - 1) {
        const buttonTimeoutId = setTimeout(() => {
          elements.copyBtn.hidden = false;
          elements.resultActions.classList.add("show");
          setDrawing(false);
          // 等結果全部顯示完才更新，避免提前洩漏中獎者
          renderDrawnList();
          renderHistory();
          // 從追蹤清單移除
          const idx = state.activeTimeouts.indexOf(buttonTimeoutId);
          if (idx > -1) {
            state.activeTimeouts.splice(idx, 1);
          }
        }, 300);
        state.activeTimeouts.push(buttonTimeoutId);
      }

      // 從追蹤清單移除
      const idx = state.activeTimeouts.indexOf(timeoutId);
      if (idx > -1) {
        state.activeTimeouts.splice(idx, 1);
      }
    }, index * itemDelay);

    state.activeTimeouts.push(timeoutId);
  });
}

// ===== 渲染已抽中名單 =====
// 依獎品分組列出不會再被抽到的人，沒有人時隱藏
function renderDrawnList(): void {
  const groups = groupByTitle(state.drawnParticipants);
  // 全部都沒填獎品時，不需要顯示分組標題
  const showTitles = groups.some((group) => group.title !== "");

  elements.drawnList.replaceChildren(
    ...groups.flatMap((group) => {
      const list = createDrawnGroupList(group);
      return showTitles ? [createDrawnGroupTitle(group), list] : [list];
    })
  );
  elements.drawnCount.textContent = String(state.drawnParticipants.length);
  elements.drawnSection.hidden = state.drawnParticipants.length === 0;
}

function createDrawnGroupTitle({ title, names }: DrawnGroup): HTMLElement {
  const heading = document.createElement("h3");
  heading.textContent = `${title || "未填獎品"}（${names.length} 人）`;
  return heading;
}

function createDrawnGroupList({ names }: DrawnGroup): HTMLElement {
  const list = document.createElement("ol");
  for (const name of names) {
    const item = document.createElement("li");
    item.textContent = name;
    list.appendChild(item);
  }
  return list;
}

// ===== 清空名單 =====
function handleClear(): void {
  const isEmpty = elements.participantsInput.value.trim() === "";
  if (isEmpty && state.drawnParticipants.length === 0) return;

  showConfirm(
    "確定要清空名單嗎？已抽中的人也會恢復為可抽（不影響抽獎記錄）。",
    () => {
      elements.participantsInput.value = "";
      state.drawnParticipants = [];
      renderDrawnList();
      updateParticipantCount();
      saveSession();

      // 畫面上若只有還原提示而沒有結果，一併清掉
      if (!elements.resultDisplay.querySelector(".result-item")) {
        showEmptyResult();
      }
    }
  );
}

// ===== 顯示尚未抽獎的狀態 =====
function showEmptyResult(): void {
  elements.resultDisplay.innerHTML = '<p class="empty-state">尚未進行抽獎</p>';
  elements.resultActions.classList.remove("show");
}

// ===== 重置抽獎 =====
function handleReset(): void {
  clearAnimationTimers();
  state.drawnParticipants = [];
  renderDrawnList();
  showEmptyResult();
  setDrawing(false);
  updateParticipantCount();
  saveSession();
}

// ===== 複製結果 =====
async function handleCopy(): Promise<void> {
  const resultItems = elements.resultDisplay.querySelectorAll(".result-item");
  if (resultItems.length === 0) return;

  const text = Array.from(resultItems)
    .map((item) => item.textContent?.trim() ?? "")
    .join("\n");

  try {
    await navigator.clipboard.writeText(text);

    // 顯示複製成功提示
    const originalText = elements.copyBtn.textContent ?? "";
    elements.copyBtn.textContent = "✓ 已複製";
    setTimeout(() => {
      elements.copyBtn.textContent = originalText;
    }, 2000);
  } catch (_err) {
    // 降級方案：提示使用者手動複製
    showNotification("無法自動複製，請手動選取結果文字複製");
  }
}

// ===== 儲存名單與已抽中者 =====
function saveSession(): void {
  const session: DrawSession = {
    participantsText: elements.participantsInput.value,
    drawnParticipants: state.drawnParticipants,
  };
  const isEmpty =
    session.participantsText.trim() === "" &&
    session.drawnParticipants.length === 0;

  try {
    if (isEmpty) {
      // 清空後不在瀏覽器留下任何名單資料
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch (err) {
    console.error("無法儲存名單:", err);
  }
}

// ===== 還原名單與已抽中者 =====
function restoreSession(): void {
  const session = loadSession();
  if (!session) return;

  elements.participantsInput.value = session.participantsText;
  state.drawnParticipants = session.drawnParticipants;

  // 有已抽中者時，需提供重置按鈕讓使用者能重新開始
  if (session.drawnParticipants.length > 0) {
    elements.resultDisplay.innerHTML =
      '<p class="empty-state">已還原上次的抽獎進度，可繼續抽獎，或按「重置」重新開始</p>';
    elements.copyBtn.hidden = true; // 尚無結果可複製
    elements.resultActions.classList.add("show");
  }
}

function loadSession(): DrawSession | null {
  try {
    return parseSession(localStorage.getItem(SESSION_KEY));
  } catch (err) {
    console.error("無法載入名單:", err);
    return null;
  }
}

// ===== 儲存到歷史記錄 =====
function saveToHistory(winners: string[], drawTitle: string): void {
  if (winners.length === 0) return;

  const record: DrawRecord = {
    timestamp: new Date().toISOString(),
    title: drawTitle,
    winners: winners,
    count: winners.length,
  };

  state.history.unshift(record);

  // 限制歷史記錄數量
  if (state.history.length > MAX_HISTORY) {
    state.history = state.history.slice(0, MAX_HISTORY);
  }

  // 儲存到 localStorage
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.history));
  } catch (err) {
    console.error("無法儲存歷史記錄:", err);
  }

  renderHistory();
}

// ===== 載入歷史記錄 =====
function loadHistory(): void {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        state.history = parsed.filter(
          (r): r is DrawRecord =>
            typeof r === "object" &&
            r !== null &&
            typeof (r as DrawRecord).timestamp === "string" &&
            typeof (r as DrawRecord).title === "string" &&
            Array.isArray((r as DrawRecord).winners) &&
            (r as DrawRecord).winners.every(
              (w: unknown) => typeof w === "string"
            ) &&
            typeof (r as DrawRecord).count === "number"
        );
      }
    }
  } catch (err) {
    console.error("無法載入歷史記錄:", err);
    state.history = [];
  }
}

// ===== 渲染歷史記錄 =====
function renderHistory(): void {
  if (state.history.length === 0) {
    elements.historyList.innerHTML = '<p class="empty-state">暫無抽獎記錄</p>';
    elements.historySection.classList.add("hidden");
    return;
  }

  elements.historySection.classList.remove("hidden");
  elements.historyList.innerHTML = state.history
    .map((record, index) => {
      const date = new Date(record.timestamp);
      const timeStr = formatDateTime(date);
      // 最新一筆在結果全部顯示完之前先不列出，避免提前洩漏中獎者
      const isRevealing = state.isDrawing && index === 0;
      const winnersStr = isRevealing
        ? "結果顯示中..."
        : record.winners.map((w) => escapeHtml(w)).join("、");
      const titleStr = record.title ? `【${escapeHtml(record.title)}】` : "";

      return `
                <div class="history-item">
                    <div class="history-time">${timeStr}</div>
                    <div class="history-winners">${titleStr}${winnersStr}</div>
                </div>
            `;
    })
    .join("");
}

// ===== 清除歷史記錄 =====
function handleClearHistory(): void {
  if (state.history.length === 0) return;

  showConfirm("確定要清除所有抽獎記錄嗎？", () => {
    state.history = [];
    localStorage.removeItem(STORAGE_KEY);
    renderHistory();
  });
}

// ===== 工具函式 =====
function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function formatDateTime(date: Date): string {
  return date.toLocaleString("zh-TW", { hour12: false });
}

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// ===== 動態更新版權年份 =====
function updateCopyrightYear(): void {
  const el = document.getElementById("copyright-year");
  if (el) {
    const currentYear = new Date().getFullYear();
    el.innerHTML = `&copy; 2024${currentYear > 2024 ? `\u2013${currentYear}` : ""} Lucky Draw. 保留所有權利。`;
  }
}

// ===== 啟動應用程式 =====
document.addEventListener("DOMContentLoaded", init);
