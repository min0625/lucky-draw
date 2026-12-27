// draw.ts
function parseNames(text) {
  return text.split(`
`).map((line) => line.trim()).filter((line) => line.length > 0);
}
function uniqueNames(names) {
  return [...new Set(names)];
}
function excludeDrawn(participants, drawn) {
  const drawnSet = new Set(drawn);
  return participants.filter((p) => !drawnSet.has(p));
}
function groupByTitle(drawn) {
  const groups = new Map;
  for (const { name, title } of drawn) {
    const names = groups.get(title);
    if (names) {
      names.push(name);
    } else {
      groups.set(title, [name]);
    }
  }
  return [...groups].map(([title, names]) => ({ title, names }));
}
function parseDrawCount(value) {
  return Math.max(1, Number.parseInt(value, 10) || 1);
}
function randomInt(max) {
  const limit = Math.floor(2 ** 32 / max) * max;
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}
function drawWinners(candidates, count, allowDuplicate) {
  const pool = [...candidates];
  const winners = [];
  while (winners.length < count && pool.length > 0) {
    const index = randomInt(pool.length);
    winners.push(pool[index]);
    if (!allowDuplicate) {
      pool.splice(index, 1);
    }
  }
  return winners;
}
function parseDrawnParticipant(value) {
  if (typeof value === "string")
    return { name: value, title: "" };
  const { name, title } = value ?? {};
  if (typeof name !== "string" || typeof title !== "string")
    return null;
  return { name, title };
}
function parseSession(saved) {
  if (!saved)
    return null;
  let parsed;
  try {
    parsed = JSON.parse(saved);
  } catch {
    return null;
  }
  if (typeof parsed?.participantsText !== "string" || !Array.isArray(parsed.drawnParticipants)) {
    return null;
  }
  const drawnParticipants = [];
  for (const value of parsed.drawnParticipants) {
    const drawn = parseDrawnParticipant(value);
    if (!drawn)
      return null;
    drawnParticipants.push(drawn);
  }
  return { participantsText: parsed.participantsText, drawnParticipants };
}

