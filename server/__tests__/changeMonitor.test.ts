import assert from "node:assert";
import { afterEach, describe, expect, spyOn, test } from "bun:test";

import {
  parseWatchMessage,
  ProjectChangeMonitor,
  resolveLivePollInterval,
  type IMonitoredProject,
} from "../changeMonitor";
import { getProjectChangeSnapshot, resetBeadsCliRunnerForTests, setBeadsCliRunnerForTests } from "../db";

const projects: IMonitoredProject[] = [
  { name: "alpha", path: "/p/alpha" },
  { name: "beta", path: "/p/beta" },
];

const monitors: ProjectChangeMonitor<IMonitoredProject>[] = [];

function createMonitor(signatures: Map<string, string>, intervalMs = 60_000) {
  const reads: string[] = [];
  const changed: string[] = [];
  const monitor = new ProjectChangeMonitor<IMonitoredProject>({
    intervalMs,
    listProjects: () => projects,
    readSignature: async (projectPath) => {
      reads.push(projectPath);
      const signature = signatures.get(projectPath);
      assert(signature !== undefined, "bd failed");
      return signature;
    },
    onChange: (project) => {
      changed.push(project.name);
    },
  });
  monitors.push(monitor);
  return { monitor, reads, changed };
}

function unchangedSignatures(): Map<string, string> {
  return new Map([
    ["/p/alpha", "1"],
    ["/p/beta", "1"],
  ]);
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
    const { monitor, reads } = createMonitor(unchangedSignatures());

    await monitor.poll();
    expect(reads).toEqual([]);

    await monitor.watch(viewer, ["beta"]);
    await monitor.poll();
    expect(reads).toEqual(["/p/beta", "/p/beta"]);
  });

  test("reports only projects whose signature changed since the last reading", async () => {
    const signatures = unchangedSignatures();
    const { monitor, changed } = createMonitor(signatures);

    await monitor.watch(viewer, ["alpha", "beta"]);
    await monitor.poll();
    expect(changed).toEqual([]);

    signatures.set("/p/beta", "2");
    await monitor.poll();
    expect(changed).toEqual(["beta"]);
  });

  test("covers every viewer's projects until that viewer leaves", async () => {
    const { monitor, reads } = createMonitor(unchangedSignatures());

    await monitor.watch(viewer, ["alpha"]);
    await monitor.watch(otherViewer, ["beta"]);
    await monitor.unwatch(viewer);
    reads.length = 0;
    await monitor.poll();

    expect(reads).toEqual(["/p/beta"]);
  });

  test("notices on return a change made while nobody was viewing the project", async () => {
    const signatures = unchangedSignatures();
    const { monitor, changed } = createMonitor(signatures);

    await monitor.watch(viewer, ["alpha"]);
    await monitor.watch(viewer, ["beta"]);
    signatures.set("/p/alpha", "2");
    await monitor.watch(viewer, ["alpha"]);

    expect(changed).toEqual(["alpha"]);
  });

  test("keeps polling on the interval until nothing is viewed", async () => {
    const { monitor, reads } = createMonitor(unchangedSignatures(), 5);

    await monitor.watch(viewer, ["alpha"]);
    await Bun.sleep(30);
    expect(reads.length).toBeGreaterThan(1);

    await monitor.unwatch(viewer);
    const readsWhenLeft = reads.length;
    await Bun.sleep(30);
    expect(reads).toHaveLength(readsWhenLeft);
  });

  test("keeps watching the other projects when one fails, and reports the failure once", async () => {
    const reportError = spyOn(console, "error").mockImplementation(() => {});
    const signatures = new Map([["/p/alpha", "1"]]);
    const { monitor, changed } = createMonitor(signatures);

    await monitor.watch(viewer, ["alpha", "beta"]);
    signatures.set("/p/alpha", "2");
    await monitor.poll();

    expect(changed).toEqual(["alpha"]);
    expect(reportError).toHaveBeenCalledTimes(1);
    reportError.mockRestore();
  });

  test("never polls when the interval is 0", async () => {
    const { monitor, reads } = createMonitor(unchangedSignatures(), 0);

    await monitor.watch(viewer, ["alpha"]);
    await Bun.sleep(5);

    expect(reads).toEqual([]);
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
