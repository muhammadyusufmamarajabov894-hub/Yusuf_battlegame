import type {
  BattleEvent,
  BattleOutcome,
  ClanId,
  Placement,
  UnitState,
} from '@ironbanner/core-sim';

export type MatchMode =
  | 'duel_2vs'
  | 'duel_master'
  | 'ffa_4'
  | 'team_2v2'
  | 'team_2v2v2'
  | 'private_2vs'
  | 'private_4vs'
  | 'private_2v2v2';

export type MatchPhase =
  | 'lobby'
  | 'deployment'
  | 'battle'
  | 'settlement'
  | 'finished';

export interface PlayerInfo {
  playerId: string;
  displayName: string;
  clanId: ClanId;
  teamId: string;
}

export interface RewardBreakdown {
  gold: number;
  ratingDelta: number;
  honorDelta: number;
}

export interface QueueJoinMsg {
  t: 'queue_join';
  mode: MatchMode;
  clanId: ClanId;
  displayName: string;
  playerId: string;
}

export interface QueueLeaveMsg {
  t: 'queue_leave';
}

export interface DeploySubmitMsg {
  t: 'deploy_submit';
  matchId: string;
  playerId: string;
  seedEcho: string;
  placements: Placement[];
  hmac: string;
}

export interface BattleTickMsg {
  t: 'battle_tick';
  matchId: string;
  tick: number;
  units: UnitState[];
}

export interface DisconnectMsg {
  t: 'disconnect';
  matchId: string;
  playerId: string;
}

export interface ReconnectMsg {
  t: 'reconnect';
  matchId: string;
  playerId: string;
  sessionToken: string;
}

export interface PingMsg {
  t: 'ping';
  ts: number;
}

export type ClientMsg =
  | QueueJoinMsg
  | QueueLeaveMsg
  | DeploySubmitMsg
  | BattleTickMsg
  | DisconnectMsg
  | ReconnectMsg
  | PingMsg;

export interface MatchFoundMsg {
  t: 'match_found';
  matchId: string;
  mode: MatchMode;
  seed: string;
  phase: MatchPhase;
  players: PlayerInfo[];
  deploymentDeadlineMs: number;
}

export interface DeploymentStartMsg {
  t: 'deployment_start';
  matchId: string;
  seed: string;
  deadlineMs: number;
}

export interface DeploymentAcceptedMsg {
  t: 'deployment_accepted';
  matchId: string;
  playerId: string;
}

export interface BattleStartMsg {
  t: 'battle_start';
  matchId: string;
  seed: string;
  maxTicks: number;
  deadlineMs: number;
}

export interface BattleSnapshotMsg {
  t: 'battle_snapshot';
  matchId: string;
  tick: number;
  units: UnitState[];
  events: BattleEvent[];
}

export interface BattleEndMsg {
  t: 'battle_end';
  matchId: string;
  outcome: BattleOutcome;
  winnerId: string;
  ticks: number;
  hpByPlayer: Record<string, number>;
  replayHash: string;
}

export interface MatchResultMsg {
  t: 'match_result';
  matchId: string;
  winnerId: string;
  outcome: BattleOutcome;
  rewards: Record<string, RewardBreakdown>;
}

export interface AiTakeoverMsg {
  t: 'ai_takeover';
  matchId: string;
  playerId: string;
  reason: 'disconnect_timeout';
}

export interface ErrorMsg {
  t: 'error';
  code: string;
  message: string;
  matchId?: string;
}

export interface PongMsg {
  t: 'pong';
  ts: number;
}

export type ServerMsg =
  | MatchFoundMsg
  | DeploymentStartMsg
  | DeploymentAcceptedMsg
  | BattleStartMsg
  | BattleSnapshotMsg
  | BattleEndMsg
  | MatchResultMsg
  | AiTakeoverMsg
  | ErrorMsg
  | PongMsg;

export type ProtocolError = {
  ok: false;
  code: string;
  message: string;
};

export type ParseResult<T> =
  | { ok: true; value: T }
  | ProtocolError;

const VALID_MODES: ReadonlySet<MatchMode> = new Set([
  'duel_2vs',
  'duel_master',
  'ffa_4',
  'team_2v2',
  'team_2v2v2',
  'private_2vs',
  'private_4vs',
  'private_2v2v2',
]);

