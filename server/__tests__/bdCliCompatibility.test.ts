import assert from "node:assert";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, setDefaultTimeout } from "bun:test";

import {
  addIssueLabel,
  createIssue,
  deleteIssue,
  getAllLabels,
  getBlockedIssues,
  getDetailedProjectStats,
  getIssue,
  getProjectChangeSnapshot,
  getProjectIssues,
  getProjectStats,
  getReadyIssues,
  removeIssueLabel,
  resetBeadsCliRunnerForTests,
  resetProjectCachesForTests,
  scanProjectDirectory,
  toggleIssuePinned,
  updateIssueNotes,
  updateIssueStatus,
  type IProject,
} from "../db";
import { runBeadsCli } from "../getIssueFromBeadsCli";
import { describeWithBd } from "./helpers";

const tempPaths: string[] = [];

setDefaultTimeout(60_000);

async function runSetupCommand(command: string, args: string[], cwd: string) {
  const subprocess = Bun.spawn({
    cmd: [command, ...args],
    cwd,
    env: {
      ...process.env,
      NO_COLOR: "1",
      TERM: "dumb",
    },
    stdout: "pipe",
    stderr: "pipe",
    timeout: 60_000,
    killSignal: "SIGTERM",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(subprocess.stdout).text(),
    new Response(subprocess.stderr).text(),
    subprocess.exited,
  ]);
  return { exitCode, stdout, stderr };
}

