export type ClanId = 'empire' | 'high_elves' | 'orcs' | 'dwarves';

export type UnitRole = 'melee' | 'ranged' | 'siege' | 'support' | 'flying';

export interface Footprint {
  w: number;
  h: number;
}

export interface UnitArchetype {
  id: string;
  displayName: string;
  hp: number;
  damage: number;
  /** Ticks between attacks. */
  attackSpeed: number;
  /** Attack range in grid cells. */
  range: number;
  /** Movement points per tick, fixed-point x1000. */
  moveSpeed: number;
  armor: number;
  cost: number;
  footprint: Footprint;
  role: UnitRole;
  clanId?: ClanId;
}

export interface Placement {
  unitInstanceId: string;
  archetypeId: string;
  x: number;
  y: number;
}

export interface UnitState {
  unitId: string;
  ownerId: string;
  archetypeId: string;
  hp: number;
  maxHp: number;
  damage: number;
  attackSpeed: number;
  range: number;
  armor: number;
  x: number;
  y: number;
  alive: boolean;
  attackCooldown: number;
}

export type BattleEventType =
  | 'ATTACK'
  | 'DEATH'
  | 'MOVE'
  | 'MATCH_END';

export interface BattleEvent {
  tick: number;
  type: BattleEventType;
  actorId: string;
  targetId?: string;
  value?: number;
}

export type BattleOutcome = 'A_WIN' | 'B_WIN' | 'DRAW';

export interface BattleResult {
  outcome: BattleOutcome;
  winnerId: string;
  ticks: number;
  hpA: number;
  hpB: number;
  events: BattleEvent[];
  replayHash: string;
}

export interface ClanModifier {
  clanId: ClanId;
  archetypeBonus?: Partial<Record<string, { hpMul?: number; damageMul?: number; rangeMul?: number; speedMul?: number }>>;
  roleBonus?: Partial<Record<UnitRole, { hpMul?: number; damageMul?: number; rangeMul?: number; speedMul?: number }>>;
}
