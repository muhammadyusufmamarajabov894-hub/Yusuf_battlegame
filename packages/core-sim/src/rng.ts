/**
 * Deterministic PCG32 pseudo-random number generator.
 *
 * Same seed => identical sequence on every JS runtime (browser, Node, WebView).
 * Uses BigInt internally to avoid 64-bit overflow ambiguity.
 */
export class DeterministicRng {
  private state: bigint;
  private readonly inc: bigint;

  constructor(seed: bigint | number | string) {
    const s = DeterministicRng.normalizeSeed(seed);
    this.inc = ((s << 1n) | 1n) & 0xffffffffffffffffn;
    this.state = 0n;
    this.nextUInt();
    this.state = (this.state + s) & 0xffffffffffffffffn;
    this.nextUInt();
  }

  private static normalizeSeed(seed: bigint | number | string): bigint {
    if (typeof seed === 'bigint') {
      return seed & 0xffffffffffffffffn;
    }
    if (typeof seed === 'number') {
      if (!Number.isFinite(seed)) {
        throw new Error('RNG seed must be a finite number');
      }
      return BigInt(Math.trunc(seed)) & 0xffffffffffffffffn;
    }
    if (typeof seed === 'string') {
      let h = 0xcbf29ce484222325n;
      for (let i = 0; i < seed.length; i++) {
        h ^= BigInt(seed.charCodeAt(i));
        h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
      }
      return h;
    }
    throw new Error('Unsupported seed type');
  }

  nextUInt(): number {
    const old = this.state;
    this.state = (old * 6364136223846793005n + this.inc) & 0xffffffffffffffffn;
    const xorshifted = Number((((old >> 18n) ^ old) >> 27n) & 0xffffffffn);
    const rot = Number((old >> 59n) & 31n);
    return ((xorshifted >>> rot) | (xorshifted << ((-rot) & 31))) >>> 0;
  }

  nextInt(minInclusive: number, maxExclusive: number): number {
    if (!Number.isInteger(minInclusive) || !Number.isInteger(maxExclusive)) {
      throw new Error('nextInt bounds must be integers');
    }
    if (maxExclusive <= minInclusive) {
      throw new Error(`Invalid range: [${minInclusive}, ${maxExclusive})`);
    }
    const range = maxExclusive - minInclusive;
    return minInclusive + (this.nextUInt() % range);
  }

  nextFloat(): number {
    return this.nextUInt() / 4294967296;
  }

  clone(): DeterministicRng {
    const copy = Object.create(DeterministicRng.prototype) as DeterministicRng;
    (copy as unknown as { state: bigint; inc: bigint }).state = this.state;
    (copy as unknown as { state: bigint; inc: bigint }).inc = this.inc;
    return copy;
  }
}
