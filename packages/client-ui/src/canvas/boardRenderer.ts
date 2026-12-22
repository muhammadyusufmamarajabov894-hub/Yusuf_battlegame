import { DeploymentGrid } from '@ironbanner/core-sim';
import type { Placement, UnitArchetype } from '@ironbanner/core-sim';

export interface BoardRenderOptions {
  grid: DeploymentGrid;
  archetypes: ReadonlyMap<string, UnitArchetype>;
  placements: readonly Placement[];
  selectedArchetypeId: string | null;
  hoverCell: { x: number; y: number } | null;
}

export class BoardRenderer {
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

  render(opts: BoardRenderOptions): void {
    const { width, height } = this.resizeToDisplay();
    const ctx = this.ctx;

    ctx.clearRect(0, 0, width, height);

    // Background
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#1a1a24');
    bg.addColorStop(1, '#0b0b10');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const g = opts.grid;
    const cellSize = Math.min((width - 24) / g.width, (height - 24) / g.height);
    const boardW = cellSize * g.width;
    const boardH = cellSize * g.height;
    const offsetX = (width - boardW) / 2;
    const offsetY = (height - boardH) / 2;

    // Board frame
    ctx.strokeStyle = 'rgba(216,180,90,0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(offsetX, offsetY, boardW, boardH);

    // Grid cells
    for (let y = 0; y < g.height; y++) {
      for (let x = 0; x < g.width; x++) {
        const px = offsetX + x * cellSize;
        const py = offsetY + y * cellSize;
        const inZone = y <= g.allowedMaxY;
        ctx.fillStyle = inZone
          ? ((x + y) % 2 === 0 ? 'rgba(47,94,158,0.10)' : 'rgba(47,94,158,0.05)')
          : ((x + y) % 2 === 0 ? 'rgba(192,74,58,0.10)' : 'rgba(192,74,58,0.05)');
        ctx.fillRect(px, py, cellSize, cellSize);
        ctx.strokeStyle = 'rgba(216,180,90,0.12)';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(px, py, cellSize, cellSize);
      }
    }

    // Zone boundary
    const zoneY = offsetY + (g.allowedMaxY + 1) * cellSize;
    ctx.strokeStyle = 'rgba(192,74,58,0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(offsetX, zoneY);
    ctx.lineTo(offsetX + boardW, zoneY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Placements
    for (const p of opts.placements) {
      const arch = opts.archetypes.get(p.archetypeId);
      if (!arch) continue;
      const px = offsetX + p.x * cellSize;
      const py = offsetY + p.y * cellSize;
      const pw = arch.footprint.w * cellSize;
      const ph = arch.footprint.h * cellSize;

      ctx.fillStyle = 'rgba(216,180,90,0.28)';
      ctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
      ctx.strokeStyle = 'rgba(240,212,136,0.95)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);

      ctx.fillStyle = '#f0d488';
      ctx.font = `bold ${Math.max(10, Math.floor(cellSize * 0.32))}px Georgia`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = arch.displayName.slice(0, 8);
      ctx.fillText(label, px + pw / 2, py + ph / 2);
    }

    // Hover preview
    if (opts.hoverCell && opts.selectedArchetypeId) {
      const arch = opts.archetypes.get(opts.selectedArchetypeId);
      if (arch) {
        const hx = opts.hoverCell.x;
        const hy = opts.hoverCell.y;
        const free = g.isFree(hx, hy, arch.footprint.w, arch.footprint.h);
        ctx.strokeStyle = free ? 'rgba(79,154,90,0.95)' : 'rgba(192,74,58,0.95)';
        ctx.lineWidth = 2;
        ctx.strokeRect(
          offsetX + hx * cellSize + 1,
          offsetY + hy * cellSize + 1,
          arch.footprint.w * cellSize - 2,
          arch.footprint.h * cellSize - 2
        );
      }
    }
  }
}

export interface BoardHit {
  cellX: number;
  cellY: number;
}

export function hitTestBoard(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  grid: DeploymentGrid
): BoardHit | null {
  const rect = canvas.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const w = rect.width;
  const h = rect.height;
  const cellSize = Math.min((w - 24) / grid.width, (h - 24) / grid.height);
  const boardW = cellSize * grid.width;
  const boardH = cellSize * grid.height;
  const offsetX = (w - boardW) / 2;
  const offsetY = (h - boardH) / 2;
  const cx = Math.floor((x - offsetX) / cellSize);
  const cy = Math.floor((y - offsetY) / cellSize);
  if (cx < 0 || cy < 0 || cx >= grid.width || cy >= grid.height) return null;
  return { cellX: cx, cellY: cy };
}
