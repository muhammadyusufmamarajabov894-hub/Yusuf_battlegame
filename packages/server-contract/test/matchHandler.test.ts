import { describe, it, expect, beforeEach } from 'vitest';
import type { UnitArchetype } from '@ironbanner/core-sim';
import { MatchHandler, redisKeys } from '../src/matchHandler';
import type { MatchHandlerConfig, SendFn } from '../src/matchHandler';
import { AntiCheatGuard, signDeployment, verifyDeploymentHmac } from '../src/antiCheat';
import { parseClientMsg } from '../src/protocol';
import type { ServerMsg } from '../src/protocol';

const SECRET = 'test-hmac-secret';

const archetypes = new Map<string, UnitArchetype>([
  [
    'infantry',
    {
      id: 'infantry',
      displayName: 'Infantry',
      hp: 100,
      damage: 10,
      attackSpeed: 5,
      range: 1,
      moveSpeed: 1000,
      armor: 0,
      cost: 1,
      footprint: { w: 1, h: 1 },
      role: 'melee',
    },
  ],
  [
    'archer',
    {
      id: 'archer',
      displayName: 'Archer',
      hp: 80,
      damage: 12,
      attackSpeed: 7,
      range: 4,
      moveSpeed: 950,
      armor: 0,
      cost: 2,
      footprint: { w: 1, h: 1 },
      role: 'ranged',
    },
  ],
]);

function makeConfig(nowFn: () => number): MatchHandlerConfig {
  return {
    archetypes,
    maxUnitsPerArmy: 15,
    grid: { width: 20, height: 12, allowedMaxY: 5 },
    deploymentDurationMs: 30_000,
    battleDurationMs: 120_000,
    battleMaxTicks: 60,
    disconnectGraceMs: 5_000,
    hmacSecret: SECRET,
    nowFn,
    seedFn: () => 'test-seed-1',
    rewardWinGold: 150,
    rewardLoseGold: 20,
  };
}

function collectSends(): { sends: Array<{ playerId: string; msg: ServerMsg }>; send: SendFn } {
  const sends: Array<{ playerId: string; msg: ServerMsg }> = [];
  const send: SendFn = (playerId, msg) => {
    sends.push({ playerId, msg });
  };
  return { sends, send };
}

describe('protocol parsing', () => {
  it('parses queue_join', () => {
    const res = parseClientMsg({
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'empire',
      displayName: 'Alpha',
      playerId: 'p1',
    });
    expect(res.ok).toBe(true);
  });

  it('rejects invalid mode', () => {
    const res = parseClientMsg({
      t: 'queue_join',
      mode: 'invalid_mode',
      clanId: 'empire',
      displayName: 'Alpha',
      playerId: 'p1',
    });
    expect(res.ok).toBe(false);
  });

  it('rejects malformed deploy placements', () => {
    const res = parseClientMsg({
      t: 'deploy_submit',
      matchId: 'm1',
      playerId: 'p1',
      seedEcho: 'seed',
      placements: [{ unitInstanceId: 'u1', archetypeId: 'infantry', x: 'bad', y: 1 }],
      hmac: 'abc',
    });
    expect(res.ok).toBe(false);
  });

  it('parses ping', () => {
    const res = parseClientMsg({ t: 'ping', ts: 123 });
    expect(res.ok).toBe(true);
  });
});

