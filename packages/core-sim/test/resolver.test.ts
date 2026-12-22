import { describe, it, expect } from 'vitest';
import { DeterministicRng } from '../src/rng';
import { DeploymentGrid, DeploymentValidator } from '../src/grid/deployment';
import { BattleResolver } from '../src/combat/resolver';
import type { Placement, UnitArchetype, UnitState } from '../src/types';

const mkUnit = (over: Partial<UnitState>): UnitState => ({
  unitId: 'u1',
  ownerId: 'A',
  archetypeId: 'infantry',
  hp: 100,
  maxHp: 100,
  damage: 10,
  attackSpeed: 5,
  range: 1,
  armor: 0,
  x: 0,
  y: 0,
  alive: true,
  attackCooldown: 0,
  ...over,
});

const mkArchetype = (over: Partial<UnitArchetype>): UnitArchetype => ({
  id: 'infantry',
  displayName: 'Infantry',
  hp: 100,
  damage: 10,
  attackSpeed: 5,
  range: 1,
  moveSpeed: 1000,
  armor: 0,
  cost: 10,
  footprint: { w: 1, h: 1 },
  role: 'melee',
  ...over,
});

describe('DeterministicRng', () => {
  it('produces identical sequences for the same seed', () => {
    const a = new DeterministicRng(42n);
    const b = new DeterministicRng(42n);
    const seqA: number[] = [];
    const seqB: number[] = [];
    for (let i = 0; i < 10; i++) {
      seqA.push(a.nextUInt());
      seqB.push(b.nextUInt());
    }
    expect(seqA).toEqual(seqB);
  });

  it('produces different sequences for different seeds', () => {
    const a = new DeterministicRng(42n);
    const b = new DeterministicRng(43n);
    expect(a.nextUInt()).not.toBe(b.nextUInt());
  });

  it('nextInt respects bounds', () => {
    const rng = new DeterministicRng('match-seed-abc');
    for (let i = 0; i < 100; i++) {
      const v = rng.nextInt(5, 15);
      expect(v).toBeGreaterThanOrEqual(5);
      expect(v).toBeLessThan(15);
    }
  });

  it('string seed is deterministic', () => {
    const a = new DeterministicRng('seed-one');
    const b = new DeterministicRng('seed-one');
    expect(a.nextUInt()).toBe(b.nextUInt());
  });

  it('clone preserves state', () => {
    const rng = new DeterministicRng(7n);
    rng.nextUInt();
    const clone = rng.clone();
    expect(rng.nextUInt()).toBe(clone.nextUInt());
  });
});

describe('DeploymentValidator', () => {
  const archetypes = new Map<string, UnitArchetype>([
    ['infantry', mkArchetype({ id: 'infantry', footprint: { w: 1, h: 1 } })],
    ['giant', mkArchetype({ id: 'giant', footprint: { w: 3, h: 3 }, role: 'siege' })],
    ['cavalry', mkArchetype({ id: 'cavalry', footprint: { w: 2, h: 2 }, role: 'melee' })],
  ]);

  it('rejects empty army', () => {
    const grid = new DeploymentGrid(20, 12, 5);
    const validator = new DeploymentValidator(archetypes, 15);
    const res = validator.validate([], grid);
    expect(res.valid).toBe(false);
    expect(res.code).toBe('EMPTY_ARMY');
  });

  it('rejects army above unit limit', () => {
    const grid = new DeploymentGrid(20, 12, 5);
    const validator = new DeploymentValidator(archetypes, 2);
    const placements: Placement[] = [
      { unitInstanceId: 'u1', archetypeId: 'infantry', x: 0, y: 0 },
      { unitInstanceId: 'u2', archetypeId: 'infantry', x: 1, y: 0 },
      { unitInstanceId: 'u3', archetypeId: 'infantry', x: 2, y: 0 },
    ];
    const res = validator.validate(placements, grid);
    expect(res.valid).toBe(false);
    expect(res.code).toBe('UNIT_LIMIT');
  });

  it('rejects duplicate unit ids', () => {
    const grid = new DeploymentGrid(20, 12, 5);
    const validator = new DeploymentValidator(archetypes, 15);
    const placements: Placement[] = [
      { unitInstanceId: 'u1', archetypeId: 'infantry', x: 0, y: 0 },
      { unitInstanceId: 'u1', archetypeId: 'infantry', x: 1, y: 0 },
    ];
    const res = validator.validate(placements, grid);
    expect(res.valid).toBe(false);
    expect(res.code).toBe('DUP_ID');
  });

  it('rejects unknown archetype', () => {
    const grid = new DeploymentGrid(20, 12, 5);
    const validator = new DeploymentValidator(archetypes, 15);
    const res = validator.validate(
      [{ unitInstanceId: 'u1', archetypeId: 'dragon-unknown', x: 0, y: 0 }],
      grid
    );
    expect(res.valid).toBe(false);
    expect(res.code).toBe('UNKNOWN_ARCHETYPE');
  });

  it('rejects overlapping placement', () => {
    const grid = new DeploymentGrid(20, 12, 5);
    const validator = new DeploymentValidator(archetypes, 15);
    const placements: Placement[] = [
      { unitInstanceId: 'u1', archetypeId: 'cavalry', x: 2, y: 2 },
      { unitInstanceId: 'u2', archetypeId: 'infantry', x: 3, y: 3 },
    ];
    const res = validator.validate(placements, grid);
    expect(res.valid).toBe(false);
    expect(res.code).toBe('INVALID_CELL');
  });

  it('rejects placement outside allowed zone', () => {
    const grid = new DeploymentGrid(20, 12, 5);
    const validator = new DeploymentValidator(archetypes, 15);
    const res = validator.validate(
      [{ unitInstanceId: 'u1', archetypeId: 'giant', x: 10, y: 4 }],
      grid
    );
    expect(res.valid).toBe(false);
    expect(res.code).toBe('INVALID_CELL');
  });

  it('accepts valid deployment', () => {
    const grid = new DeploymentGrid(20, 12, 5);
    const validator = new DeploymentValidator(archetypes, 15);
    const placements: Placement[] = [
      { unitInstanceId: 'u1', archetypeId: 'infantry', x: 0, y: 0 },
      { unitInstanceId: 'u2', archetypeId: 'cavalry', x: 2, y: 2 },
      { unitInstanceId: 'u3', archetypeId: 'giant', x: 10, y: 1 },
    ];
    const res = validator.validate(placements, grid);
    expect(res.valid).toBe(true);
    expect(res.code).toBe('OK');
  });
});