describeWithBd("real bd CLI compatibility", () => {
  let projectPath = "";

  beforeAll(async () => {
    const tempDir = join(process.cwd(), ".tmp");
    mkdirSync(tempDir, { recursive: true });
    const rootPath = mkdtempSync(join(tempDir, "bd-cli-compat-"));
    tempPaths.push(rootPath);
    projectPath = join(rootPath, "compat-project");
    mkdirSync(projectPath, { recursive: true });

    const gitInitResult = await runSetupCommand("git", ["init", "--quiet"], projectPath);
    assert(gitInitResult.exitCode === 0, `git init failed: ${gitInitResult.stderr || gitInitResult.stdout}`);

    const initResult = await runSetupCommand(
      "bd",
      ["init", "--prefix", "compat", "--skip-agents", "--skip-hooks", "--non-interactive", "--quiet"],
      projectPath,
    );
    assert(
      initResult.exitCode === 0,
      `bd init failed (exit ${initResult.exitCode}): ${initResult.stderr || initResult.stdout}`,
    );
  });

  afterAll(() => {
    for (const tempPath of tempPaths.splice(0, tempPaths.length)) {
      rmSync(tempPath, { recursive: true, force: true });
    }
  });

  afterEach(() => {
    resetBeadsCliRunnerForTests();
    resetProjectCachesForTests();
  });

  it("works with the installed bd CLI for discovery, relationships, edits, and reads", async () => {
    expect(await scanProjectDirectory(projectPath)).toEqual({
      name: "compat-project",
      path: projectPath,
    });

    const parentId = randomUUID();
    const childId = randomUUID();
    const blockerId = randomUUID();
    const blockedId = randomUUID();

    expect(
      await createIssue(projectPath, {
        id: parentId,
        title: "Compatibility epic",
        description: "Parent issue",
        priority: 1,
        issue_type: "epic",
      }),
    ).toBe(true);
    expect(
      await createIssue(projectPath, {
        id: childId,
        title: "Compatibility child",
        description: "Child of the epic",
        priority: 2,
        issue_type: "task",
        parent: parentId,
      }),
    ).toBe(true);
    expect(
      await createIssue(projectPath, {
        id: blockerId,
        title: "Compatibility blocker",
        description: "Blocks another issue",
        priority: 1,
        issue_type: "task",
      }),
    ).toBe(true);
    expect(
      await createIssue(projectPath, {
        id: blockedId,
        title: "Compatibility blocked",
        description: "Waiting on the blocker",
        priority: 2,
        issue_type: "task",
      }),
    ).toBe(true);

    const dependencyResult = await runBeadsCli(["dep", "add", blockedId, blockerId], projectPath);
    expect(dependencyResult.exitCode).toBe(0);

    const parent = await getIssue(projectPath, parentId);
    expect(parent?.children?.map((child) => child.id)).toEqual([childId]);

    const child = await getIssue(projectPath, childId);
    expect(child?.parent).toBe(parentId);
    expect(child?.labels).toEqual([]);

    const blocked = await getIssue(projectPath, blockedId);
    expect(blocked).toEqual(
      expect.objectContaining({
        status: "blocked",
        blockedByCount: 1,
        isReady: false,
      }),
    );
    expect(blocked?.dependencies?.map((dependency) => dependency.depends_on_id)).toEqual([blockerId]);

    const project: IProject = { name: "compat-project", path: projectPath };
    const projects = await getProjectStats([project], { includeLastUpdatedAt: false });
    expect(projects).toEqual([{ ...project, issueCount: 4, lastUpdatedAt: undefined }]);

    const detailedStats = await getDetailedProjectStats(projectPath);
    expect(detailedStats.total).toBe(4);
    expect(detailedStats.blocked).toBe(1);
    expect(detailedStats.ready).toBe(2);
    expect(detailedStats.byPriority[1]).toBeGreaterThanOrEqual(2);
    expect(detailedStats.byType.epic).toBeGreaterThanOrEqual(1);

    const issues = await getProjectIssues(projectPath);
    const issuesById = new Map(issues.map((issue) => [issue.id, issue]));
    expect(issuesById.get(parentId)).toEqual(expect.objectContaining({ status: "open", issue_type: "epic" }));
    expect(issuesById.get(parentId)?.parent).toBeUndefined();
    expect(issuesById.get(childId)).toEqual(expect.objectContaining({ status: "open", parent: parentId }));
    expect(issuesById.get(blockedId)).toEqual(
      expect.objectContaining({ status: "blocked", blockedByCount: 1, isReady: false }),
    );
    expect(issuesById.get(blockerId)).toEqual(expect.objectContaining({ status: "open", isReady: true }));

    const readyIds = (await getReadyIssues(projectPath)).map((issue) => issue.id);
    expect(readyIds).toContain(childId);
    expect(readyIds).toContain(blockerId);
    expect(readyIds).not.toContain(blockedId);
    expect(readyIds).not.toContain(parentId);

    const blockedIssues = await getBlockedIssues(projectPath);
    expect(blockedIssues).toEqual([expect.objectContaining({ id: blockedId, status: "blocked", blocked_by_count: 1 })]);

    expect(await addIssueLabel(projectPath, childId, "Kind/Compatibility")).toBe(true);
    expect((await getIssue(projectPath, childId))?.labels).toEqual(["Kind/Compatibility"]);
    expect(await getAllLabels(projectPath)).toContainEqual({ label: "Kind/Compatibility", count: 1 });
    expect(await removeIssueLabel(projectPath, childId, "Kind/Compatibility")).toBe(true);
    expect((await getIssue(projectPath, childId))?.labels).toEqual([]);

    expect(await updateIssueNotes(projectPath, childId, "First note")).toBe(true);
    expect((await getIssue(projectPath, childId))?.notes).toBe("First note");
    expect(await updateIssueNotes(projectPath, childId, "Replacement note")).toBe(true);
    expect((await getIssue(projectPath, childId))?.notes).toBe("Replacement note");
    expect(await updateIssueNotes(projectPath, childId, "")).toBe(true);
    expect((await getIssue(projectPath, childId))?.notes ?? "").toBe("");

    expect(await toggleIssuePinned(projectPath, childId)).toBe(true);
    expect((await getIssue(projectPath, childId))?.pinned).toBe(1);

    const commentResult = await runBeadsCli(["comment", childId, "Compatibility comment"], projectPath);
    expect(commentResult.exitCode).toBe(0);
    const childWithDetails = await getIssue(projectPath, childId);
    expect(childWithDetails?.comments).toEqual([
      expect.objectContaining({ author: expect.any(String), text: "Compatibility comment" }),
    ]);
    expect(childWithDetails?.events?.length).toBeGreaterThan(0);

    const beforeCloseSnapshot = await getProjectChangeSnapshot(projectPath);
    expect(beforeCloseSnapshot.lastUpdatedAt).toBeTruthy();

    expect(await updateIssueStatus(projectPath, parentId, "closed")).toBe(true);
    expect((await getIssue(projectPath, parentId))?.status).toBe("closed");

    expect(await updateIssueStatus(projectPath, blockedId, "closed")).toBe(true);
    expect((await getIssue(projectPath, blockedId))?.status).toBe("closed");

    const afterCloseSnapshot = await getProjectChangeSnapshot(projectPath);
    expect(afterCloseSnapshot.signature).not.toBe(beforeCloseSnapshot.signature);

    const deleteId = randomUUID();
    expect(
      await createIssue(projectPath, {
        id: deleteId,
        title: "Delete me",
        description: "",
        priority: 3,
        issue_type: "task",
      }),
    ).toBe(true);
    expect(await deleteIssue(projectPath, deleteId)).toBe(true);
    expect(await getIssue(projectPath, deleteId)).toBeNull();
  });

  it("fails the dashboard's create operation when bd rejects an explicit id", async () => {
    // Regression check for explicit-id creation through the real CLI: valid UUIDs succeed,
    // while duplicate ids are rejected without crashing the server.
    const id = randomUUID();
    expect(await createIssue(projectPath, { id, title: "Duplicate base", description: "" })).toBe(true);
    expect(await createIssue(projectPath, { id, title: "Duplicate attempt", description: "" })).toBe(false);
  });
});
