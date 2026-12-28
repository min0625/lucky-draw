/**
 * Lucky Draw - 抽獎工具
 * 純前端實作，所有資料僅存於瀏覽器本地
 */

import { launchConfetti } from "./confetti";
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
  uniqueNames,
} from "./draw";
import { createRollDelays, createRollNames } from "./reveal";

// ===== 常數定義 =====
const STORAGE_KEY = "luckyDrawHistory";
const SESSION_KEY = "luckyDrawSession"; // 名單與已抽中者，供重新整理後還原
const MAX_HISTORY = 50;
const SINGLE_REVEAL_LIMIT = 3; // 幾人以內逐一揭曉
const SUSPENSE_DURATION = 500; // 停在得獎者後，揭曉前的停頓（毫秒）
const CELEBRATION_DURATION = 1000; // 揭曉後到下一步的停留時間（毫秒）
const RESULT_SETTLE_DURATION = 300; // 結果顯示完到解除鎖定的時間（毫秒）
const SKIP_GUARD_DURATION = 500; // 按下抽獎後多久才能略過動畫（毫秒）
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
  skipHint: HTMLElement;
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
  isSkipping: boolean;
  drawStartedAt: number;
  finishWait: (() => void) | null;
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
  skipHint: document.getElementById("skip-hint") as HTMLElement,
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
  isSkipping: false,
  drawStartedAt: 0,
  finishWait: null,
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
  document.addEventListener("click", handleSkipClick);
  document.addEventListener("keydown", handleSkipKey);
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
  elements.skipHint.hidden = !isDrawing;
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
  performDraw({
    candidates,
    count: drawCount,
    allowDuplicate,
    title: elements.drawTitleInput.value.trim(),
  });
}

// ===== 執行抽獎 =====
async function performDraw(request: DrawRequest): Promise<void> {
  const { candidates, count, allowDuplicate, title } = request;

  state.isSkipping = false;
  state.drawStartedAt = performance.now();
  setDrawing(true);
  elements.resultActions.classList.remove("show");

  // 先抽出得獎者並立即儲存，中途重新整理也不會遺失；動畫只負責呈現
  const winners = drawWinners(candidates, count, allowDuplicate);
  if (!allowDuplicate) {
    state.drawnParticipants.push(...winners.map((name) => ({ name, title })));
    saveSession();
  }
  saveToHistory(winners, title);

  showResultTitle(title);
  try {
    await revealWinners(winners, request);
  } finally {
    finishDraw();
  }
}

// ===== 結束抽獎 =====
function finishDraw(): void {
  elements.copyBtn.hidden = false;
  elements.resultActions.classList.add("show");
  setDrawing(false);
  // 等結果全部顯示完才更新，避免提前洩漏中獎者
  updateParticipantCount();
  renderDrawnList();
  renderHistory();
}

// ===== 可略過的等待 =====
function wait(duration: number): Promise<void> {
  if (state.isSkipping) return Promise.resolve();

  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timeoutId);
      state.finishWait = null;
      resolve();
    };
    const timeoutId = setTimeout(finish, duration);
    state.finishWait = finish;
  });
}

// ===== 略過動畫 =====
function skipReveal(): void {
  // 剛按下抽獎時不處理，避免連點兩下就誤觸略過
  const elapsed = performance.now() - state.drawStartedAt;
  if (!state.isDrawing || elapsed < SKIP_GUARD_DURATION) return;

  state.isSkipping = true;
  state.finishWait?.();
}

// 點擊按鈕、輸入框或確認視窗時維持原本的功能，不當作略過
function handleSkipClick(event: MouseEvent): void {
  const target = event.target as Element | null;
  const controls = "a, button, dialog, input, label, summary, textarea";
  if (target?.closest(controls)) return;
  skipReveal();
}

function handleSkipKey(event: KeyboardEvent): void {
  const target = event.target as Element | null;
  if (event.key !== "Escape" || target?.closest("dialog")) return;
  skipReveal();
}

// ===== 揭曉得獎者 =====
async function revealWinners(
  winners: string[],
  { candidates, allowDuplicate }: DrawRequest
): Promise<void> {
  if (prefersReducedMotion()) {
    await playStaticRoll();
    playWinSound();
    await listWinners(winners, 0);
  } else if (winners.length <= SINGLE_REVEAL_LIMIT) {
    // 人數少時逐一揭曉
    for (const [index, winner] of winners.entries()) {
      if (index > 0) await wait(CELEBRATION_DURATION);
      const revealed = new Set(winners.slice(0, index));
      const remaining = allowDuplicate
        ? candidates
        : candidates.filter((name) => !revealed.has(name));
      await rollToWinner(remaining, winner, index);
    }
  } else {
    // 人數多時只滾動一次揭曉第一位，其餘快速列出
    const firstItem = await rollToWinner(candidates, winners[0], 0);
    await wait(CELEBRATION_DURATION);
    firstItem.classList.remove("featured");
    await listWinners(winners, 1);
  }

  await wait(RESULT_SETTLE_DURATION);
}