// script.ts
var STORAGE_KEY = "luckyDrawHistory";
var SESSION_KEY = "luckyDrawSession";
var MAX_HISTORY = 50;
var DRAW_ANIMATION_DURATION = 1500;
var MAX_ROLLS = 30;
var ROLL_INTERVAL = 50;
var RESULT_ITEM_DELAY = 200;
var MAX_REVEAL_DURATION = 3000;
var elements = {
  participantsInput: document.getElementById("participants"),
  participantCount: document.getElementById("count"),
  remainingInfo: document.getElementById("remaining-info"),
  duplicateInfo: document.getElementById("duplicate-info"),
  drawTitleInput: document.getElementById("draw-title"),
  drawCountInput: document.getElementById("draw-count"),
  allowDuplicateCheckbox: document.getElementById("allow-duplicate"),
  enableSoundCheckbox: document.getElementById("enable-sound"),
  drawBtn: document.getElementById("draw-btn"),
  clearBtn: document.getElementById("clear-btn"),
  resetBtn: document.getElementById("reset-btn"),
  copyBtn: document.getElementById("copy-btn"),
  clearHistoryBtn: document.getElementById("clear-history-btn"),
  resultDisplay: document.getElementById("result-display"),
  resultActions: document.getElementById("result-actions"),
  drawnSection: document.getElementById("drawn-section"),
  drawnCount: document.getElementById("drawn-count"),
  drawnList: document.getElementById("drawn-list"),
  historyList: document.getElementById("history-list"),
  historySection: document.getElementById("history-section")
};
var state = {
  participants: [],
  drawnParticipants: [],
  history: [],
  isDrawing: false,
  activeTimeouts: [],
  activeIntervals: []
};
var audioContext = null;
function initAudioContext() {
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass)
      throw new Error("AudioContext not supported");
    audioContext = new AudioContextClass;
  }
  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
  return audioContext;
}
function playSound(frequency, duration, type = "sine") {
  if (!elements.enableSoundCheckbox?.checked)
    return;
  try {
    const ctx = initAudioContext();
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();
    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);
    oscillator.frequency.value = frequency;
    oscillator.type = type;
    gainNode.gain.setValueAtTime(0.3, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);
    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + duration);
  } catch (err) {
    console.error("Failed to play sound:", err);
  }
}
function playRollingSound() {
  playSound(400, 0.05, "square");
}
function playWinSound() {
  playSound(800, 0.3, "sine");
  setTimeout(() => playSound(1000, 0.3, "sine"), 100);
  setTimeout(() => playSound(1200, 0.4, "sine"), 200);
}
var notificationHideTimeout = null;
function showNotification(message) {
  const notification = document.getElementById("notification");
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
function showConfirm(message, onConfirm) {
  const dialog = document.getElementById("confirm-modal");
  const messageEl = document.getElementById("confirm-message");
  messageEl.textContent = message;
  dialog.returnValue = "";
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "ok")
      onConfirm();
  }, { once: true });
  dialog.showModal();
}
function init() {
  loadHistory();
  setDrawing(false);
  restoreSession();
  updateParticipantCount();
  renderDrawnList();
  renderHistory();
  attachEventListeners();
  updateCopyrightYear();
}
function attachEventListeners() {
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
  elements.drawCountInput.addEventListener("change", () => {
    elements.drawCountInput.value = String(parseDrawCount(elements.drawCountInput.value));
  });
  elements.allowDuplicateCheckbox.addEventListener("change", () => {
    updateParticipantCount();
    validateDrawCount();
  });
}
function updateParticipantCount() {
  const names = parseNames(elements.participantsInput.value);
  const participants = uniqueNames(names);
  state.participants = participants;
  elements.participantCount.textContent = String(participants.length);
  const remaining = excludeDrawn(participants, getDrawnNames()).length;
  const showRemaining = !elements.allowDuplicateCheckbox.checked && remaining < participants.length;
  elements.remainingInfo.textContent = showRemaining ? `（剩餘可抽 ${remaining} 人）` : "";
  const duplicateCount = names.length - participants.length;
  elements.duplicateInfo.textContent = duplicateCount > 0 ? `已移除 ${duplicateCount} 筆重複。若是同名的不同人，請加註區分，例如「王小明（業務部）」。` : "";
  updateDrawButton();
}
function updateDrawButton() {
  elements.drawBtn.disabled = state.isDrawing || state.participants.length === 0;
  elements.drawBtn.textContent = state.isDrawing ? "\uD83C\uDFB2 抽獎中..." : "\uD83C\uDFB2 開始抽獎";
}
function setDrawing(isDrawing) {
  state.isDrawing = isDrawing;
  elements.participantsInput.disabled = isDrawing;
  elements.clearBtn.disabled = isDrawing;
  elements.drawTitleInput.disabled = isDrawing;
  elements.drawCountInput.disabled = isDrawing;
  elements.allowDuplicateCheckbox.disabled = isDrawing;
  updateDrawButton();
}
function getDrawnNames() {
  return state.drawnParticipants.map((drawn) => drawn.name);
}
function validateDrawCount() {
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
function handleDraw() {
  if (state.isDrawing)
    return;
  const drawCount = parseDrawCount(elements.drawCountInput.value);
  const allowDuplicate = elements.allowDuplicateCheckbox.checked;
  if (state.participants.length === 0) {
    showNotification("請先輸入參與者名單");
    return;
  }
  const candidates = allowDuplicate ? [...state.participants] : excludeDrawn(state.participants, getDrawnNames());
  if (!allowDuplicate) {
    if (candidates.length === 0) {
      showNotification("所有參與者都已抽中！");
      return;
    }
    if (drawCount > candidates.length) {
      showNotification(`抽取人數（${drawCount}）不能超過剩餘可抽人數（${candidates.length}）`);
      return;
    }
  }
  performDrawAnimation({
    candidates,
    count: drawCount,
    allowDuplicate,
    title: elements.drawTitleInput.value.trim()
  });
}
function clearAnimationTimers() {
  for (const timeoutId of state.activeTimeouts) {
    clearTimeout(timeoutId);
  }
  state.activeTimeouts = [];
  for (const intervalId of state.activeIntervals) {
    clearInterval(intervalId);
  }
  state.activeIntervals = [];
}
function performDrawAnimation(request) {
  clearAnimationTimers();
  setDrawing(true);
  elements.resultActions.classList.remove("show");
  showRollingAnimation(request.candidates);
  scrollToResult();
  const timeoutId = setTimeout(() => {
    const winners = drawWinners(request.candidates, request.count, request.allowDuplicate);
    displayResults(winners, request.title);
    saveToHistory(winners, request.title);
    scrollToResult();
    if (!request.allowDuplicate) {
      const { title } = request;
      state.drawnParticipants.push(...winners.map((name) => ({ name, title })));
      updateParticipantCount();
      saveSession();
    }
  }, DRAW_ANIMATION_DURATION);
  state.activeTimeouts.push(timeoutId);
}
function showRollingAnimation(candidates) {
  const reduceMotion = prefersReducedMotion();
  elements.resultDisplay.innerHTML = '<div class="rolling-animation"></div>';
  const rollingElement = elements.resultDisplay.querySelector(".rolling-animation");
  if (reduceMotion) {
    rollingElement.textContent = "\uD83C\uDFAF 抽獎中...";
  }
  let counter = 0;
  const interval = setInterval(() => {
    if (!reduceMotion) {
      const randomName = candidates[randomInt(candidates.length)];
      rollingElement.textContent = `\uD83C\uDFAF ${randomName}`;
    }
    playRollingSound();
    counter++;
    if (counter >= MAX_ROLLS) {
      clearInterval(interval);
      const index = state.activeIntervals.indexOf(interval);
      if (index > -1) {
        state.activeIntervals.splice(index, 1);
      }
    }
  }, ROLL_INTERVAL);
  state.activeIntervals.push(interval);
}
function scrollToResult() {
  const { top } = elements.resultDisplay.getBoundingClientRect();
  if (top >= 0 && top <= window.innerHeight / 2)
    return;
  elements.drawBtn.scrollIntoView({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    block: "start"
  });
}
function displayResults(winners, drawTitle) {
  if (winners.length === 0) {
    elements.resultDisplay.innerHTML = '<p class="empty-state">抽獎失敗</p>';
    setDrawing(false);
    return;
  }
  elements.resultDisplay.innerHTML = "";
  playWinSound();
  if (drawTitle) {
    const titleElement = document.createElement("div");
    titleElement.className = "result-title";
    titleElement.innerHTML = `【${escapeHtml(drawTitle)}】`;
    elements.resultDisplay.appendChild(titleElement);
  }
  const itemDelay = Math.min(RESULT_ITEM_DELAY, MAX_REVEAL_DURATION / winners.length);
  winners.forEach((winner, index) => {
    const timeoutId = setTimeout(() => {
      const resultItem = document.createElement("div");
      resultItem.className = "result-item";
      resultItem.innerHTML = `\uD83C\uDF89 ${index + 1}. ${escapeHtml(winner)}`;
      elements.resultDisplay.appendChild(resultItem);
      if (index === winners.length - 1) {
        const buttonTimeoutId = setTimeout(() => {
          elements.copyBtn.hidden = false;
          elements.resultActions.classList.add("show");
          setDrawing(false);
          renderDrawnList();
          renderHistory();
          const idx = state.activeTimeouts.indexOf(buttonTimeoutId);
          if (idx > -1) {
            state.activeTimeouts.splice(idx, 1);
          }
        }, 300);
        state.activeTimeouts.push(buttonTimeoutId);
      }
      const idx = state.activeTimeouts.indexOf(timeoutId);
      if (idx > -1) {
        state.activeTimeouts.splice(idx, 1);
      }
    }, index * itemDelay);
    state.activeTimeouts.push(timeoutId);
  });
}
function renderDrawnList() {
  const groups = groupByTitle(state.drawnParticipants);
  const showTitles = groups.some((group) => group.title !== "");
  elements.drawnList.replaceChildren(...groups.flatMap((group) => {
    const list = createDrawnGroupList(group);
    return showTitles ? [createDrawnGroupTitle(group), list] : [list];
  }));
  elements.drawnCount.textContent = String(state.drawnParticipants.length);
  elements.drawnSection.hidden = state.drawnParticipants.length === 0;
}
function createDrawnGroupTitle({ title, names }) {
  const heading = document.createElement("h3");
  heading.textContent = `${title || "未填獎品"}（${names.length} 人）`;
  return heading;
}
function createDrawnGroupList({ names }) {
  const list = document.createElement("ol");
  for (const name of names) {
    const item = document.createElement("li");
    item.textContent = name;
    list.appendChild(item);
  }
  return list;
}
function handleClear() {
  const isEmpty = elements.participantsInput.value.trim() === "";
  if (isEmpty && state.drawnParticipants.length === 0)
    return;
  showConfirm("確定要清空名單嗎？已抽中的人也會恢復為可抽（不影響抽獎記錄）。", () => {
    elements.participantsInput.value = "";
    state.drawnParticipants = [];
    renderDrawnList();
    updateParticipantCount();
    saveSession();
    if (!elements.resultDisplay.querySelector(".result-item")) {
      showEmptyResult();
    }
  });
}
function showEmptyResult() {
  elements.resultDisplay.innerHTML = '<p class="empty-state">尚未進行抽獎</p>';
  elements.resultActions.classList.remove("show");
}
function handleReset() {
  clearAnimationTimers();
  state.drawnParticipants = [];
  renderDrawnList();
  showEmptyResult();
  setDrawing(false);
  updateParticipantCount();
  saveSession();
}
async function handleCopy() {
  const resultItems = elements.resultDisplay.querySelectorAll(".result-item");
  if (resultItems.length === 0)
    return;
  const text = Array.from(resultItems).map((item) => item.textContent?.trim() ?? "").join(`
`);
  try {
    await navigator.clipboard.writeText(text);
    const originalText = elements.copyBtn.textContent ?? "";
    elements.copyBtn.textContent = "✓ 已複製";
    setTimeout(() => {
      elements.copyBtn.textContent = originalText;
    }, 2000);
  } catch (_err) {
    showNotification("無法自動複製，請手動選取結果文字複製");
  }
}
function saveSession() {
  const session = {
    participantsText: elements.participantsInput.value,
    drawnParticipants: state.drawnParticipants
  };
  const isEmpty = session.participantsText.trim() === "" && session.drawnParticipants.length === 0;
  try {
    if (isEmpty) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch (err) {
    console.error("無法儲存名單:", err);
  }
}
function restoreSession() {
  const session = loadSession();
  if (!session)
    return;
  elements.participantsInput.value = session.participantsText;
  state.drawnParticipants = session.drawnParticipants;
  if (session.drawnParticipants.length > 0) {
    elements.resultDisplay.innerHTML = '<p class="empty-state">已還原上次的抽獎進度，可繼續抽獎，或按「重置」重新開始</p>';
    elements.copyBtn.hidden = true;
    elements.resultActions.classList.add("show");
  }
}
function loadSession() {
  try {
    return parseSession(localStorage.getItem(SESSION_KEY));
  } catch (err) {
    console.error("無法載入名單:", err);
    return null;
  }
}
function saveToHistory(winners, drawTitle) {
  if (winners.length === 0)
    return;
  const record = {
    timestamp: new Date().toISOString(),
    title: drawTitle,
    winners,
    count: winners.length
  };
  state.history.unshift(record);
  if (state.history.length > MAX_HISTORY) {
    state.history = state.history.slice(0, MAX_HISTORY);
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.history));
  } catch (err) {
    console.error("無法儲存歷史記錄:", err);
  }
  renderHistory();
}
function loadHistory() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        state.history = parsed.filter((r) => typeof r === "object" && r !== null && typeof r.timestamp === "string" && typeof r.title === "string" && Array.isArray(r.winners) && r.winners.every((w) => typeof w === "string") && typeof r.count === "number");
      }
    }
  } catch (err) {
    console.error("無法載入歷史記錄:", err);
    state.history = [];
  }
}
function renderHistory() {
  if (state.history.length === 0) {
    elements.historyList.innerHTML = '<p class="empty-state">暫無抽獎記錄</p>';
    elements.historySection.classList.add("hidden");
    return;
  }
  elements.historySection.classList.remove("hidden");
  elements.historyList.innerHTML = state.history.map((record, index) => {
    const date = new Date(record.timestamp);
    const timeStr = formatDateTime(date);
    const isRevealing = state.isDrawing && index === 0;
    const winnersStr = isRevealing ? "結果顯示中..." : record.winners.map((w) => escapeHtml(w)).join("、");
    const titleStr = record.title ? `【${escapeHtml(record.title)}】` : "";
    return `
                <div class="history-item">
                    <div class="history-time">${timeStr}</div>
                    <div class="history-winners">${titleStr}${winnersStr}</div>
                </div>
            `;
  }).join("");
}
function handleClearHistory() {
  if (state.history.length === 0)
    return;
  showConfirm("確定要清除所有抽獎記錄嗎？", () => {
    state.history = [];
    localStorage.removeItem(STORAGE_KEY);
    renderHistory();
  });
}
function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function formatDateTime(date) {
  return date.toLocaleString("zh-TW", { hour12: false });
}
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}
function updateCopyrightYear() {
  const el = document.getElementById("copyright-year");
  if (el) {
    const currentYear = new Date().getFullYear();
    el.innerHTML = `&copy; 2024${currentYear > 2024 ? `–${currentYear}` : ""} Lucky Draw. 保留所有權利。`;
  }
}
document.addEventListener("DOMContentLoaded", init);
