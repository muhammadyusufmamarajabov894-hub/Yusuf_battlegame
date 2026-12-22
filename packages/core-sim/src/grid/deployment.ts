import type { Placement, UnitArchetype } from '../types';

export interface ValidationResult {
  valid: boolean;
  code: string;
  message: string;
}

export class DeploymentGrid {
  private readonly occupied: Uint8Array;

  constructor(
    public readonly width: number,
    public readonly height: number,
    public readonly allowedMaxY: number
  ) {
    if (width <= 0 || height <= 0) {
      throw new Error('Grid dimensions must be positive');
    }
    if (allowedMaxY < 0 || allowedMaxY >= height) {
      throw new Error('allowedMaxY must be within grid height');
    }
    this.occupied = new Uint8Array(width * height);
  }

  private idx(x: number, y: number): number {
    return y * this.width + x;
  }

  isFree(x: number, y: number, w: number, h: number): boolean {
    if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
    if (w <= 0 || h <= 0) return false;
    if (x < 0 || y < 0) return false;
    if (x + w > this.width || y + h > this.height) return false;
    if (y + h - 1 > this.allowedMaxY) return false;

    for (let i = x; i < x + w; i++) {
      for (let j = y; j < y + h; j++) {
        if (this.occupied[this.idx(i, j)] !== 0) return false;
      }
    }
    return true;
  }

  occupy(x: number, y: number, w: number, h: number): void {
    for (let i = x; i < x + w; i++) {
      for (let j = y; j < y + h; j++) {
        this.occupied[this.idx(i, j)] = 1;
      }
    }
  }

  clear(): void {
    this.occupied.fill(0);
  }
}

export class DeploymentValidator {
  constructor(
    private readonly archetypes: ReadonlyMap<string, UnitArchetype>,
    private readonly maxUnits: number
  ) {
    if (maxUnits <= 0) {
      throw new Error('maxUnits must be positive');
    }
  }

  validate(placements: readonly Placement[], grid: DeploymentGrid): ValidationResult {
    if (!placements || placements.length === 0) {
      return {
        valid: false,
        code: 'EMPTY_ARMY',
        message: 'At least one unit is required.',
      };
    }

    if (placements.length > this.maxUnits) {
      return {
        valid: false,
        code: 'UNIT_LIMIT',
        message: `Maximum ${this.maxUnits} units allowed.`,
      };
    }

    const seen = new Set<string>();

    for (const p of placements) {
      if (!p.unitInstanceId || typeof p.unitInstanceId !== 'string') {
        return {
          valid: false,
          code: 'EMPTY_ID',
          message: 'Unit instance id is required.',
        };
      }

      if (seen.has(p.unitInstanceId)) {
        return {
          valid: false,
          code: 'DUP_ID',
          message: `Duplicate unit instance id: ${p.unitInstanceId}`,
        };
      }
      seen.add(p.unitInstanceId);

      const archetype = this.archetypes.get(p.archetypeId);
      if (!archetype) {
        return {
          valid: false,
          code: 'UNKNOWN_ARCHETYPE',
          message: `Unknown archetype: ${p.archetypeId}`,
        };
      }

      if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) {
        return {
          valid: false,
          code: 'INVALID_COORDS',
          message: `Coordinates must be integers for ${p.unitInstanceId}.`,
        };
      }

      if (!grid.isFree(p.x, p.y, archetype.footprint.w, archetype.footprint.h)) {
        return {
          valid: false,
          code: 'INVALID_CELL',
          message: `Cannot place ${p.archetypeId} at (${p.x},${p.y}).`,
        };
      }

      grid.occupy(p.x, p.y, archetype.footprint.w, archetype.footprint.h);
    }

    return {
      valid: true,
      code: 'OK',
      message: 'Valid deployment.',
    };
  }
}
