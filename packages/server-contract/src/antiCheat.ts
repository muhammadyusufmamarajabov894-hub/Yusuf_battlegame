import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Placement } from '@ironbanner/core-sim';

export interface RateLimitState {
  windowStartMs: number;
  count: number;
}

export class RateLimiter {
  private readonly state = new Map<string, RateLimitState>();

  constructor(
    private readonly maxMessagesPerSecond: number = 20,
    private readonly nowFn: () => number = () => Date.now()
  ) {
    if (maxMessagesPerSecond <= 0) {
      throw new Error('maxMessagesPerSecond must be positive');
    }
  }

  allow(sessionId: string): boolean {
    const now = this.nowFn();
    const existing = this.state.get(sessionId);
    if (!existing || now - existing.windowStartMs >= 1000) {
      this.state.set(sessionId, { windowStartMs: now, count: 1 });
      return true;
    }
    if (existing.count >= this.maxMessagesPerSecond) {
      return false;
    }
    existing.count += 1;
    return true;
  }

  reset(sessionId: string): void {
    this.state.delete(sessionId);
  }

  clear(): void {
    this.state.clear();
  }
}

export function buildDeploymentPayload(
  matchId: string,
  seed: string,
  placements: readonly Placement[]
): string {
  const normalized = [...placements]
    .map((p) => ({
      unitInstanceId: p.unitInstanceId,
      archetypeId: p.archetypeId,
      x: p.x,
      y: p.y,
    }))
    .sort((a, b) => {
      const c = a.unitInstanceId.localeCompare(b.unitInstanceId);
      if (c !== 0) return c;
      const c2 = a.archetypeId.localeCompare(b.archetypeId);
      if (c2 !== 0) return c2;
      if (a.x !== b.x) return a.x - b.x;
      return a.y - b.y;
    });
  return `${matchId}|${seed}|${JSON.stringify(normalized)}`;
}

export function signDeployment(
  secret: string,
  matchId: string,
  seed: string,
  placements: readonly Placement[]
): string {
  const payload = buildDeploymentPayload(matchId, seed, placements);
  return createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyDeploymentHmac(
  secret: string,
  matchId: string,
  seed: string,
  placements: readonly Placement[],
  providedHmac: string
): boolean {
  if (!providedHmac || typeof providedHmac !== 'string') return false;
  const expected = signDeployment(secret, matchId, seed, placements);
  const expectedBuf = Buffer.from(expected, 'hex');
  let providedBuf: Buffer;
  try {
    providedBuf = Buffer.from(providedHmac, 'hex');
  } catch {
    return false;
  }
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

export function verifyReplayHash(
  clientHash: string,
  serverHash: string
): boolean {
  if (!clientHash || !serverHash) return false;
  if (clientHash.length !== serverHash.length) return false;
  try {
    return timingSafeEqual(
      Buffer.from(clientHash, 'utf8'),
      Buffer.from(serverHash, 'utf8')
    );
  } catch {
    return false;
  }
}

export interface AntiCheatOptions {
  hmacSecret: string;
  maxMessagesPerSecond?: number;
  nowFn?: () => number;
}

export class AntiCheatGuard {
  readonly rateLimiter: RateLimiter;
  private readonly secret: string;

  constructor(opts: AntiCheatOptions) {
    if (!opts.hmacSecret) {
      throw new Error('hmacSecret is required');
    }
    this.secret = opts.hmacSecret;
    this.rateLimiter = new RateLimiter(
      opts.maxMessagesPerSecond ?? 20,
      opts.nowFn ?? (() => Date.now())
    );
  }

  checkRate(sessionId: string): boolean {
    return this.rateLimiter.allow(sessionId);
  }

  verifyDeploy(
    matchId: string,
    seed: string,
    placements: readonly Placement[],
    hmac: string
  ): boolean {
    return verifyDeploymentHmac(this.secret, matchId, seed, placements, hmac);
  }

  signDeploy(
    matchId: string,
    seed: string,
    placements: readonly Placement[]
  ): string {
    return signDeployment(this.secret, matchId, seed, placements);
  }

  verifyReplay(clientHash: string, serverHash: string): boolean {
    return verifyReplayHash(clientHash, serverHash);
  }
}
