// confetti.ts
var COLORS = ["#4f46e5", "#f59e0b", "#10b981", "#ef4444", "#ec4899"];
var PIECE_COUNT = 120;
var DURATION = 2200;
var FADE_START = 0.7;
var GRAVITY = 1100;
function createPiece() {
  const angle = -Math.PI / 2 + (Math.random() - 0.5) * (Math.PI * 0.78);
  const speed = 250 + Math.random() * 650;
  return {
    velocityX: Math.cos(angle) * speed,
    velocityY: Math.sin(angle) * speed,
    spin: (Math.random() - 0.5) * 20,
    size: 6 + Math.random() * 6,
    color: COLORS[Math.floor(Math.random() * COLORS.length)]
  };
}
function launchConfetti(originX, originY) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context)
    return;
  const { innerWidth: width, innerHeight: height } = window;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.className = "confetti";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);
  const pieces = Array.from({ length: PIECE_COUNT }, createPiece);
  const startTime = performance.now();
  const drawFrame = (now) => {
    const elapsed = Math.max(0, now - startTime);
    if (elapsed >= DURATION) {
      canvas.remove();
      return;
    }
    const seconds = elapsed / 1000;
    const progress = elapsed / DURATION;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.globalAlpha = progress < FADE_START ? 1 : (1 - progress) / (1 - FADE_START);
    for (const piece of pieces) {
      const x = originX + piece.velocityX * seconds;
      const y = originY + piece.velocityY * seconds + GRAVITY * seconds ** 2 / 2;
      const angle = piece.spin * seconds;
      const cos = Math.cos(angle) * ratio;
      const sin = Math.sin(angle) * ratio;
      context.setTransform(cos, sin, -sin, cos, x * ratio, y * ratio);
      context.fillStyle = piece.color;
      context.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
    }
    requestAnimationFrame(drawFrame);
  };
  requestAnimationFrame(drawFrame);
}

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

// reveal.ts
var FAST_INTERVAL = 50;
var SLOWDOWN_RATE = 1.25;
function createRollDelays(fastRolls, slowRolls) {
  const fast = Array.from({ length: fastRolls }, () => FAST_INTERVAL);
  const slow = Array.from({ length: slowRolls }, (_, i) => Math.round(FAST_INTERVAL * SLOWDOWN_RATE ** (i + 1)));
  return [...fast, ...slow];
}
function createRollNames(candidates, winner, count) {
  const names = [winner];
  while (names.length < count) {
    const index = randomInt(candidates.length);
    const next = names[names.length - 1];
    names.push(candidates[index] === next ? candidates[(index + 1) % candidates.length] : candidates[index]);
  }
  return names.reverse();
}

