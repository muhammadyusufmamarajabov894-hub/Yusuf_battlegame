import type { ClanId, UnitArchetype, UnitRole } from '@ironbanner/core-sim';

export interface ClanConfig {
  id: ClanId;
  displayName: string;
  description: string;
  archetypeBonus?: Record<string, {
    hpMul?: number;
    damageMul?: number;
    rangeMul?: number;
    speedMul?: number;
  }>;
  roleBonus?: Partial<Record<UnitRole, {
    hpMul?: number;
    damageMul?: number;
    rangeMul?: number;
    speedMul?: number;
  }>>;
}

export interface GameConfig {
  units: UnitArchetype[];
  clans: ClanConfig[];
  maxUnitsPerArmy: number;
  grid: { width: number; height: number; allowedMaxY: number };
  economy: {
    winGoldOnline: number;
    loseGoldOnline: number;
    winGoldOfflineMin: number;
    winGoldOfflineMax: number;
    loseGoldOfflineMin: number;
    loseGoldOfflineMax: number;
  };
}

const VALID_ROLES: ReadonlySet<UnitRole> = new Set([
  'melee', 'ranged', 'siege', 'support', 'flying',
]);

const VALID_CLANS: ReadonlySet<ClanId> = new Set([
  'empire', 'high_elves', 'orcs', 'dwarves',
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function requireString(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.length === 0) {
    throw new Error(`Config error: "${field}" must be a non-empty string`);
  }
  return v;
}

function requireNumber(v: unknown, field: string, min = 0): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) {
    throw new Error(`Config error: "${field}" must be a number >= ${min}`);
  }
  return v;
}

function requireInt(v: unknown, field: string, min = 0): number {
  const n = requireNumber(v, field, min);
  if (!Number.isInteger(n)) {
    throw new Error(`Config error: "${field}" must be an integer`);
  }
  return n;
}

export function validateUnitArchetype(raw: unknown, index: number): UnitArchetype {
  if (!isRecord(raw)) {
    throw new Error(`Config error: units[${index}] must be an object`);
  }
  const id = requireString(raw.id, `units[${index}].id`);
  const displayName = requireString(raw.displayName, `units[${index}].displayName`);
  const role = requireString(raw.role, `units[${index}].role`) as UnitRole;
  if (!VALID_ROLES.has(role)) {
    throw new Error(`Config error: units[${index}].role "${role}" is invalid`);
  }
  const footprint = raw.footprint;
  if (!isRecord(footprint)) {
    throw new Error(`Config error: units[${index}].footprint must be an object`);
  }
  const fw = requireInt(footprint.w, `units[${index}].footprint.w`, 1);
  const fh = requireInt(footprint.h, `units[${index}].footprint.h`, 1);
  if (fw > 3 || fh > 3) {
    throw new Error(`Config error: units[${index}].footprint max 3x3`);
  }

  const clanIdRaw = raw.clanId;
  let clanId: ClanId | undefined;
  if (clanIdRaw !== undefined) {
    const c = requireString(clanIdRaw, `units[${index}].clanId`) as ClanId;
    if (!VALID_CLANS.has(c)) {
      throw new Error(`Config error: units[${index}].clanId "${c}" invalid`);
    }
    clanId = c;
  }

  const arch: UnitArchetype = {
    id,
    displayName,
    hp: requireInt(raw.hp, `units[${index}].hp`, 1),
    damage: requireInt(raw.damage, `units[${index}].damage`, 0),
    attackSpeed: requireInt(raw.attackSpeed, `units[${index}].attackSpeed`, 1),
    range: requireInt(raw.range, `units[${index}].range`, 0),
    moveSpeed: requireInt(raw.moveSpeed, `units[${index}].moveSpeed`, 0),
    armor: requireInt(raw.armor, `units[${index}].armor`, 0),
    cost: requireInt(raw.cost, `units[${index}].cost`, 0),
    footprint: { w: fw, h: fh },
    role,
  };
  if (clanId !== undefined) arch.clanId = clanId;
  return arch;
}

export function validateClan(raw: unknown, index: number): ClanConfig {
  if (!isRecord(raw)) {
    throw new Error(`Config error: clans[${index}] must be an object`);
  }
  const id = requireString(raw.id, `clans[${index}].id`) as ClanId;
  if (!VALID_CLANS.has(id)) {
    throw new Error(`Config error: clans[${index}].id "${id}" invalid`);
  }
  const displayName = requireString(raw.displayName, `clans[${index}].displayName`);
  const description = requireString(raw.description, `clans[${index}].description`);

  const clan: ClanConfig = { id, displayName, description };

  if (raw.archetypeBonus !== undefined) {
    if (!isRecord(raw.archetypeBonus)) {
      throw new Error(`Config error: clans[${index}].archetypeBonus must be object`);
    }
    const bonus: NonNullable<ClanConfig['archetypeBonus']> = {};
    for (const [archId, mods] of Object.entries(raw.archetypeBonus)) {
      if (!isRecord(mods)) {
        throw new Error(`Config error: clans[${index}].archetypeBonus.${archId} invalid`);
      }
      bonus[archId] = {
        hpMul: mods.hpMul !== undefined ? requireNumber(mods.hpMul, `clans[${index}].archetypeBonus.${archId}.hpMul`) : undefined,
        damageMul: mods.damageMul !== undefined ? requireNumber(mods.damageMul, `clans[${index}].archetypeBonus.${archId}.damageMul`) : undefined,
        rangeMul: mods.rangeMul !== undefined ? requireNumber(mods.rangeMul, `clans[${index}].archetypeBonus.${archId}.rangeMul`) : undefined,
        speedMul: mods.speedMul !== undefined ? requireNumber(mods.speedMul, `clans[${index}].archetypeBonus.${archId}.speedMul`) : undefined,
      };
    }
    clan.archetypeBonus = bonus;
  }

  if (raw.roleBonus !== undefined) {
    if (!isRecord(raw.roleBonus)) {
      throw new Error(`Config error: clans[${index}].roleBonus must be object`);
    }
    const rb: Partial<Record<UnitRole, { hpMul?: number; damageMul?: number; rangeMul?: number; speedMul?: number }>> = {};
    for (const [roleKey, mods] of Object.entries(raw.roleBonus)) {
      if (!VALID_ROLES.has(roleKey as UnitRole)) {
        throw new Error(`Config error: clans[${index}].roleBonus role "${roleKey}" invalid`);
      }
      if (!isRecord(mods)) {
        throw new Error(`Config error: clans[${index}].roleBonus.${roleKey} invalid`);
      }
      rb[roleKey as UnitRole] = {
        hpMul: mods.hpMul !== undefined ? requireNumber(mods.hpMul, `clans[${index}].roleBonus.${roleKey}.hpMul`) : undefined,
        damageMul: mods.damageMul !== undefined ? requireNumber(mods.damageMul, `clans[${index}].roleBonus.${roleKey}.damageMul`) : undefined,
        rangeMul: mods.rangeMul !== undefined ? requireNumber(mods.rangeMul, `clans[${index}].roleBonus.${roleKey}.rangeMul`) : undefined,
        speedMul: mods.speedMul !== undefined ? requireNumber(mods.speedMul, `clans[${index}].roleBonus.${roleKey}.speedMul`) : undefined,
      };
    }
    clan.roleBonus = rb;
  }

  return clan;
}

