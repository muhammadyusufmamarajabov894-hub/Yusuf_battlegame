import { DeterministicRng } from '../rng';
import type { BattleEvent, BattleResult, UnitState } from '../types';

export interface BattleConfig {
  maxTicks: number;
  gridWidth: number;
  gridHeight: number;
}

const manhattan = (a: UnitState, b: UnitState): number =>
  Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function fnv1aHash(events: readonly BattleEvent[]): string {
  const s = JSON.stringify(events);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export class BattleResolver {
  constructor(
    private readonly config: BattleConfig,
    private readonly rng: DeterministicRng
  ) {
    if (config.maxTicks <= 0) {
      throw new Error('maxTicks must be positive');
    }
    if (config.gridWidth <= 0 || config.gridHeight <= 0) {
      throw new Error('Grid dimensions must be positive');
    }
  }

  resolve(initialUnits: readonly UnitState[]): BattleResult {
    if (initialUnits.length === 0) {
      throw new Error('Cannot resolve battle with no units');
    }

    const units: UnitState[] = initialUnits.map(u => ({ ...u }));
    units.sort(
      (a, b) =>
        a.ownerId.localeCompare(b.ownerId) ||
        a.unitId.localeCompare(b.unitId)
    );

    const events: BattleEvent[] = [];
    let finalTick = 0;

    for (let tick = 0; tick < this.config.maxTicks; tick++) {
      finalTick = tick;

      const count = units.length;
      for (let i = 0; i < count; i++) {
        const u = units[i];
        if (!u || !u.alive) continue;

        const target = this.findTarget(units, u);
        if (!target) continue;

        const dist = manhattan(u, target);
        if (dist > u.range) {
          this.moveToward(u, target);
          events.push({
            tick,
            type: 'MOVE',
            actorId: u.unitId,
            value: dist,
          });
        } else if (u.attackCooldown <= 0) {
          const dmg = Math.max(1, u.damage - Math.floor(target.armor / 2));
          target.hp = Math.max(0, target.hp - dmg);
          u.attackCooldown = u.attackSpeed;
          events.push({
            tick,
            type: 'ATTACK',
            actorId: u.unitId,
            targetId: target.unitId,
            value: dmg,
          });
          if (target.hp === 0) {
            target.alive = false;
            events.push({
              tick,
              type: 'DEATH',
              actorId: target.unitId,
            });
          }
        }
      }

      for (const u of units) {
        if (u.alive && u.attackCooldown > 0) {
          u.attackCooldown -= 1;
        }
      }

      const aliveA = units.filter(u => u.alive && u.ownerId === 'A');
      const aliveB = units.filter(u => u.alive && u.ownerId === 'B');

      if (aliveA.length === 0 || aliveB.length === 0) {
        const winner = aliveA.length > 0 ? 'A' : aliveB.length > 0 ? 'B' : 'NONE';
        events.push({
          tick,
          type: 'MATCH_END',
          actorId: winner,
        });
        break;
      }
    }

    const aliveA = units.filter(u => u.alive && u.ownerId === 'A');
    const aliveB = units.filter(u => u.alive && u.ownerId === 'B');
    const hpA = aliveA.reduce((s, u) => s + u.hp, 0);
    const hpB = aliveB.reduce((s, u) => s + u.hp, 0);

    let outcome: BattleResult['outcome'];
    let winnerId = '';

    if (aliveA.length > 0 && aliveB.length === 0) {
      outcome = 'A_WIN';
      winnerId = 'A';
    } else if (aliveB.length > 0 && aliveA.length === 0) {
      outcome = 'B_WIN';
      winnerId = 'B';
    } else if (hpA > hpB) {
      outcome = 'A_WIN';
      winnerId = 'A';
    } else if (hpB > hpA) {
      outcome = 'B_WIN';
      winnerId = 'B';
    } else if (aliveA.length !== aliveB.length) {
      outcome = aliveA.length > aliveB.length ? 'A_WIN' : 'B_WIN';
      winnerId = outcome === 'A_WIN' ? 'A' : 'B';
    } else {
      outcome = 'DRAW';
      winnerId = '';
    }

    return {
      outcome,
      winnerId,
      ticks: finalTick + 1,
      hpA,
      hpB,
      events,
      replayHash: fnv1aHash(events),
    };
  }

  private findTarget(units: readonly UnitState[], self: UnitState): UnitState | null {
    let best: UnitState | null = null;
    let bestDist = Number.MAX_SAFE_INTEGER;
    for (const other of units) {
      if (!other.alive || other.ownerId === self.ownerId) continue;
      const d = manhattan(self, other);
      if (
        d < bestDist ||
        (d === bestDist && best !== null && other.unitId < best.unitId)
      ) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  private moveToward(self: UnitState, target: UnitState): void {
    const dx = Math.sign(target.x - self.x);
    const dy = Math.sign(target.y - self.y);

    let nx = self.x;
    let ny = self.y;

    if (dx !== 0) nx = self.x + dx;
    else if (dy !== 0) ny = self.y + dy;

    if (nx < 0) nx = 0;
    if (nx >= this.config.gridWidth) nx = this.config.gridWidth - 1;
    if (ny < 0) ny = 0;
    if (ny >= this.config.gridHeight) ny = this.config.gridHeight - 1;

    self.x = nx;
    self.y = ny;
  }
}
