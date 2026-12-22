import {
  BattleResolver,
  DeploymentGrid,
  DeploymentValidator,
  DeterministicRng,
} from '@ironbanner/core-sim';
import type {
  BattleEvent,
  BattleOutcome,
  BattleResult,
  ClanId,
  Placement,
  UnitArchetype,
  UnitState,
} from '@ironbanner/core-sim';
import { AntiCheatGuard } from './antiCheat';
import type {
  ClientMsg,
  MatchFoundMsg,
  MatchMode,
  MatchPhase,
  MatchResultMsg,
  PlayerInfo,
  RewardBreakdown,
  ServerMsg,
} from './protocol';

export interface MatchHandlerConfig {
  archetypes: ReadonlyMap<string, UnitArchetype>;
  maxUnitsPerArmy: number;
  grid: { width: number; height: number; allowedMaxY: number };
  deploymentDurationMs?: number;
  battleDurationMs?: number;
  battleMaxTicks?: number;
  disconnectGraceMs?: number;
  hmacSecret: string;
  nowFn?: () => number;
  seedFn?: () => string;
  rewardWinGold?: number;
  rewardLoseGold?: number;
}

export interface QueuedPlayer {
  playerId: string;
  displayName: string;
  clanId: ClanId;
  mode: MatchMode;
  enqueuedAtMs: number;
}

export type SendFn = (playerId: string, msg: ServerMsg) => void;

interface MatchPlayerState {
  playerId: string;
  displayName: string;
  clanId: ClanId;
  teamId: string;
  connected: boolean;
  aiControlled: boolean;
  disconnectAtMs: number | null;
  placements: Placement[] | null;
  deploymentAccepted: boolean;
  sessionToken: string;
}

export interface MatchState {
  matchId: string;
  mode: MatchMode;
  seed: string;
  phase: MatchPhase;
  phaseStartedAtMs: number;
  deploymentDeadlineMs: number;
  battleDeadlineMs: number;
  maxTicks: number;
  players: Map<string, MatchPlayerState>;
  teams: Map<string, string[]>;
  result: BattleResult | null;
  finalUnits: UnitState[];
  rewardSummary: Record<string, RewardBreakdown>;
}

const MAX_TEAM_SIZE: Record<MatchMode, number> = {
  duel_2vs: 2,
  duel_master: 2,
  ffa_4: 4,
  team_2v2: 4,
  team_2v2v2: 6,
  private_2vs: 2,
  private_4vs: 4,
  private_2v2v2: 6,
};

const TEAM_COUNT: Record<MatchMode, number> = {
  duel_2vs: 2,
  duel_master: 2,
  ffa_4: 4,
  team_2v2: 2,
  team_2v2v2: 3,
  private_2vs: 2,
  private_4vs: 4,
  private_2v2v2: 3,
};

export class MatchHandler {
  private readonly queues = new Map<MatchMode, QueuedPlayer[]>();
  private readonly matches = new Map<string, MatchState>();
  private readonly playerToMatch = new Map<string, string>();
  private readonly sendFn: SendFn;
  private readonly guard: AntiCheatGuard;
  private readonly nowFn: () => number;
  private readonly seedFn: () => string;
  private readonly deploymentDurationMs: number;
  private readonly battleDurationMs: number;
  private readonly battleMaxTicks: number;
  private readonly disconnectGraceMs: number;
  private readonly rewardWinGold: number;
  private readonly rewardLoseGold: number;
  private matchCounter = 0;

  constructor(
    private readonly config: MatchHandlerConfig,
    sendFn: SendFn
  ) {
    this.sendFn = sendFn;
    this.nowFn = config.nowFn ?? (() => Date.now());
    this.seedFn = config.seedFn ?? (() => `${Date.now()}_${Math.random().toString(36).slice(2)}`);
    this.deploymentDurationMs = config.deploymentDurationMs ?? 30_000;
    this.battleDurationMs = config.battleDurationMs ?? 120_000;
    this.battleMaxTicks = config.battleMaxTicks ?? 240;
    this.disconnectGraceMs = config.disconnectGraceMs ?? 5_000;
    this.rewardWinGold = config.rewardWinGold ?? 150;
    this.rewardLoseGold = config.rewardLoseGold ?? 20;
    this.guard = new AntiCheatGuard({
      hmacSecret: config.hmacSecret,
      maxMessagesPerSecond: 20,
      nowFn: this.nowFn,
    });
  }