describe('anti-cheat', () => {
  it('signs and verifies deployment HMAC', () => {
    const placements = [{ unitInstanceId: 'u1', archetypeId: 'infantry', x: 1, y: 1 }];
    const sig = signDeployment(SECRET, 'm1', 'seed', placements);
    expect(verifyDeploymentHmac(SECRET, 'm1', 'seed', placements, sig)).toBe(true);
    expect(verifyDeploymentHmac(SECRET, 'm1', 'seed', placements, 'deadbeef')).toBe(false);
  });

  it('rate limits after 20 messages/sec', () => {
    let now = 1_000;
    const guard = new AntiCheatGuard({ hmacSecret: SECRET, nowFn: () => now });
    for (let i = 0; i < 20; i++) {
      expect(guard.checkRate('sess')).toBe(true);
    }
    expect(guard.checkRate('sess')).toBe(false);
    now += 1001;
    expect(guard.checkRate('sess')).toBe(true);
  });

  it('detects tampered replay hash', () => {
    const guard = new AntiCheatGuard({ hmacSecret: SECRET });
    expect(guard.verifyReplay('abcdef', 'abcdef')).toBe(true);
    expect(guard.verifyReplay('abcdef', 'abcdeg')).toBe(false);
    expect(guard.verifyReplay('abc', 'abcdef')).toBe(false);
  });
});

describe('MatchHandler queue and deployment', () => {
  let now = 10_000;

  beforeEach(() => {
    now = 10_000;
  });

  it('matches two players in duel_2vs and creates deployment phase', () => {
    const { sends, send } = collectSends();
    const handler = new MatchHandler(makeConfig(() => now), send);

    handler.handleMessage('p1', {
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'empire',
      displayName: 'Alpha',
      playerId: 'p1',
    });
    handler.handleMessage('p2', {
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'orcs',
      displayName: 'Beta',
      playerId: 'p2',
    });

    const found = sends.filter((s) => s.msg.t === 'match_found');
    expect(found.length).toBe(2);
    const matchId = (found[0]?.msg as Extract<ServerMsg, { t: 'match_found' }>).matchId;
    const match = handler.getMatch(matchId);
    expect(match?.phase).toBe('deployment');
    expect(match?.players.size).toBe(2);
  });

  it('accepts valid deployment with HMAC and begins battle', () => {
    const { sends, send } = collectSends();
    const handler = new MatchHandler(makeConfig(() => now), send);

    handler.handleMessage('p1', {
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'empire',
      displayName: 'Alpha',
      playerId: 'p1',
    });
    handler.handleMessage('p2', {
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'orcs',
      displayName: 'Beta',
      playerId: 'p2',
    });

    const found = sends.find((s) => s.msg.t === 'match_found');
    const matchId = (found?.msg as Extract<ServerMsg, { t: 'match_found' }>).matchId;
    const seed = (found?.msg as Extract<ServerMsg, { t: 'match_found' }>).seed;
    const match = handler.getMatch(matchId);
    expect(match).toBeTruthy();

    const p1Placements = [{ unitInstanceId: 'u1', archetypeId: 'infantry', x: 1, y: 1 }];
    const p1Hmac = signDeployment(SECRET, matchId, seed, p1Placements);
    handler.handleMessage('p1', {
      t: 'deploy_submit',
      matchId,
      playerId: 'p1',
      seedEcho: seed,
      placements: p1Placements,
      hmac: p1Hmac,
    });

    const p2Placements = [{ unitInstanceId: 'u2', archetypeId: 'infantry', x: 1, y: 8 }];
    const p2Hmac = signDeployment(SECRET, matchId, seed, p2Placements);
    handler.handleMessage('p2', {
      t: 'deploy_submit',
      matchId,
      playerId: 'p2',
      seedEcho: seed,
      placements: p2Placements,
      hmac: p2Hmac,
    });

    const accepted = sends.filter((s) => s.msg.t === 'deployment_accepted');
    expect(accepted.length).toBe(2);
    const started = sends.filter((s) => s.msg.t === 'battle_start');
    expect(started.length).toBeGreaterThan(0);
  });

  it('rejects deployment with bad HMAC', () => {
    const { sends, send } = collectSends();
    const handler = new MatchHandler(makeConfig(() => now), send);
    handler.handleMessage('p1', {
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'empire',
      displayName: 'Alpha',
      playerId: 'p1',
    });
    handler.handleMessage('p2', {
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'orcs',
      displayName: 'Beta',
      playerId: 'p2',
    });
    const found = sends.find((s) => s.msg.t === 'match_found');
    const matchId = (found?.msg as Extract<ServerMsg, { t: 'match_found' }>).matchId;
    const seed = (found?.msg as Extract<ServerMsg, { t: 'match_found' }>).seed;

    const placements = [{ unitInstanceId: 'u1', archetypeId: 'infantry', x: 1, y: 1 }];
    handler.handleMessage('p1', {
      t: 'deploy_submit',
      matchId,
      playerId: 'p1',
      seedEcho: seed,
      placements,
      hmac: 'badhmac',
    });

    const errors = sends.filter((s) => s.msg.t === 'error');
    expect(errors.some((e) => (e.msg as Extract<ServerMsg, { t: 'error' }>).code === 'BAD_HMAC')).toBe(true);
  });
});

