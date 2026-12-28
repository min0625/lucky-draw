/**
 * 彩帶效果，以 Canvas 繪製，不需要外部套件
 */

const COLORS = ["#4f46e5", "#f59e0b", "#10b981", "#ef4444", "#ec4899"];
const PIECE_COUNT = 120;
const DURATION = 2200; // 持續時間（毫秒）
const FADE_START = 0.7; // 播放到幾成時開始淡出
const GRAVITY = 1100; // 重力加速度（像素／秒平方）

interface Piece {
  velocityX: number;
  velocityY: number;
  spin: number;
  size: number;
  color: string;
}

function createPiece(): Piece {
  // 朝上方約 140 度的扇形範圍散開
  const angle = -Math.PI / 2 + (Math.random() - 0.5) * (Math.PI * 0.78);
  const speed = 250 + Math.random() * 650;
  return {
    velocityX: Math.cos(angle) * speed,
    velocityY: Math.sin(angle) * speed,
    spin: (Math.random() - 0.5) * 20,
    size: 6 + Math.random() * 6,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
  };
}

// 從畫面上的指定位置噴出彩帶，播放完自動移除
export function launchConfetti(originX: number, originY: number): void {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return;

  const { innerWidth: width, innerHeight: height } = window;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.className = "confetti";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);

  const pieces = Array.from({ length: PIECE_COUNT }, createPiece);
  const startTime = performance.now();

  const drawFrame = (now: number) => {
    const elapsed = Math.max(0, now - startTime);
    if (elapsed >= DURATION) {
      canvas.remove();
      return;
    }

    const seconds = elapsed / 1000;
    const progress = elapsed / DURATION;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.globalAlpha =
      progress < FADE_START ? 1 : (1 - progress) / (1 - FADE_START);

    for (const piece of pieces) {
      const x = originX + piece.velocityX * seconds;
      const y =
        originY + piece.velocityY * seconds + (GRAVITY * seconds ** 2) / 2;
      const angle = piece.spin * seconds;
      const cos = Math.cos(angle) * ratio;
      const sin = Math.sin(angle) * ratio;
      context.setTransform(cos, sin, -sin, cos, x * ratio, y * ratio);
      context.fillStyle = piece.color;
      context.fillRect(
        -piece.size / 2,
        -piece.size / 4,
        piece.size,
        piece.size / 2
      );
    }
    requestAnimationFrame(drawFrame);
  };
  requestAnimationFrame(drawFrame);
}