// script.ts
var STORAGE_KEY = "luckyDrawHistory";
var SESSION_KEY = "luckyDrawSession";
var MAX_HISTORY = 50;
var SINGLE_REVEAL_LIMIT = 3;
var SUSPENSE_DURATION = 500;
var CELEBRATION_DURATION = 1000;
var RESULT_SETTLE_DURATION = 300;
var SKIP_GUARD_DURATION = 500;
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
  skipHint: document.getElementById("skip-hint"),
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
  isSkipping: false,
  drawStartedAt: 0,
  finishWait: null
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
  document.addEventListener("click", handleSkipClick);
  document.addEventListener("keydown", handleSkipKey);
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
  elements.skipHint.hidden = !isDrawing;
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
  performDraw({
    candidates,
    count: drawCount,
    allowDuplicate,
    title: elements.drawTitleInput.value.trim()
  });
}
async function performDraw(request) {
  const { candidates, count, allowDuplicate, title } = request;
  state.isSkipping = false;
  state.drawStartedAt = performance.now();
  setDrawing(true);
  elements.resultActions.classList.remove("show");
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
function finishDraw() {
  elements.copyBtn.hidden = false;
  elements.resultActions.classList.add("show");
  setDrawing(false);
  updateParticipantCount();
  renderDrawnList();
  renderHistory();
}
function wait(duration) {
  if (state.isSkipping)
    return Promise.resolve();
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
function skipReveal() {
  const elapsed = performance.now() - state.drawStartedAt;
  if (!state.isDrawing || elapsed < SKIP_GUARD_DURATION)
    return;
  state.isSkipping = true;
  state.finishWait?.();
}
function handleSkipClick(event) {
  const target = event.target;
  const controls = "a, button, dialog, input, label, summary, textarea";
  if (target?.closest(controls))
    return;
  skipReveal();
}
function handleSkipKey(event) {
  const target = event.target;
  if (event.key !== "Escape" || target?.closest("dialog"))
    return;
  skipReveal();
}
async function revealWinners(winners, { candidates, allowDuplicate }) {
  if (prefersReducedMotion()) {
    await playStaticRoll();
    playWinSound();
    await listWinners(winners, 0);
  } else if (winners.length <= SINGLE_REVEAL_LIMIT) {
    for (const [index, winner] of winners.entries()) {
      if (index > 0)
        await wait(CELEBRATION_DURATION);
      const revealed = new Set(winners.slice(0, index));
      const remaining = allowDuplicate ? candidates : candidates.filter((name) => !revealed.has(name));
      await rollToWinner(remaining, winner, index);
    }
  } else {
    const firstItem = await rollToWinner(candidates, winners[0], 0);
    await wait(CELEBRATION_DURATION);
    firstItem.classList.remove("featured");
    await listWinners(winners, 1);
  }
  await wait(RESULT_SETTLE_DURATION);
}
async function rollToWinner(candidates, winner, index) {
  const delays = index === 0 ? createRollDelays(20, 10) : createRollDelays(8, 8);
  const names = createRollNames(candidates, winner, delays.length + 1);
  const stage = createRollingStage();
  if (index === 0) {
    scrollToFirstStage(stage);
  } else if (!state.isSkipping) {
    scrollToElement(stage, "nearest");
  }
  for (const [i, name] of names.entries()) {
    if (state.isSkipping)
      break;
    const nameElement = document.createElement("span");
    nameElement.className = "rolling-name";
    nameElement.textContent = `\uD83C\uDFAF ${index + 1}. ${name}`;
    stage.replaceChildren(nameElement);
    playRollingSound();
    await wait(delays[i] ?? SUSPENSE_DURATION);
  }
  const item = createResultItem(winner, index);
  item.classList.add("landed", "featured");
  stage.replaceWith(item);
  if (!state.isSkipping || index === 0)
    celebrate(item);
  return item;
}
async function playStaticRoll() {
  const stage = createRollingStage();
  stage.textContent = "\uD83C\uDFAF 抽獎中...";
  scrollToFirstStage(stage);
  for (const delay of createRollDelays(30, 0)) {
    if (state.isSkipping)
      break;
    playRollingSound();
    await wait(delay);
  }
  stage.remove();
}
async function listWinners(winners, start) {
  const itemDelay = Math.min(RESULT_ITEM_DELAY, MAX_REVEAL_DURATION / winners.length);
  const startTime = performance.now();
  let index = start;
  while (index < winners.length) {
    const elapsed = performance.now() - startTime;
    const due = state.isSkipping ? winners.length : start + Math.floor(elapsed / itemDelay) + 1;
    for (;index < Math.min(due, winners.length); index++) {
      elements.resultDisplay.appendChild(createResultItem(winners[index], index));
    }
    await wait(itemDelay);
  }
}
function celebrate(item) {
  playWinSound();
  const { left, top, width, height } = item.getBoundingClientRect();
  launchConfetti(left + width / 2, top + height / 2);
}
function showResultTitle(title) {
  elements.resultDisplay.replaceChildren();
  if (!title)
    return;
  const titleElement = document.createElement("div");
  titleElement.className = "result-title";
  titleElement.textContent = `【${title}】`;
  elements.resultDisplay.appendChild(titleElement);
}
function createRollingStage() {
  const stage = document.createElement("div");
  stage.className = "rolling-animation";
  elements.resultDisplay.appendChild(stage);
  return stage;
}
function createResultItem(winner, index) {
  const item = document.createElement("div");
  item.className = "result-item";
  item.textContent = `\uD83C\uDF89 ${index + 1}. ${winner}`;
  return item;
}
function scrollToFirstStage(stage) {
  const buttonTop = elements.drawBtn.getBoundingClientRect().top;
  const resultTop = elements.resultDisplay.getBoundingClientRect().top;
  const stageBottom = stage.getBoundingClientRect().bottom;
  if (stageBottom - buttonTop > window.innerHeight) {
    scrollToElement(stage, "nearest");
  } else if (resultTop < 0 || resultTop > window.innerHeight / 2) {
    scrollToElement(elements.drawBtn, "start");
  }
}
function scrollToElement(element, block) {
  const behavior = prefersReducedMotion() ? "auto" : "smooth";
  element.scrollIntoView({ behavior, block });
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