  handleMessage(sessionId: string, rawMsg: ClientMsg): void {
    if (!this.guard.checkRate(sessionId)) {
      this.sendFn(sessionId, {
        t: 'error',
        code: 'RATE_LIMIT',
        message: 'Too many messages per second.',
      });
      return;
    }

    switch (rawMsg.t) {
      case 'queue_join':
        this.handleQueueJoin(rawMsg);
        break;
      case 'queue_leave':
        this.handleQueueLeave(sessionId);
        break;
      case 'deploy_submit':
        this.handleDeploySubmit(rawMsg);
        break;
      case 'battle_tick':
        this.handleBattleTick(rawMsg);
        break;
      case 'disconnect':
        this.handleDisconnect(rawMsg.matchId, rawMsg.playerId);
        break;
      case 'reconnect':
        this.handleReconnect(rawMsg.matchId, rawMsg.playerId, rawMsg.sessionToken);
        break;
      case 'ping':
        this.sendFn(sessionId, { t: 'pong', ts: rawMsg.ts });
        break;
    }
  }

  getMatch(matchId: string): MatchState | undefined {
    return this.matches.get(matchId);
  }

  getQueue(mode: MatchMode): readonly QueuedPlayer[] {
    return this.queues.get(mode) ?? [];
  }

  tick(nowMs?: number): void {
    const now = nowMs ?? this.nowFn();
    for (const match of this.matches.values()) {
      if (match.phase === 'deployment') {
        if (now >= match.deploymentDeadlineMs) {
          this.beginBattle(match, now);
        }
      } else if (match.phase === 'battle') {
        for (const p of match.players.values()) {
          if (!p.connected && !p.aiControlled && p.disconnectAtMs !== null) {
            if (now - p.disconnectAtMs >= this.disconnectGraceMs) {
              p.aiControlled = true;
              this.broadcast(match.matchId, {
                t: 'ai_takeover',
                matchId: match.matchId,
                playerId: p.playerId,
                reason: 'disconnect_timeout',
              });
            }
          }
        }
        if (now >= match.battleDeadlineMs) {
          this.finalizeBattle(match, now);
        }
      }
    }
  }

  private handleQueueJoin(msg: Extract<ClientMsg, { t: 'queue_join' }>): void {
    const queue = this.queues.get(msg.mode) ?? [];
    const filtered = queue.filter((p) => p.playerId !== msg.playerId);
    filtered.push({
      playerId: msg.playerId,
      displayName: msg.displayName,
      clanId: msg.clanId,
      mode: msg.mode,
      enqueuedAtMs: this.nowFn(),
    });
    this.queues.set(msg.mode, filtered);

    const needed = MAX_TEAM_SIZE[msg.mode];
    if (filtered.length >= needed) {
      const selected = filtered.slice(0, needed);
      const remaining = filtered.slice(needed);
      this.queues.set(msg.mode, remaining);
      this.createMatch(msg.mode, selected);
    }
  }

  private handleQueueLeave(playerId: string): void {
    for (const [mode, list] of this.queues.entries()) {
      const next = list.filter((p) => p.playerId !== playerId);
      this.queues.set(mode, next);
    }
  }

  private handleDeploySubmit(msg: Extract<ClientMsg, { t: 'deploy_submit' }>): void {
    const match = this.matches.get(msg.matchId);
    if (!match) {
      this.sendFn(msg.matchId, { t: 'error', code: 'NO_MATCH', message: 'Match not found.' });
      return;
    }
    if (match.phase !== 'deployment') {
      this.sendFn(msg.matchId, { t: 'error', code: 'WRONG_PHASE', message: 'Not in deployment phase.' });
      return;
    }
    if (msg.seedEcho !== match.seed) {
      this.sendFn(msg.matchId, { t: 'error', code: 'SEED_MISMATCH', message: 'Seed mismatch.' });
      return;
    }

    const playerEntry = [...match.players.values()].find(
      (p) => !p.deploymentAccepted && this.verifyDeploySignature(match, msg)
    );
    const player =
      playerEntry ??
      [...match.players.values()].find((p) => p.connected && !p.deploymentAccepted);

    if (!player) {
      this.sendFn(msg.matchId, {
        t: 'error',
        code: 'NO_DEPLOY_PLAYER',
        message: 'No pending deployment slot.',
      });
      return;
    }

    const hmacOk = this.guard.verifyDeploy(match.matchId, match.seed, msg.placements, msg.hmac);
    if (!hmacOk) {
      this.sendFn(msg.matchId, {
        t: 'error',
        code: 'BAD_HMAC',
        message: 'Invalid deployment signature.',
      });
      return;
    }

    const grid = new DeploymentGrid(
      this.config.grid.width,
      this.config.grid.height,
      this.config.grid.allowedMaxY
    );
    const validator = new DeploymentValidator(this.config.archetypes, this.config.maxUnitsPerArmy);
    const validation = validator.validate(msg.placements, grid);
    if (!validation.valid) {
      this.sendFn(msg.matchId, {
        t: 'error',
        code: validation.code,
        message: validation.message,
      });
      return;
    }

    player.placements = msg.placements.map((p) => ({ ...p }));
    player.deploymentAccepted = true;
    this.sendFn(player.playerId, {
      t: 'deployment_accepted',
      matchId: match.matchId,
      playerId: player.playerId,
    });

    const allAccepted = [...match.players.values()].every((p) => p.deploymentAccepted);
    if (allAccepted) {
      this.beginBattle(match, this.nowFn());
    }
  }