const VALID_CLANS: ReadonlySet<ClanId> = new Set([
  'empire',
  'high_elves',
  'orcs',
  'dwarves',
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

function isPlacement(v: unknown): v is Placement {
  if (!isRecord(v)) return false;
  return (
    isString(v['unitInstanceId']) &&
    isString(v['archetypeId']) &&
    isInt(v['x']) &&
    isInt(v['y'])
  );
}

export function parseClientMsg(raw: unknown): ParseResult<ClientMsg> {
  if (!isRecord(raw)) {
    return { ok: false, code: 'INVALID_JSON', message: 'Message must be an object.' };
  }
  const t = raw['t'];
  if (!isString(t)) {
    return { ok: false, code: 'MISSING_TYPE', message: 'Message "t" field is required.' };
  }

  switch (t) {
    case 'queue_join': {
      const mode = raw['mode'];
      const clanId = raw['clanId'];
      const displayName = raw['displayName'];
      const playerId = raw['playerId'];
      if (!isString(mode) || !VALID_MODES.has(mode as MatchMode)) {
        return { ok: false, code: 'INVALID_MODE', message: 'Unknown match mode.' };
      }
      if (!isString(clanId) || !VALID_CLANS.has(clanId as ClanId)) {
        return { ok: false, code: 'INVALID_CLAN', message: 'Unknown clan.' };
      }
      if (!isString(displayName)) {
        return { ok: false, code: 'INVALID_NAME', message: 'displayName required.' };
      }
      if (!isString(playerId)) {
        return { ok: false, code: 'INVALID_PLAYER', message: 'playerId required.' };
      }
      return {
        ok: true,
        value: {
          t: 'queue_join',
          mode: mode as MatchMode,
          clanId: clanId as ClanId,
          displayName,
          playerId,
        },
      };
    }

    case 'queue_leave':
      return { ok: true, value: { t: 'queue_leave' } };

    case 'deploy_submit': {
      const matchId = raw['matchId'];
      const playerId = raw['playerId'];
      const seedEcho = raw['seedEcho'];
      const placements = raw['placements'];
      const hmac = raw['hmac'];
      if (!isString(matchId)) {
        return { ok: false, code: 'INVALID_MATCH', message: 'matchId required.' };
      }
      if (!isString(playerId)) {
        return { ok: false, code: 'INVALID_PLAYER', message: 'playerId required.' };
      }
      if (!isString(seedEcho)) {
        return { ok: false, code: 'INVALID_SEED', message: 'seedEcho required.' };
      }
      if (!Array.isArray(placements) || !placements.every(isPlacement)) {
        return { ok: false, code: 'INVALID_PLACEMENTS', message: 'placements must be Placement[].' };
      }
      if (!isString(hmac)) {
        return { ok: false, code: 'INVALID_HMAC', message: 'hmac required.' };
      }
      return {
        ok: true,
        value: {
          t: 'deploy_submit',
          matchId,
          playerId,
          seedEcho,
          placements: placements as Placement[],
          hmac,
        },
      };
    }

    case 'battle_tick': {
      const matchId = raw['matchId'];
      const tick = raw['tick'];
      const units = raw['units'];
      if (!isString(matchId)) {
        return { ok: false, code: 'INVALID_MATCH', message: 'matchId required.' };
      }
      if (!isInt(tick) || tick < 0) {
        return { ok: false, code: 'INVALID_TICK', message: 'tick must be a non-negative integer.' };
      }
      if (!Array.isArray(units)) {
        return { ok: false, code: 'INVALID_UNITS', message: 'units must be an array.' };
      }
      return {
        ok: true,
        value: {
          t: 'battle_tick',
          matchId,
          tick,
          units: units as UnitState[],
        },
      };
    }

    case 'disconnect': {
      const matchId = raw['matchId'];
      const playerId = raw['playerId'];
      if (!isString(matchId)) {
        return { ok: false, code: 'INVALID_MATCH', message: 'matchId required.' };
      }
      if (!isString(playerId)) {
        return { ok: false, code: 'INVALID_PLAYER', message: 'playerId required.' };
      }
      return { ok: true, value: { t: 'disconnect', matchId, playerId } };
    }

    case 'reconnect': {
      const matchId = raw['matchId'];
      const playerId = raw['playerId'];
      const sessionToken = raw['sessionToken'];
      if (!isString(matchId)) {
        return { ok: false, code: 'INVALID_MATCH', message: 'matchId required.' };
      }
      if (!isString(playerId)) {
        return { ok: false, code: 'INVALID_PLAYER', message: 'playerId required.' };
      }
      if (!isString(sessionToken)) {
        return { ok: false, code: 'INVALID_TOKEN', message: 'sessionToken required.' };
      }
      return { ok: true, value: { t: 'reconnect', matchId, playerId, sessionToken } };
    }

    case 'ping': {
      const ts = raw['ts'];
      if (!isFiniteNumber(ts)) {
        return { ok: false, code: 'INVALID_TS', message: 'ts must be finite number.' };
      }
      return { ok: true, value: { t: 'ping', ts } };
    }

    default:
      return { ok: false, code: 'UNKNOWN_TYPE', message: `Unknown message type: ${t}` };
  }
}

export function parseServerMsg(raw: unknown): ParseResult<ServerMsg> {
  if (!isRecord(raw)) {
    return { ok: false, code: 'INVALID_JSON', message: 'Message must be an object.' };
  }
  const t = raw['t'];
  if (!isString(t)) {
    return { ok: false, code: 'MISSING_TYPE', message: 'Message "t" field is required.' };
  }
  return { ok: true, value: raw as unknown as ServerMsg };
}

export function serializeMsg(msg: ClientMsg | ServerMsg): string {
  return JSON.stringify(msg);
}
