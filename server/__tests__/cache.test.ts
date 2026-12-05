import assert from "node:assert";
import { afterEach, describe, expect, it } from "bun:test";

import { RefreshableLoader, TtlCache, setClockForTests, type AsyncLoader } from "../cache";

type ResolveString = (value: string) => void;

let nowMs = 1_000;
let loadCount = 0;

afterEach(() => {
  setClockForTests(null);
  nowMs = 1_000;
  loadCount = 0;
});

function useFakeClock(): void {
  setClockForTests({ now: () => nowMs });
}

function advanceClock(ms: number): void {
  nowMs += ms;
}

function createLoader(load: AsyncLoader<string>): RefreshableLoader<string> {
  return new RefreshableLoader<string>({ getTtlMs: () => 1_000, load });
}

describe("TtlCache", () => {
  it("reuses an entry until its TTL expires", () => {
    useFakeClock();
    const cache = new TtlCache<string>({ getTtlMs: () => 1_000 });
    cache.set("key", "value");

    advanceClock(999);
    expect(cache.get("key")).toBe("value");

    advanceClock(1);
    expect(cache.get("key")).toBeUndefined();
  });

  it("clears invalidated entries", () => {
    useFakeClock();
    const cache = new TtlCache<string>({ getTtlMs: () => 1_000 });
    cache.set("key", "value");

    cache.delete("key");
    expect(cache.get("key")).toBeUndefined();
  });
});

describe("RefreshableLoader", () => {
  it("reuses a fresh value and reloads after the TTL", async () => {
    useFakeClock();
    const loader = createLoader(async () => {
      loadCount += 1;
      return `load-${loadCount}`;
    });

    expect(await loader.get()).toBe("load-1");
    expect(await loader.get()).toBe("load-1");
    expect(loadCount).toBe(1);

    advanceClock(1_000);
    expect(await loader.get()).toBe("load-2");
    expect(loadCount).toBe(2);
  });

  it("shares one in-flight load between concurrent callers", async () => {
    useFakeClock();
    let resolveLoad: ResolveString | null = null;
    const loader = createLoader(
      () =>
        new Promise<string>((resolve) => {
          loadCount += 1;
          resolveLoad = resolve;
        }),
    );

    const first = loader.get();
    const second = loader.get();
    expect(second).toBe(first);
    expect(loadCount).toBe(1);

    assert(resolveLoad !== null);
    resolveLoad("shared");
    expect(await first).toBe("shared");
    expect(await second).toBe("shared");
  });

  it("forces a reload even while the cached value is fresh", async () => {
    useFakeClock();
    const loader = createLoader(async () => {
      loadCount += 1;
      return `load-${loadCount}`;
    });

    expect(await loader.get()).toBe("load-1");
    expect(await loader.get(true)).toBe("load-2");
    expect(await loader.get()).toBe("load-2");
    expect(loadCount).toBe(2);
  });

  it("joins a forced reload with a load that is already running", async () => {
    useFakeClock();
    let resolveLoad: ResolveString | null = null;
    const loader = createLoader(
      () =>
        new Promise<string>((resolve) => {
          loadCount += 1;
          resolveLoad = resolve;
        }),
    );

    const first = loader.get(true);
    const second = loader.get(true);
    expect(second).toBe(first);
    expect(loadCount).toBe(1);

    assert(resolveLoad !== null);
    resolveLoad("joined");
    expect(await first).toBe("joined");
    expect(await second).toBe("joined");
  });
});