// 滾動名字並逐漸減速，停在得獎者後稍微停頓再揭曉
async function rollToWinner(
  candidates: string[],
  winner: string,
  index: number
): Promise<HTMLElement> {
  const delays =
    index === 0 ? createRollDelays(20, 10) : createRollDelays(8, 8);
  const names = createRollNames(candidates, winner, delays.length + 1);
  const stage = createRollingStage();
  if (index === 0) {
    scrollToFirstStage(stage);
  } else if (!state.isSkipping) {
    // 小螢幕上，後面幾位可能超出畫面，開始滾動前先移到看得見的位置
    scrollToElement(stage, "nearest");
  }

  for (const [i, name] of names.entries()) {
    if (state.isSkipping) break;

    // 每次換新元素，才會重新播放名字滑入的動畫
    const nameElement = document.createElement("span");
    nameElement.className = "rolling-name";
    nameElement.textContent = `🎯 ${index + 1}. ${name}`;
    stage.replaceChildren(nameElement);
    playRollingSound();
    await wait(delays[i] ?? SUSPENSE_DURATION);
  }

  const item = createResultItem(winner, index);
  item.classList.add("landed", "featured");
  stage.replaceWith(item);

  // 略過動畫時只慶祝一次
  if (!state.isSkipping || index === 0) celebrate(item);
  return item;
}

// 減少動態效果時，以靜態文字取代滾動的名字
async function playStaticRoll(): Promise<void> {
  const stage = createRollingStage();
  stage.textContent = "🎯 抽獎中...";
  scrollToFirstStage(stage);

  for (const delay of createRollDelays(30, 0)) {
    if (state.isSkipping) break;
    playRollingSound();
    await wait(delay);
  }
  stage.remove();
}

// 依序列出得獎者，人數多時縮短間隔以免等待過久
async function listWinners(winners: string[], start: number): Promise<void> {
  const itemDelay = Math.min(
    RESULT_ITEM_DELAY,
    MAX_REVEAL_DURATION / winners.length
  );
  const startTime = performance.now();
  let index = start;

  while (index < winners.length) {
    // 依經過的時間決定該顯示到第幾位，避免計時器誤差讓總時間變長
    const elapsed = performance.now() - startTime;
    const due = state.isSkipping
      ? winners.length
      : start + Math.floor(elapsed / itemDelay) + 1;

    for (; index < Math.min(due, winners.length); index++) {
      elements.resultDisplay.appendChild(
        createResultItem(winners[index], index)
      );
    }
    await wait(itemDelay);
  }
}

function celebrate(item: HTMLElement): void {
  playWinSound();
  const { left, top, width, height } = item.getBoundingClientRect();
  launchConfetti(left + width / 2, top + height / 2);
}

// ===== 結果區元素 =====
function showResultTitle(title: string): void {
  elements.resultDisplay.replaceChildren();
  if (!title) return;

  const titleElement = document.createElement("div");
  titleElement.className = "result-title";
  titleElement.textContent = `【${title}】`;
  elements.resultDisplay.appendChild(titleElement);
}

function createRollingStage(): HTMLElement {
  const stage = document.createElement("div");
  stage.className = "rolling-animation";
  elements.resultDisplay.appendChild(stage);
  return stage;
}

function createResultItem(winner: string, index: number): HTMLElement {
  const item = document.createElement("div");
  item.className = "result-item";
  item.textContent = `🎉 ${index + 1}. ${winner}`;
  return item;
}

// ===== 捲動到結果 =====
// 結果不在畫面上半部時（常見於手機），將抽獎按鈕捲到頂端，
// 讓結果緊接在下方，也能直接再抽一次；
// 畫面太矮放不下兩者時（例如手機橫向），以看得到得獎者為優先
function scrollToFirstStage(stage: HTMLElement): void {
  const buttonTop = elements.drawBtn.getBoundingClientRect().top;
  const resultTop = elements.resultDisplay.getBoundingClientRect().top;
  const stageBottom = stage.getBoundingClientRect().bottom;

  if (stageBottom - buttonTop > window.innerHeight) {
    scrollToElement(stage, "nearest");
  } else if (resultTop < 0 || resultTop > window.innerHeight / 2) {
    scrollToElement(elements.drawBtn, "start");
  }
}

function scrollToElement(
  element: HTMLElement,
  block: ScrollLogicalPosition
): void {
  const behavior = prefersReducedMotion() ? "auto" : "smooth";
  element.scrollIntoView({ behavior, block });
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
