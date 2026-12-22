import type { BattleEvent, BattleResult, UnitState } from '@ironbanner/core-sim';

export interface BattleRenderOptions {
  gridWidth: number;
  gridHeight: number;
  units: readonly UnitState[];
  currentTick: number;
  maxTicks: number;
  events: readonly BattleEvent[];
  result: BattleResult | null;
}

export class BattleRenderer {
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ctx: CanvasRenderingContext2D
  ) {}

  resizeToDisplay(): { width: number; height: number; dpr: number } {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { width: w, height: h, dpr };
  }

  render(opts: BattleRenderOptions): void {
    const { width, height } = this.resizeToDisplay();
    const ctx = this.ctx;

    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#15151f');
    bg.addColorStop(1, '#09090d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const cellSize = Math.min((width - 24) / opts.gridWidth, (height - 24) / opts.gridHeight);
    const boardW = cellSize * opts.gridWidth;
    const boardH = cellSize * opts.gridHeight;
    const offsetX = (width - boardW) / 2;
    const offsetY = (height - boardH) / 2;

    ctx.strokeStyle = 'rgba(216,180,90,0.4)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(offsetX, offsetY, boardW, boardH);

    // Units
    for (const u of opts.units) {
      if (!u.alive) continue;
      const px = offsetX + u.x * cellSize;
      const py = offsetY + u.y * cellSize;
      const size = Math.max(8, cellSize * 0.72);
      const cx = px + cellSize / 2;
      const cy = py + cellSize / 2;

      ctx.beginPath();
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
      ctx.fillStyle = u.ownerId === 'A' ? '#3a6fb0' : '#b04a3a';
      ctx.fill();
      ctx.strokeStyle = '#f0d488';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // HP bar
      const hpRatio = Math.max(0, Math.min(1, u.hp / u.maxHp));
      const barW = size;
      const barH = 4;
      const bx = cx - barW / 2;
      const by = cy - size / 2 - 8;
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = u.ownerId === 'A' ? '#4f9a5a' : '#c04a3a';
      ctx.fillRect(bx, by, barW * hpRatio, barH);
    }

    // Tick progress
    const ratio = opts.maxTicks > 0 ? opts.currentTick / opts.maxTicks : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(offsetX, offsetY + boardH + 8, boardW, 8);
    ctx.fillStyle = '#d8b45a';
    ctx.fillRect(offsetX, offsetY + boardH + 8, boardW * Math.min(1, ratio), 8);

    if (opts.result) {
      ctx.fillStyle = 'rgba(11,11,16,0.75)';
      ctx.fillRect(0, height / 2 - 36, width, 72);
      ctx.fillStyle = '#f0d488';
      ctx.font = 'bold 22px Georgia';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = opts.result.outcome === 'DRAW'
        ? 'DRAW'
        : opts.result.winnerId === 'A'
          ? 'VICTORY'
          : 'DEFEAT';
      ctx.fillText(label, width / 2, height / 2);
    }
  }
}