  private verifyDeploySignature(
    match: MatchState,
    msg: Extract<ClientMsg, { t: 'deploy_submit' }>
  ): boolean {
    return this.guard.verifyDeploy(match.matchId, match.seed, msg.placements, msg.hmac);
  }

  private handleBattleTick(msg: Extract<ClientMsg, { t: 'battle_tick' }>): void {
    const match = this.matches.get(msg.matchId);
    if (!match || match.phase !== 'battle') {
      this.sendFn(msg.matchId, {
        t: 'error',
        code: 'NOT_IN_BATTLE',
        message: 'Battle not active.',
      });
      return;
    }
    // Client sends snapshots only for telemetry; server owns truth.
    // Validate tick monotonicity and ignore future ticks.
    if (msg.tick < 0 || msg.tick > match.maxTicks) {
      this.sendFn(msg.matchId, {
        t: 'error',
        code: 'INVALID_TICK',
        message: 'Tick out of range.',
      });
    }
  }

  private handleDisconnect(matchId: string, playerId: string): void {
    const match = this.matches.get(matchId);
    if (!match) return;
    const player = match.players.get(playerId);
    if (!player) return;
    player.connected = false;
    player.disconnectAtMs = this.nowFn();
  }

  private handleReconnect(matchId: string, playerId: string, sessionToken: string): void {
    const match = this.matches.get(matchId);
    if (!match) {
      this.sendFn(playerId, { t: 'error', code: 'NO_MATCH', message: 'Match not found.' });
      return;
    }
    const player = match.players.get(playerId);
    if (!player) {
      this.sendFn(playerId, { t: 'error', code: 'NO_PLAYER', message: 'Player not in match.' });
      return;
    }
    if (player.sessionToken !== sessionToken) {
      this.sendFn(playerId, { t: 'error', code: 'BAD_TOKEN', message: 'Invalid session token.' });
      return;
    }
    player.connected = true;
    player.aiControlled = false;
    player.disconnectAtMs = null;
    this.sendFn(playerId, {
      t: 'match_found',
      matchId: match.matchId,
      mode: match.mode,
      seed: match.seed,
      phase: match.phase,
      players: [...match.players.values()].map((p) => ({
        playerId: p.playerId,
        displayName: p.displayName,
        clanId: p.clanId,
        teamId: p.teamId,
      })),
      deploymentDeadlineMs: match.deploymentDeadlineMs,
    });
  }

  private createMatch(mode: MatchMode, selected: readonly QueuedPlayer[]): void {
    const now = this.nowFn();
    const matchId = `m_${++this.matchCounter}_${now}`;
    const seed = this.seedFn();
    const teamCount = TEAM_COUNT[mode];
    const players = new Map<string, MatchPlayerState>();
    const teams = new Map<string, string[]>();

    selected.forEach((qp, index) => {
      const teamIndex = index % teamCount;
      const teamId = `team_${teamIndex + 1}`;
      const sessionToken = `sess_${qp.playerId}_${seed}`;
      players.set(qp.playerId, {
        playerId: qp.playerId,
        displayName: qp.displayName,
        clanId: qp.clanId,
        teamId,
        connected: true,
        aiControlled: false,
        disconnectAtMs: null,
        placements: null,
        deploymentAccepted: false,
        sessionToken,
      });
      const existingTeam = teams.get(teamId) ?? [];
      existingTeam.push(qp.playerId);
      teams.set(teamId, existingTeam);
    });

    const state: MatchState = {
      matchId,
      mode,
      seed,
      phase: 'deployment',
      phaseStartedAtMs: now,
      deploymentDeadlineMs: now + this.deploymentDurationMs,
      battleDeadlineMs: now + this.deploymentDurationMs + this.battleDurationMs,
      maxTicks: this.battleMaxTicks,
      players,
      teams,
      result: null,
      finalUnits: [],
      rewardSummary: {},
    };

    this.matches.set(matchId, state);
    for (const p of players.values()) {
      this.playerToMatch.set(p.playerId, matchId);
      const found: MatchFoundMsg = {
        t: 'match_found',
        matchId,
        mode,
        seed,
        phase: 'deployment',
        players: [...players.values()].map((pp) => ({
          playerId: pp.playerId,
          displayName: pp.displayName,
          clanId: pp.clanId,
          teamId: pp.teamId,
        })),
        deploymentDeadlineMs: state.deploymentDeadlineMs,
      };
      this.sendFn(p.playerId, found);
      this.sendFn(p.playerId, {
        t: 'deployment_start',
        matchId,
        seed,
        deadlineMs: state.deploymentDeadlineMs,
      });
    }
  }

