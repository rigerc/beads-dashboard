import assert from "node:assert";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";

import {
  addIssueLabel,
  clearProjectScanCache,
  createIssue,
  getAllLabels,
  getBlockedIssues,
  getDetailedProjectStats,
  getProjectIssues,
  getProjectStats,
  getProjectStatusSummaries,
  getProjectStatusSummary,
  getReadyIssues,
  refreshProjectSummary,
  resetBeadsCliRunnerForTests,
  resetProjectCachesForTests,
  scanForProjects,
  scanProjectDirectoryCached,
  setBeadsCliRunnerForTests,
  setProjectCacheTtlsForTests,
  toggleIssuePinned,
  updateIssueNotes,
  updateIssueStatus,
  type IProject,
} from "../db";
import { setClockForTests } from "../cache";
import type { BeadsCliExecutionResult, BeadsCliRunner } from "../getIssueFromBeadsCli";

interface IRecordedCommand {
  cwd: string;
  args: string[];
}

const tempPaths: string[] = [];

afterEach(() => {
  resetBeadsCliRunnerForTests();
  resetProjectCachesForTests();
  setClockForTests(null);

  for (const tempPath of tempPaths.splice(0, tempPaths.length)) {
    rmSync(tempPath, { recursive: true, force: true });
  }
});

function createTempRoot(): string {
  const tempDir = join(process.cwd(), ".tmp");
  mkdirSync(tempDir, { recursive: true });

  const rootPath = mkdtempSync(join(tempDir, "beads-dashboard-cli-"));
  tempPaths.push(rootPath);
  return rootPath;
}

function commandKey(cwd: string, args: string[]): string {
  return `${cwd} :: ${args.join(" ")}`;
}

function createRunner(
  outputs: Map<string, BeadsCliExecutionResult>,
  recordedCommands: IRecordedCommand[],
): BeadsCliRunner {
  return async (args, cwd) => {
    recordedCommands.push({ cwd, args });
    const output = outputs.get(commandKey(cwd, args));
    assert(output, `Missing fake bd output for ${commandKey(cwd, args)}`);
    return output;
  };
}

function createSequenceRunner(
  outputs: Map<string, BeadsCliExecutionResult[]>,
  recordedCommands: IRecordedCommand[],
): BeadsCliRunner {
  return async (args, cwd) => {
    recordedCommands.push({ cwd, args });
    const key = commandKey(cwd, args);
    const queue = outputs.get(key);
    assert(queue, `Missing fake bd output for ${key}`);
    const output = queue.shift();
    assert(output, `Missing fake bd output for ${key}`);
    return output;
  };
}

function success(stdout: string): BeadsCliExecutionResult {
  return { exitCode: 0, stdout, stderr: "" };
}

function failure(): BeadsCliExecutionResult {
  return { exitCode: 1, stdout: "", stderr: "not a beads project" };
}

