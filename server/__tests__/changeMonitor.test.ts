import assert from "node:assert";
import { afterEach, describe, expect, spyOn, test } from "bun:test";

import {
  parseWatchMessage,
  ProjectChangeMonitor,
  resolveLivePollInterval,
  resolveReconcileInterval,
  type IMonitoredProject,
} from "../changeMonitor";
import { getProjectChangeSnapshot, resetBeadsCliRunnerForTests, setBeadsCliRunnerForTests } from "../db";
import { FakeJournal, type UnavailableJournalKind } from "./fakeJournal";

const projects: IMonitoredProject[] = [
  { name: "alpha", path: "/p/alpha" },
  { name: "beta", path: "/p/beta" },
];

interface ICreateMonitorOptions {
  signatures?: Map<string, string>;
  journal?: FakeJournal;
  intervalMs?: number;
  reconcileIntervalMs?: number;
}

interface IMonitorHarness {
  monitor: ProjectChangeMonitor<IMonitoredProject>;
  journal: FakeJournal;
  signatures: Map<string, string>;
  snapshotReads: string[];
  changed: string[];
}

const monitors: ProjectChangeMonitor<IMonitoredProject>[] = [];

function unchangedSignatures(): Map<string, string> {
  return new Map([
    ["/p/alpha", "1"],
    ["/p/beta", "1"],
  ]);
}

function createMonitor(options: ICreateMonitorOptions = {}): IMonitorHarness {
  const signatures = options.signatures ?? unchangedSignatures();
  const journal = options.journal ?? new FakeJournal();
  const snapshotReads: string[] = [];
  const changed: string[] = [];
  const monitor = new ProjectChangeMonitor<IMonitoredProject>({
    intervalMs: options.intervalMs ?? 60_000,
    reconcileIntervalMs: options.reconcileIntervalMs ?? 60_000,
    listProjects: () => projects,
    snapshot: async (projectPath) => {
      snapshotReads.push(projectPath);
      const signature = signatures.get(projectPath);
      assert(signature !== undefined, "bd failed");
      return { signature, lastUpdatedAt: `updated-${signature}` };
    },
    readJournal: journal.read,
    onChange: (project) => {
      changed.push(project.name);
    },
  });
  monitors.push(monitor);
  return { monitor, journal, signatures, snapshotReads, changed };
}

const viewer = {};
const otherViewer = {};