describe('MatchHandler disconnect and AI takeover', () => {
  it('marks player AI-controlled after grace period and allows reconnect', () => {
    let now = 10_000;
    const { sends, send } = collectSends();
    const handler = new MatchHandler(makeConfig(() => now), send);

    handler.handleMessage('p1', {
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'empire',
      displayName: 'Alpha',
      playerId: 'p1',
    });
    handler.handleMessage('p2', {
      t: 'queue_join',
      mode: 'duel_2vs',
      clanId: 'orcs',
      displayName: 'Beta',
      playerId: 'p2',
    });
    const found = sends.find((s) => s.msg.t === 'match_found');
    const matchId = (found?.msg as Extract<ServerMsg, { t: 'match_found' }>).matchId;
    const seed = (found?.msg as Extract<ServerMsg, { t: 'match_found' }>).seed;
    const match = handler.getMatch(matchId);
    expect(match).toBeTruthy();

    const p1Placements = [{ unitInstanceId: 'u1', archetypeId: 'infantry', x: 1, y: 1 }];
    handler.handleMessage('p1', {
      t: 'deploy_submit',
      matchId,
      playerId: 'p1',
      seedEcho: seed,
      placements: p1Placements,
      hmac: signDeployment(SECRET, matchId, seed, p1Placements),
    });
    const p2Placements = [{ unitInstanceId: 'u2', archetypeId: 'infantry', x: 1, y: 8 }];
    handler.handleMessage('p2', {
      t: 'deploy_submit',
      matchId,
      playerId: 'p2',
      seedEcho: seed,
      placements: p2Placements,
      hmac: signDeployment(SECRET, matchId, seed, p2Placements),
    });

    handler.handleMessage('p1', { t: 'disconnect', matchId, playerId: 'p1' });
    now += 5_500;
    handler.tick(now);

    const aiMsgs = sends.filter((s) => s.msg.t === 'ai_takeover');
    expect(aiMsgs.length).toBe(1);
    expect((aiMsgs[0]?.msg as Extract<ServerMsg, { t: 'ai_takeover' }>).playerId).toBe('p1');

    const state = handler.getMatch(matchId);
    const p1State = state?.players.get('p1');
    expect(p1State?.aiControlled).toBe(true);

    const token = p1State?.sessionToken ?? '';
    handler.handleMessage('p1', {
      t: 'reconnect',
      matchId,
      playerId: 'p1',
      sessionToken: token,
    });
    const reconnected = handler.getMatch(matchId)?.players.get('p1');
    expect(reconnected?.connected).toBe(true);
    expect(reconnected?.aiControlled).toBe(false);
  });

  it('builds Redis keys with season and mode', () => {
    expect(redisKeys.rating('p1', 'duel_2vs', 's2025')).toBe('rating:s2025:duel_2vs:p1');
    expect(redisKeys.leaderboard('duel_2vs', 's2025')).toBe('leaderboard:s2025:duel_2vs');
    expect(redisKeys.activeMatch('m1')).toBe('match:m1:state');
  });
});