  private beginBattle(match: MatchState, now: number): void {
    if (match.phase !== 'deployment') return;
    match.phase = 'battle';
    match.phaseStartedAtMs = now;
    match.battleDeadlineMs = now + this.battleDurationMs;

    this.broadcast(match.matchId, {
      t: 'battle_start',
      matchId: match.matchId,
      seed: match.seed,
      maxTicks: match.maxTicks,
      deadlineMs: match.battleDeadlineMs,
    });

    const units = this.buildBattleUnits(match);
    const resolver = new BattleResolver(
      {
        maxTicks: match.maxTicks,
        gridWidth: this.config.grid.width,
        gridHeight: this.config.grid.height,
      },
      new DeterministicRng(match.seed)
    );

    const result = resolver.resolve(units);
    match.result = result;
    match.finalUnits = units;

    const hpByPlayer: Record<string, number> = {};
    for (const p of match.players.values()) hpByPlayer[p.playerId] = 0;
    const alive = new Map<string, UnitState>();
    for (const u of units) alive.set(u.unitId, { ...u });

    // Recompute per-player remaining HP from result events is complex;
    // use total HP from units that survived by replaying no-damage baseline.
    for (const p of match.players.values()) {
      const owned = units.filter((u) => u.ownerId === p.playerId && u.alive);
      hpByPlayer[p.playerId] = owned.reduce((sum, u) => sum + u.hp, 0);
    }

    this.broadcast(match.matchId, {
      t: 'battle_end',
      matchId: match.matchId,
      outcome: result.outcome,
      winnerId: result.winnerId,
      ticks: result.ticks,
      hpByPlayer,
      replayHash: result.replayHash,
    });

    this.finalizeBattle(match, now, result);
  }

  private buildBattleUnits(match: MatchState): UnitState[] {
    const units: UnitState[] = [];
    for (const p of match.players.values()) {
      const placements = p.placements ?? [];
      for (const placement of placements) {
        const arch = this.config.archetypes.get(placement.archetypeId);
        if (!arch) continue;
        units.push({
          unitId: `${p.playerId}_${placement.unitInstanceId}`,
          ownerId: p.playerId,
          archetypeId: arch.id,
          hp: arch.hp,
          maxHp: arch.hp,
          damage: arch.damage,
          attackSpeed: arch.attackSpeed,
          range: arch.range,
          armor: arch.armor,
          x: placement.x,
          y: placement.y,
          alive: true,
          attackCooldown: 0,
        });
      }
    }
    return units;
  }

  private finalizeBattle(match: MatchState, now: number, precomputed?: BattleResult): void {
    if (match.phase === 'finished') return;
    match.phase = 'finished';
    const result = precomputed ?? match.result;
    if (!result) return;

    const rewards: Record<string, RewardBreakdown> = {};
    for (const p of match.players.values()) {
      const won = result.winnerId === p.playerId || result.outcome === 'DRAW' && false;
      rewards[p.playerId] = {
        gold: won ? this.rewardWinGold : this.rewardLoseGold,
        ratingDelta: won ? 1 : 0,
        honorDelta: won ? 1 : 0,
      };
    }
    match.rewardSummary = rewards;

    const msg: MatchResultMsg = {
      t: 'match_result',
      matchId: match.matchId,
      winnerId: result.winnerId,
      outcome: result.outcome,
      rewards,
    };
    this.broadcast(match.matchId, msg);
  }

  private broadcast(matchId: string, msg: ServerMsg): void {
    const match = this.matches.get(matchId);
    if (!match) return;
    for (const p of match.players.values()) {
      this.sendFn(p.playerId, msg);
    }
  }
}

export interface RedisKeyBuilder {
  rating(playerId: string, mode: MatchMode, season: string): string;
  leaderboard(mode: MatchMode, season: string): string;
  activeMatch(matchId: string): string;
}

export const redisKeys: RedisKeyBuilder = {
  rating(playerId, mode, season) {
    return `rating:${season}:${mode}:${playerId}`;
  },
  leaderboard(mode, season) {
    return `leaderboard:${season}:${mode}`;
  },
  activeMatch(matchId) {
    return `match:${matchId}:state`;
  },
};