describe("ProjectChangeMonitor", () => {
  afterEach(async () => {
    for (const monitor of monitors.splice(0)) {
      await monitor.unwatch(viewer);
      await monitor.unwatch(otherViewer);
    }
  });

  test("reads only the projects being viewed", async () => {
    const { monitor, journal, snapshotReads } = createMonitor();

    await monitor.poll();
    expect(journal.calls).toEqual([]);
    expect(snapshotReads).toEqual([]);

    await monitor.watch(viewer, ["beta"]);
    expect(journal.calls.map((call) => call.path)).toEqual(["/p/beta"]);
    expect(snapshotReads).toEqual(["/p/beta"]);

    journal.calls.length = 0;
    snapshotReads.length = 0;
    await monitor.poll();
    expect(journal.calls).toEqual([{ path: "/p/beta", since: 0, limit: 500 }]);
    expect(snapshotReads).toEqual([]);
  });

  test("baseline drains existing records silently, then emits once per batch including comments", async () => {
    const { monitor, journal, changed } = createMonitor();
    journal.addRecord("/p/alpha", 1, "create");
    journal.addRecord("/p/alpha", 2, "update");

    await monitor.watch(viewer, ["alpha"]);
    expect(changed).toEqual([]);
    expect(journal.calls.map((call) => call.since)).toEqual([0]);

    journal.addRecord("/p/alpha", 3, "comment");
    journal.addRecord("/p/alpha", 4, "update");
    await monitor.poll();
    expect(changed).toEqual(["alpha"]);
    expect(journal.calls.at(-1)?.since).toBe(2);

    journal.calls.length = 0;
    await monitor.poll();
    expect(changed).toEqual(["alpha"]);
    expect(journal.calls[0].since).toBe(4);
  });

  test("drains full pages further without losing the backlog", async () => {
    const { monitor, journal, changed } = createMonitor();
    await monitor.watch(viewer, ["alpha"]);

    for (let seq = 1; seq <= 600; seq += 1) {
      journal.addRecord("/p/alpha", seq);
    }
    journal.calls.length = 0;
    await monitor.poll();

    expect(changed).toEqual(["alpha"]);
    expect(journal.calls.map((call) => call.since)).toEqual([0, 500]);

    journal.calls.length = 0;
    journal.addRecord("/p/alpha", 601);
    await monitor.poll();
    expect(journal.calls).toEqual([{ path: "/p/alpha", since: 600, limit: 500 }]);
  });

  test("notices on return a change made while nobody was viewing the project", async () => {
    const { monitor, journal, changed } = createMonitor();

    await monitor.watch(viewer, ["alpha"]);
    await monitor.unwatch(viewer);
    journal.addRecord("/p/alpha", 1);
    await monitor.watch(viewer, ["alpha"]);

    expect(changed).toEqual(["alpha"]);
  });

  test("covers every viewer's projects until that viewer leaves", async () => {
    const { monitor, journal } = createMonitor();

    await monitor.watch(viewer, ["alpha"]);
    await monitor.watch(otherViewer, ["beta"]);
    await monitor.unwatch(viewer);
    journal.calls.length = 0;
    await monitor.poll();

    expect(journal.calls.map((call) => call.path)).toEqual(["/p/beta"]);
  });

  test("keeps polling on the interval until nothing is viewed", async () => {
    const { monitor, journal } = createMonitor({ intervalMs: 5 });

    await monitor.watch(viewer, ["alpha"]);
    await Bun.sleep(30);
    expect(journal.calls.length).toBeGreaterThan(1);

    await monitor.unwatch(viewer);
    const callsWhenLeft = journal.calls.length;
    await Bun.sleep(30);
    expect(journal.calls).toHaveLength(callsWhenLeft);
  });

  test("keeps watching the other projects when one fails, and reports the failure once", async () => {
    const reportError = spyOn(console, "error").mockImplementation(() => {});
    const { monitor, journal, changed } = createMonitor();
    journal.addRecord("/p/alpha", 1);
    journal.fail("/p/beta");

    await monitor.watch(viewer, ["alpha", "beta"]);
    expect(reportError).toHaveBeenCalledTimes(1);

    journal.addRecord("/p/alpha", 2);
    await monitor.poll();

    expect(changed).toEqual(["alpha"]);
    expect(reportError).toHaveBeenCalledTimes(1);
    reportError.mockRestore();
  });

  test("advances to head and emits once when the checkpoint was truncated", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const { monitor, journal, changed } = createMonitor();
    await monitor.watch(viewer, ["alpha"]);

    journal.calls.length = 0;
    journal.forceNext("/p/alpha", { kind: "truncated", since: 0, floor: 10, head: 50 });
    await monitor.poll();

    expect(changed).toEqual(["alpha"]);
    expect(warn).toHaveBeenCalledTimes(1);

    journal.calls.length = 0;
    await monitor.poll();
    expect(journal.calls).toEqual([{ path: "/p/alpha", since: 50, limit: 500 }]);
    warn.mockRestore();
  });

  test.each<UnavailableJournalKind>(["disabled", "unsupported"])(
    "falls back to snapshot polling when the journal is %s",
    async (kind) => {
      const warn = spyOn(console, "warn").mockImplementation(() => {});
      const { monitor, journal, signatures, snapshotReads, changed } = createMonitor();
      journal.setUnavailable("/p/alpha", kind);

      await monitor.watch(viewer, ["alpha"]);
      expect(changed).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);

      signatures.set("/p/alpha", "2");
      journal.calls.length = 0;
      snapshotReads.length = 0;
      await monitor.poll();

      expect(snapshotReads).toEqual(["/p/alpha"]);
      expect(journal.calls).toEqual([]);
      expect(changed).toEqual(["alpha"]);
      warn.mockRestore();
    },
  );

  test("periodic reconciliation detects unjournaled changes and resets the cursor", async () => {
    const { monitor, journal, signatures, changed } = createMonitor({ reconcileIntervalMs: 15 });
    journal.addRecord("/p/alpha", 1);
    await monitor.watch(viewer, ["alpha"]);
    expect(changed).toEqual([]);

    await Bun.sleep(25);
    signatures.set("/p/alpha", "2");
    journal.calls.length = 0;
    await monitor.poll();

    expect(changed).toEqual(["alpha"]);
    expect(journal.calls).toEqual([]);

    journal.calls.length = 0;
    await monitor.poll();
    expect(journal.calls[0]).toEqual({ path: "/p/alpha", since: 0, limit: 500 });
  });

  test("recovers from a journal reset after reconciliation", async () => {
    const { monitor, journal, signatures, changed } = createMonitor({ reconcileIntervalMs: 15 });
    for (let seq = 1; seq <= 5; seq += 1) {
      journal.addRecord("/p/alpha", seq);
    }
    await monitor.watch(viewer, ["alpha"]);

    await Bun.sleep(25);
    journal.recordsByPath.set("/p/alpha", [
      { seq: 1, op: "create", issue_id: "bd-1", issue: {} },
      { seq: 2, op: "update", issue_id: "bd-1", issue: {} },
    ]);
    signatures.set("/p/alpha", "2");
    await monitor.poll();
    expect(changed).toEqual(["alpha"]);

    journal.calls.length = 0;
    changed.length = 0;
    journal.addRecord("/p/alpha", 3);
    await monitor.poll();
    expect(journal.calls[0].since).toBe(0);
    expect(changed).toEqual(["alpha"]);

    journal.calls.length = 0;
    journal.addRecord("/p/alpha", 4);
    await monitor.poll();
    expect(journal.calls[0].since).toBe(3);
  });

  test("never polls when the interval is 0", async () => {
    const { monitor, journal, snapshotReads } = createMonitor({ intervalMs: 0 });

    await monitor.watch(viewer, ["alpha"]);
    await Bun.sleep(5);

    expect(journal.calls).toEqual([]);
    expect(snapshotReads).toEqual([]);
  });

  test("reads watch messages and ignores anything else", () => {
    expect(parseWatchMessage('{"type":"watch-projects","projects":["alpha",3]}')).toEqual(["alpha"]);
    expect(parseWatchMessage('{"type":"watch-projects","projects":[]}')).toEqual([]);
    expect(parseWatchMessage('{"type":"watch-projects","projects":"alpha"}')).toBeNull();
    expect(parseWatchMessage('{"type":"other","projects":[]}')).toBeNull();
    expect(parseWatchMessage("null")).toBeNull();
    expect(parseWatchMessage("not json")).toBeNull();
  });

  test("reads the poll interval setting", () => {
    expect(resolveLivePollInterval(undefined)).toBe(10_000);
    expect(resolveLivePollInterval("0")).toBe(0);
    expect(resolveLivePollInterval("5")).toBe(1_000);
    expect(resolveLivePollInterval("30000")).toBe(30_000);
    expect(resolveLivePollInterval("soon")).toBe(10_000);
  });

  test("reads the reconcile interval setting", () => {
    expect(resolveReconcileInterval(undefined)).toBe(60_000);
    expect(resolveReconcileInterval("0")).toBe(0);
    expect(resolveReconcileInterval("5")).toBe(1_000);
    expect(resolveReconcileInterval("120000")).toBe(120_000);
    expect(resolveReconcileInterval("soon")).toBe(60_000);
  });
});

describe("getProjectChangeSnapshot", () => {
  afterEach(() => resetBeadsCliRunnerForTests());

  function respondWith(issues: object[]): void {
    setBeadsCliRunnerForTests(async () => ({ exitCode: 0, stdout: JSON.stringify(issues), stderr: "" }));
  }

  test("changes with details that leave updated_at alone, and reports the latest change", async () => {
    const issue = { id: "a-1", title: "A", updated_at: "2026-03-01T00:00:00Z" };
    respondWith([issue, { id: "a-2", title: "B", updated_at: "2026-03-02T00:00:00Z" }]);
    const before = await getProjectChangeSnapshot("/p/alpha");

    respondWith([
      { ...issue, labels: ["ui"] },
      { id: "a-2", title: "B", updated_at: "2026-03-02T00:00:00Z" },
    ]);
    const after = await getProjectChangeSnapshot("/p/alpha");

    expect(before.lastUpdatedAt).toBe("2026-03-02T00:00:00Z");
    expect(after.signature).not.toBe(before.signature);
  });
});