describe("getProjectStats", () => {
  it("skips the last-updated bd list when includeLastUpdatedAt is false", async () => {
    const projectPath = createTempRoot();
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [
        commandKey(projectPath, ["status", "--json"]),
        success(JSON.stringify({ schema_version: 1, summary: { total_issues: 3, closed_issues: 1 } })),
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const projects = await getProjectStats([{ name: "example", path: projectPath }], { includeLastUpdatedAt: false });

    expect(projects).toEqual([{ name: "example", path: projectPath, issueCount: 2, lastUpdatedAt: undefined }]);
    expect(recordedCommands).toEqual([{ cwd: projectPath, args: ["status", "--json"] }]);
  });
});

describe("bd CLI project source", () => {
  it("discovers projects through bd where without reading storage files", async () => {
    const rootPath = createTempRoot();
    const alphaPath = join(rootPath, "alpha");
    const betaPath = join(rootPath, "beta");
    const missingPath = join(rootPath, "missing");
    mkdirSync(alphaPath, { recursive: true });
    mkdirSync(betaPath, { recursive: true });
    mkdirSync(missingPath, { recursive: true });
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [commandKey(rootPath, ["where", "--json"]), failure()],
      [
        commandKey(alphaPath, ["where", "--json"]),
        success(JSON.stringify({ schema_version: 1, path: `${alphaPath}/.beads` })),
      ],
      [
        commandKey(betaPath, ["where", "--json"]),
        success(JSON.stringify({ schema_version: 1, path: `${betaPath}/.beads` })),
      ],
      [commandKey(missingPath, ["where", "--json"]), failure()],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const projects = await scanForProjects(rootPath);

    expect(projects).toEqual([
      { name: "alpha", path: alphaPath },
      { name: "beta", path: betaPath },
    ]);
    expect(recordedCommands).toEqual([
      { cwd: rootPath, args: ["where", "--json"] },
      { cwd: alphaPath, args: ["where", "--json"] },
      { cwd: betaPath, args: ["where", "--json"] },
      { cwd: missingPath, args: ["where", "--json"] },
    ]);
  });

  it("loads lists, stats, labels, and ready or blocked views through bd commands", async () => {
    const projectPath = "/projects/example";
    const project: IProject = { name: "example", path: projectPath };
    const recordedCommands: IRecordedCommand[] = [];
    const listOutput = JSON.stringify([
      {
        id: "bd-2",
        title: "Second",
        description: "Later work",
        status: "in_progress",
        priority: 2,
        issue_type: "feature",
        assignee: null,
        created_at: "2026-04-28T09:00:00Z",
        updated_at: "2026-04-28T10:00:00Z",
        closed_at: null,
        labels: ["Kind/Feature"],
        dependency_count: 2,
        parent: "bd-parent",
      },
      {
        id: "bd-1",
        title: "First",
        description: "Ready work",
        status: "open",
        priority: 1,
        issue_type: "bug",
        assignee: "alex",
        created_at: "2026-04-28T08:00:00Z",
        updated_at: "2026-04-28T11:00:00Z",
        closed_at: null,
        labels: ["Kind/Bug", "Priority/High"],
        dependency_count: 0,
        metadata: { pinned: "true" },
      },
    ]);
    const epicRow = {
      id: "bd-epic",
      title: "Container epic",
      description: "Not actionable on its own",
      status: "open",
      priority: 1,
      issue_type: "epic",
      assignee: null,
      created_at: "2026-04-28T08:00:00Z",
      updated_at: "2026-04-28T11:00:00Z",
      closed_at: null,
      dependency_count: 0,
    };
    const statusOutput = JSON.stringify({
      schema_version: 1,
      summary: {
        total_issues: 2,
        open_issues: 1,
        in_progress_issues: 1,
        closed_issues: 0,
        blocked_issues: 1,
        deferred_issues: 0,
        ready_issues: 1,
        overdue_issues: 0,
      },
    });
    const outputs = new Map([
      [commandKey(projectPath, ["list", "--json", "--all", "--no-pager", "--limit", "0"]), success(listOutput)],
      [commandKey(projectPath, ["status", "--json"]), success(statusOutput)],
      [
        commandKey(projectPath, ["list", "--json", "--all", "--no-pager", "--sort", "updated", "--limit", "1"]),
        success(JSON.stringify([JSON.parse(listOutput)[1]])),
      ],
      [
        commandKey(projectPath, ["ready", "--json", "--limit", "0"]),
        success(JSON.stringify([JSON.parse(listOutput)[1], epicRow])),
      ],
      [commandKey(projectPath, ["blocked", "--json"]), success(JSON.stringify([JSON.parse(listOutput)[0], epicRow]))],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const issues = await getProjectIssues(projectPath);
    const projects = await getProjectStats([project]);
    const stats = await getDetailedProjectStats(projectPath);
    const labels = await getAllLabels(projectPath);
    const readyIssues = await getReadyIssues(projectPath);
    const blockedIssues = await getBlockedIssues(projectPath);

    expect(issues.map((issue) => issue.id)).toEqual(["bd-1", "bd-2"]);
    expect(issues.map((issue) => ({ id: issue.id, pinned: issue.pinned }))).toEqual([
      { id: "bd-1", pinned: 1 },
      { id: "bd-2", pinned: undefined },
    ]);
    expect(issues.map((issue) => ({ id: issue.id, parent: issue.parent }))).toEqual([
      { id: "bd-1", parent: undefined },
      { id: "bd-2", parent: "bd-parent" },
    ]);
    expect(projects).toEqual([
      { name: "example", path: projectPath, issueCount: 2, lastUpdatedAt: JSON.parse(listOutput)[1].updated_at },
    ]);
    expect(stats).toEqual({
      total: 2,
      open: 1,
      in_progress: 1,
      closed: 0,
      blocked: 1,
      ready: 1,
      overdue: 0,
      byPriority: { 1: 1, 2: 1 },
      byType: { bug: 1, feature: 1 },
    });
    expect(labels).toEqual([
      { label: "Kind/Bug", count: 1 },
      { label: "Kind/Feature", count: 1 },
      { label: "Priority/High", count: 1 },
    ]);
    expect(readyIssues.map((issue) => issue.id)).toEqual(["bd-1"]);
    expect(blockedIssues).toEqual([expect.objectContaining({ id: "bd-2", blocked_by_count: 2 })]);
  });

  it("writes issue changes through bd create and update commands", async () => {
    const projectPath = "/projects/example";
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [
        commandKey(projectPath, [
          "create",
          "--id",
          "bd-3",
          "--title",
          "New work",
          "--json",
          "--description",
          "Details",
          "--priority",
          "1",
          "--type",
          "task",
          "--assignee",
          "alex",
          "--force",
        ]),
        success(JSON.stringify([{ id: "bd-3" }])),
      ],
      [
        commandKey(projectPath, ["update", "bd-3", "--parent", "bd-parent", "--json"]),
        success(JSON.stringify([{ id: "bd-3" }])),
      ],
      [
        commandKey(projectPath, ["update", "bd-3", "--status", "in_progress", "--json"]),
        success(JSON.stringify([{ id: "bd-3" }])),
      ],
      [commandKey(projectPath, ["update", "bd-3", "--add-label", "Kind/Task", "--json"]), failure()],
      [
        commandKey(projectPath, ["show", "bd-3", "--json", "--long"]),
        success(JSON.stringify([{ id: "bd-3", title: "New work", metadata: { pinned: "true" } }])),
      ],
      [
        commandKey(projectPath, ["update", "bd-3", "--set-metadata", "pinned=false", "--json"]),
        success(JSON.stringify([{ id: "bd-3" }])),
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const created = await createIssue(projectPath, {
      id: "bd-3",
      title: "New work",
      description: "Details",
      priority: 1,
      issue_type: "task",
      assignee: "alex",
      parent: "bd-parent",
    });
    const updated = await updateIssueStatus(projectPath, "bd-3", "in_progress");
    const labelAdded = await addIssueLabel(projectPath, "bd-3", "Kind/Task");
    const pinned = await toggleIssuePinned(projectPath, "bd-3");

    expect(created).toBe(true);
    expect(updated).toBe(true);
    expect(labelAdded).toBe(false);
    expect(pinned).toBe(true);
    expect(recordedCommands).toEqual([
      {
        cwd: projectPath,
        args: [
          "create",
          "--id",
          "bd-3",
          "--title",
          "New work",
          "--json",
          "--description",
          "Details",
          "--priority",
          "1",
          "--type",
          "task",
          "--assignee",
          "alex",
          "--force",
        ],
      },
      { cwd: projectPath, args: ["update", "bd-3", "--parent", "bd-parent", "--json"] },
      { cwd: projectPath, args: ["update", "bd-3", "--status", "in_progress", "--json"] },
      { cwd: projectPath, args: ["update", "bd-3", "--add-label", "Kind/Task", "--json"] },
      { cwd: projectPath, args: ["show", "bd-3", "--json", "--long"] },
      { cwd: projectPath, args: ["update", "bd-3", "--set-metadata", "pinned=false", "--json"] },
    ]);
  });

  it("uses newer bd flags for closing issues and updating notes", async () => {
    const projectPath = "/projects/example";
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [
        commandKey(projectPath, ["update", "bd-3", "--status", "closed", "--json", "--force"]),
        success(JSON.stringify([{ id: "bd-3", status: "closed" }])),
      ],
      [
        commandKey(projectPath, ["update", "bd-3", "--clear-notes", "--json"]),
        success(JSON.stringify([{ id: "bd-3" }])),
      ],
      [
        commandKey(projectPath, ["update", "bd-3", "--notes", "Updated notes", "--json", "--force"]),
        success(JSON.stringify([{ id: "bd-3", notes: "Updated notes" }])),
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    expect(await updateIssueStatus(projectPath, "bd-3", "closed")).toBe(true);
    expect(await updateIssueNotes(projectPath, "bd-3", "")).toBe(true);
    expect(await updateIssueNotes(projectPath, "bd-3", "Updated notes")).toBe(true);
    expect(recordedCommands.map(({ args }) => args)).toEqual([
      ["update", "bd-3", "--status", "closed", "--json", "--force"],
      ["update", "bd-3", "--clear-notes", "--json"],
      ["update", "bd-3", "--notes", "Updated notes", "--json", "--force"],
    ]);
  });

  it("resolves latest bd blocker and status fields from list output", async () => {
    const projectPath = "/projects/example";
    const recordedCommands: IRecordedCommand[] = [];
    const baseIssue = {
      description: "",
      priority: 2,
      issue_type: "task",
      assignee: null,
      created_at: "2026-04-28T08:00:00Z",
      updated_at: "2026-04-28T08:00:00Z",
      closed_at: null,
    };
    const listOutput = [
      {
        ...baseIssue,
        id: "bd-blocked",
        title: "Blocked",
        status: "open",
        dependency_count: 1,
        dependencies: [{ issue_id: "bd-blocked", depends_on_id: "bd-blocker", type: "blocks" }],
      },
      {
        ...baseIssue,
        id: "bd-ready",
        title: "Ready",
        status: "open",
        dependency_count: 1,
        dependencies: [{ issue_id: "bd-ready", depends_on_id: "bd-closed", type: "blocks" }],
      },
      {
        ...baseIssue,
        id: "bd-related",
        title: "Related",
        status: "open",
        dependency_count: 0,
        dependencies: [{ issue_id: "bd-related", depends_on_id: "bd-blocker", type: "related" }],
      },
      { ...baseIssue, id: "bd-blocker", title: "Blocker", status: "open", dependency_count: 0 },
      { ...baseIssue, id: "bd-closed", title: "Closed blocker", status: "closed", dependency_count: 0 },
      { ...baseIssue, id: "bd-pinned", title: "Pinned status", status: "pinned", dependency_count: 0 },
      { ...baseIssue, id: "bd-hooked", title: "Hooked", status: "hooked", dependency_count: 0 },
    ];
    const outputs = new Map([
      [
        commandKey(projectPath, ["list", "--json", "--all", "--no-pager", "--limit", "0"]),
        success(JSON.stringify(listOutput)),
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const issues = await getProjectIssues(projectPath);
    const blockedIssues = await getBlockedIssues(projectPath);
    const readyIssues = await getReadyIssues(projectPath);

    const byId = new Map(issues.map((issue) => [issue.id, issue]));
    expect(byId.get("bd-blocked")).toEqual(
      expect.objectContaining({ status: "blocked", blockedByCount: 1, isReady: false }),
    );
    expect(byId.get("bd-ready")).toEqual(expect.objectContaining({ status: "open", blockedByCount: 0, isReady: true }));
    expect(byId.get("bd-related")).toEqual(
      expect.objectContaining({ status: "open", blockedByCount: 0, isReady: true }),
    );
    expect(byId.get("bd-pinned")).toEqual(
      expect.objectContaining({ status: "open", blockedByCount: 0, isReady: false }),
    );
    expect(byId.get("bd-hooked")).toEqual(
      expect.objectContaining({ status: "in_progress", blockedByCount: 0, isReady: false }),
    );
    expect(blockedIssues).toEqual([
      expect.objectContaining({ id: "bd-blocked", status: "blocked", blocked_by_count: 1, blockedByCount: 1 }),
    ]);
    expect(readyIssues.map((issue) => issue.id)).toEqual(["bd-ready", "bd-related", "bd-blocker"]);
    expect(recordedCommands.map(({ args }) => args)).toEqual([
      ["list", "--json", "--all", "--no-pager", "--limit", "0"],
      ["list", "--json", "--all", "--no-pager", "--limit", "0"],
      ["list", "--json", "--all", "--no-pager", "--limit", "0"],
    ]);
  });
});

function statusOutput(totalIssues: number, closedIssues = 0): BeadsCliExecutionResult {
  return success(
    JSON.stringify({
      schema_version: 1,
      summary: { total_issues: totalIssues, closed_issues: closedIssues },
    }),
  );
}

function countCommandsStartingWith(commands: IRecordedCommand[], firstArg: string): number {
  return commands.filter((command) => command.args[0] === firstArg).length;
}

describe("status summary cache", () => {
  it("reuses a summary until its TTL expires, then reloads", async () => {
    const projectPath = createTempRoot();
    let now = 1_000;
    setClockForTests({ now: () => now });
    setProjectCacheTtlsForTests({ statusSummaryMs: 1_000 });
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([[commandKey(projectPath, ["status", "--json"]), statusOutput(3, 1)]]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const firstSummary = await getProjectStatusSummary(projectPath);
    now += 999;
    expect(await getProjectStatusSummary(projectPath)).toEqual(firstSummary);
    expect(recordedCommands).toHaveLength(1);

    now += 1;
    expect(await getProjectStatusSummary(projectPath)).toEqual(firstSummary);
    expect(recordedCommands).toHaveLength(2);
  });

  it("collects every project summary without running bd list", async () => {
    const alphaPath = createTempRoot();
    const betaPath = createTempRoot();
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [commandKey(alphaPath, ["status", "--json"]), statusOutput(2)],
      [commandKey(betaPath, ["status", "--json"]), statusOutput(5, 1)],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const summaries = await getProjectStatusSummaries([alphaPath, betaPath]);

    expect(summaries.map((entry) => entry.summary?.total_issues)).toEqual([2, 5]);
    expect(recordedCommands).toHaveLength(2);
    expect(recordedCommands.every((command) => command.args[0] === "status")).toBe(true);
    expect(countCommandsStartingWith(recordedCommands, "list")).toBe(0);
  });
});

describe("lastUpdatedAt cache", () => {
  it("reuses a timestamp across project reloads until its TTL expires", async () => {
    const projectPath = createTempRoot();
    let now = 1_000;
    setClockForTests({ now: () => now });
    setProjectCacheTtlsForTests({ lastUpdatedAtMs: 1_000 });
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [commandKey(projectPath, ["status", "--json"]), statusOutput(2)],
      [
        commandKey(projectPath, ["list", "--json", "--all", "--no-pager", "--sort", "updated", "--limit", "1"]),
        success(JSON.stringify([{ id: "bd-1", title: "First", updated_at: "2026-04-28T11:00:00Z" }])),
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));
    const project: IProject = { name: "example", path: projectPath };

    await getProjectStats([project]);
    await getProjectStats([project]);
    expect(countCommandsStartingWith(recordedCommands, "list")).toBe(1);

    now += 1_000;
    await getProjectStats([project]);
    expect(countCommandsStartingWith(recordedCommands, "list")).toBe(2);
  });

  it("drops the timestamp after a mutation refresh", async () => {
    const projectPath = createTempRoot();
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [commandKey(projectPath, ["status", "--json"]), statusOutput(2)],
      [
        commandKey(projectPath, ["list", "--json", "--all", "--no-pager", "--sort", "updated", "--limit", "1"]),
        success(JSON.stringify([{ id: "bd-1", title: "First", updated_at: "2026-04-28T11:00:00Z" }])),
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));
    const project: IProject = { name: "example", path: projectPath };

    await getProjectStats([project]);
    await refreshProjectSummary(projectPath);
    await getProjectStats([project]);

    expect(countCommandsStartingWith(recordedCommands, "list")).toBe(2);
  });
});

describe("bd schema migration", () => {
  it("migrates a project schema mismatch and retries the refused command", async () => {
    const projectPath = createTempRoot();
    const recordedCommands: IRecordedCommand[] = [];
    const schemaMismatch: BeadsCliExecutionResult = {
      exitCode: 1,
      stdout: JSON.stringify({
        error:
          "database schema is at v66; this bd requires v75 (9 pending migration(s)), and bd no longer migrates a database without explicit consent",
        migrate_consent: { human_decision_required: true, options: [{ commands: ["bd migrate schema"] }] },
      }),
      stderr: "",
    };
    const outputs = new Map<string, BeadsCliExecutionResult[]>([
      [commandKey(projectPath, ["status", "--json"]), [schemaMismatch, statusOutput(2, 1)]],
      [commandKey(projectPath, ["migrate", "schema"]), [success("✓ Schema already at v75\n")]],
    ]);
    setBeadsCliRunnerForTests(createSequenceRunner(outputs, recordedCommands));

    const summary = await getProjectStatusSummary(projectPath);

    expect(summary.total_issues).toBe(2);
    expect(recordedCommands).toEqual([
      { cwd: projectPath, args: ["status", "--json"] },
      { cwd: projectPath, args: ["migrate", "schema"] },
      { cwd: projectPath, args: ["status", "--json"] },
    ]);
  });

  it("reports historical SQLite workspaces without attempting schema migration", async () => {
    const projectPath = createTempRoot();
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [
        commandKey(projectPath, ["status", "--json"]),
        {
          exitCode: 1,
          stdout: "",
          stderr:
            "Error: historical SQLite workspace detected; explicit migration is required before this bd version can open or modify the workspace.",
        },
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    await expect(getProjectStatusSummary(projectPath)).rejects.toThrow("historical SQLite workspace detected");
    expect(recordedCommands).toEqual([{ cwd: projectPath, args: ["status", "--json"] }]);
  });
});

describe("configured project scan cache", () => {
  it("reuses bd where results until the TTL expires or the cache is cleared", async () => {
    const projectPath = createTempRoot();
    let now = 1_000;
    setClockForTests({ now: () => now });
    setProjectCacheTtlsForTests({ projectScanMs: 1_000 });
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [
        commandKey(projectPath, ["where", "--json"]),
        success(JSON.stringify({ schema_version: 1, path: `${projectPath}/.beads` })),
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    await scanProjectDirectoryCached(projectPath);
    await scanProjectDirectoryCached(projectPath);
    expect(recordedCommands).toHaveLength(1);

    now += 1_000;
    await scanProjectDirectoryCached(projectPath);
    expect(recordedCommands).toHaveLength(2);

    clearProjectScanCache();
    await scanProjectDirectoryCached(projectPath);
    expect(recordedCommands).toHaveLength(3);
  });
});
