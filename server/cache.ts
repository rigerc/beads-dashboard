/**
 * Small caching helpers shared by the server modules.
 *
 * Both helpers read their TTL through a getter and the current time through a
 * shared clock, so tests can shorten a TTL or advance time without rebuilding
 * the cache instances.
 */

export interface IClock {
  now(): number;
}

export type TtlGetter = () => number;
export type AsyncLoader<TValue> = () => Promise<TValue>;

const systemClock: IClock = { now: () => Date.now() };

let activeClock: IClock = systemClock;

export function getNowMs(): number {
  return activeClock.now();
}

/** Replaces the process clock for tests; pass null to restore the system clock. */
export function setClockForTests(clock: IClock | null): void {
  activeClock = clock ?? systemClock;
}

export interface ITtlCacheOptions {
  /** Read on every lookup so tests can change the TTL in place. */
  getTtlMs: TtlGetter;
}

interface ITtlCacheEntry<TValue> {
  value: TValue;
  storedAt: number;
}

/** A keyed cache whose entries expire independently after the configured TTL. */
export class TtlCache<TValue> {
  private readonly entries = new Map<string, ITtlCacheEntry<TValue>>();
  private readonly getTtlMs: TtlGetter;

  constructor(options: ITtlCacheOptions) {
    this.getTtlMs = options.getTtlMs;
  }

  get(key: string): TValue | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return undefined;
    }

    if (getNowMs() - entry.storedAt >= this.getTtlMs()) {
      this.entries.delete(key);
      return undefined;
    }

    return entry.value;
  }

  set(key: string, value: TValue): void {
    this.entries.set(key, { value, storedAt: getNowMs() });
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}

export interface IRefreshableLoaderOptions<TValue> {
  getTtlMs: TtlGetter;
  load: AsyncLoader<TValue>;
}

interface IRefreshableLoaderEntry<TValue> {
  value: TValue;
  loadedAt: number;
}

/**
 * A single-value cache for an expensive async load.
 *
 * Concurrent callers share one in-flight load instead of starting their own,
 * and a forced load skips the freshness check while still joining a load that
 * is already running.
 */
export class RefreshableLoader<TValue> {
  private readonly getTtlMs: TtlGetter;
  private readonly load: AsyncLoader<TValue>;
  private entry: IRefreshableLoaderEntry<TValue> | null = null;
  private inFlight: Promise<TValue> | null = null;

  constructor(options: IRefreshableLoaderOptions<TValue>) {
    this.getTtlMs = options.getTtlMs;
    this.load = options.load;
  }

  /** The last successfully loaded value, regardless of its age. */
  peek(): TValue | null {
    return this.entry === null ? null : this.entry.value;
  }

  isFresh(): boolean {
    return this.entry !== null && getNowMs() - this.entry.loadedAt < this.getTtlMs();
  }

  get(force = false): Promise<TValue> {
    if (!force && this.entry !== null && this.isFresh()) {
      return Promise.resolve(this.entry.value);
    }

    if (this.inFlight !== null) {
      return this.inFlight;
    }

    const loadPromise = this.load()
      .then((value) => {
        this.entry = { value, loadedAt: getNowMs() };
        return value;
      })
      .finally(() => {
        if (this.inFlight === loadPromise) {
          this.inFlight = null;
        }
      });

    this.inFlight = loadPromise;
    return loadPromise;
  }
}