describe('BattleResolver determinism', () => {
  const config = { maxTicks: 100, gridWidth: 20, gridHeight: 12 };

  it('same seed + same units => same replayHash and outcome', () => {
    const units: UnitState[] = [
      mkUnit({ unitId: 'a1', ownerId: 'A', x: 0, y: 0 }),
      mkUnit({ unitId: 'b1', ownerId: 'B', x: 1, y: 0 }),
    ];
    const r1 = new BattleResolver(config, new DeterministicRng(42n)).resolve(units);
    const r2 = new BattleResolver(config, new DeterministicRng(42n)).resolve(units);
    expect(r1.replayHash).toBe(r2.replayHash);
    expect(r1.outcome).toBe(r2.outcome);
    expect(r1.events).toEqual(r2.events);
  });

  it('timer expiry uses HP tie-break without reaching each other', () => {
    // Grid chetlarida joylashtirilgan, range 0: 10 tick ichida uchrasha olmaydi.
    const units: UnitState[] = [
      mkUnit({ unitId: 'a1', ownerId: 'A', hp: 50, maxHp: 50, x: 0, y: 0, range: 0 }),
      mkUnit({ unitId: 'b1', ownerId: 'B', hp: 80, maxHp: 80, x: 19, y: 11, range: 0 }),
    ];
    const r = new BattleResolver(
      { ...config, maxTicks: 10 },
      new DeterministicRng(1n)
    ).resolve(units);
    expect(r.outcome).toBe('B_WIN');
    expect(r.hpB).toBe(80);
  });

  it('equal HP and equal unit count yields DRAW', () => {
    const units: UnitState[] = [
      mkUnit({ unitId: 'a1', ownerId: 'A', hp: 50, maxHp: 50, x: 0, y: 0, range: 0 }),
      mkUnit({ unitId: 'b1', ownerId: 'B', hp: 50, maxHp: 50, x: 19, y: 11, range: 0 }),
    ];
    const r = new BattleResolver(
      { ...config, maxTicks: 10 },
      new DeterministicRng(1n)
    ).resolve(units);
    expect(r.outcome).toBe('DRAW');
    expect(r.winnerId).toBe('');
  });

  it('higher surviving unit count wins HP tie', () => {
    const units: UnitState[] = [
      mkUnit({ unitId: 'a1', ownerId: 'A', hp: 25, x: 0, y: 0, range: 0 }),
      mkUnit({ unitId: 'a2', ownerId: 'A', hp: 25, x: 1, y: 0, range: 0 }),
      mkUnit({ unitId: 'b1', ownerId: 'B', hp: 50, x: 19, y: 11, range: 0 }),
    ];
    const r = new BattleResolver(
      { ...config, maxTicks: 10 },
      new DeterministicRng(1n)
    ).resolve(units);
    expect(r.outcome).toBe('A_WIN');
    expect(r.winnerId).toBe('A');
  });

  it('adjacent melee units resolve combat', () => {
    const units: UnitState[] = [
      mkUnit({ unitId: 'a1', ownerId: 'A', hp: 30, maxHp: 30, damage: 10, attackSpeed: 1, range: 1, x: 0, y: 0 }),
      mkUnit({ unitId: 'b1', ownerId: 'B', hp: 10, maxHp: 10, damage: 1, attackSpeed: 10, range: 1, x: 1, y: 0 }),
    ];
    const r = new BattleResolver(
      { ...config, maxTicks: 50 },
      new DeterministicRng(9n)
    ).resolve(units);
    expect(r.outcome).toBe('A_WIN');
    expect(r.hpA).toBeGreaterThan(0);
    expect(r.hpB).toBe(0);
    expect(r.events.some(e => e.type === 'DEATH')).toBe(true);
  });

  it('armor reduces damage but minimum is 1', () => {
    const units: UnitState[] = [
      mkUnit({ unitId: 'a1', ownerId: 'A', damage: 2, attackSpeed: 1, range: 1, x: 0, y: 0 }),
      mkUnit({ unitId: 'b1', ownerId: 'B', hp: 5, maxHp: 5, armor: 100, damage: 0, attackSpeed: 100, range: 0, x: 1, y: 0 }),
    ];
    const r = new BattleResolver(
      { ...config, maxTicks: 30 },
      new DeterministicRng(3n)
    ).resolve(units);
    const attacks = r.events.filter(e => e.type === 'ATTACK' && e.actorId === 'a1');
    expect(attacks.length).toBeGreaterThan(0);
    for (const ev of attacks) {
      expect(ev.value).toBeGreaterThanOrEqual(1);
    }
  });
});