export function validateGameConfig(raw: unknown): GameConfig {
  if (!isRecord(raw)) {
    throw new Error('Config error: root must be an object');
  }

  const unitsRaw = raw.units;
  if (!Array.isArray(unitsRaw) || unitsRaw.length === 0) {
    throw new Error('Config error: "units" must be a non-empty array');
  }
  const units = unitsRaw.map((u, i) => validateUnitArchetype(u, i));
  const unitIds = new Set<string>();
  for (const u of units) {
    if (unitIds.has(u.id)) {
      throw new Error(`Config error: duplicate unit id "${u.id}"`);
    }
    unitIds.add(u.id);
  }

  const clansRaw = raw.clans;
  if (!Array.isArray(clansRaw) || clansRaw.length === 0) {
    throw new Error('Config error: "clans" must be a non-empty array');
  }
  const clans = clansRaw.map((c, i) => validateClan(c, i));

  const gridRaw = raw.grid;
  if (!isRecord(gridRaw)) {
    throw new Error('Config error: "grid" must be an object');
  }
  const grid = {
    width: requireInt(gridRaw.width, 'grid.width', 1),
    height: requireInt(gridRaw.height, 'grid.height', 1),
    allowedMaxY: requireInt(gridRaw.allowedMaxY, 'grid.allowedMaxY', 0),
  };
  if (grid.allowedMaxY >= grid.height) {
    throw new Error('Config error: grid.allowedMaxY must be < grid.height');
  }

  const econRaw = raw.economy;
  if (!isRecord(econRaw)) {
    throw new Error('Config error: "economy" must be an object');
  }
  const economy = {
    winGoldOnline: requireInt(econRaw.winGoldOnline, 'economy.winGoldOnline', 0),
    loseGoldOnline: requireInt(econRaw.loseGoldOnline, 'economy.loseGoldOnline', 0),
    winGoldOfflineMin: requireInt(econRaw.winGoldOfflineMin, 'economy.winGoldOfflineMin', 0),
    winGoldOfflineMax: requireInt(econRaw.winGoldOfflineMax, 'economy.winGoldOfflineMax', 0),
    loseGoldOfflineMin: requireInt(econRaw.loseGoldOfflineMin, 'economy.loseGoldOfflineMin', 0),
    loseGoldOfflineMax: requireInt(econRaw.loseGoldOfflineMax, 'economy.loseGoldOfflineMax', 0),
  };

  const maxUnitsPerArmy = requireInt(raw.maxUnitsPerArmy, 'maxUnitsPerArmy', 1);

  return { units, clans, maxUnitsPerArmy, grid, economy };
}

export async function loadGameConfig(): Promise<GameConfig> {
  const [unitsRes, clansRes, metaRes] = await Promise.all([
    fetch('/config/units.json'),
    fetch('/config/clans.json'),
    fetch('/config/economy.json'),
  ]);
  if (!unitsRes.ok) throw new Error(`Failed to load units.json: ${unitsRes.status}`);
  if (!clansRes.ok) throw new Error(`Failed to load clans.json: ${clansRes.status}`);
  if (!metaRes.ok) throw new Error(`Failed to load economy.json: ${metaRes.status}`);

  const unitsJson = await unitsRes.json();
  const clansJson = await clansRes.json();
  const metaJson = await metaRes.json();

  if (!Array.isArray(unitsJson)) {
    throw new Error('units.json must be an array');
  }
  if (!Array.isArray(clansJson)) {
    throw new Error('clans.json must be an array');
  }
  if (!isRecord(metaJson)) {
    throw new Error('economy.json must be an object');
  }

  return validateGameConfig({
    units: unitsJson,
    clans: clansJson,
    grid: metaJson.grid,
    economy: metaJson.economy,
    maxUnitsPerArmy: metaJson.maxUnitsPerArmy,
  });
}

export function buildArchetypeMap(units: readonly UnitArchetype[]): ReadonlyMap<string, UnitArchetype> {
  const m = new Map<string, UnitArchetype>();
  for (const u of units) m.set(u.id, u);
  return m;
}
