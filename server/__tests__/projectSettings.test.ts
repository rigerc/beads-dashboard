import assert from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, spyOn } from "bun:test";

import {
  addProjectSetting,
  getConfiguredProjects,
  readProjectSettings,
  removeProjectSetting,
  updateProjectSetting,
} from "../projectSettings";
import { resetBeadsCliRunnerForTests, resetProjectCachesForTests, setBeadsCliRunnerForTests } from "../db";
import { resetEventsJournalEnableAttemptsForTests } from "../eventsJournal";
import type { BeadsCliExecutionResult, BeadsCliRunner } from "../getIssueFromBeadsCli";

interface IRecordedCommand {
  cwd: string;
  args: string[];
}

const tempPaths: string[] = [];

afterEach(() => {
  resetBeadsCliRunnerForTests();
  resetProjectCachesForTests();
  resetEventsJournalEnableAttemptsForTests();

  for (const tempPath of tempPaths.splice(0, tempPaths.length)) {
    rmSync(tempPath, { recursive: true, force: true });
  }
});

function createTempRoot(): string {
  const tempDir = join(process.cwd(), ".tmp");
  mkdirSync(tempDir, { recursive: true });

  const rootPath = mkdtempSync(join(tempDir, "project-settings-"));
  tempPaths.push(rootPath);
  return rootPath;
}

function createProjectDirectory(rootPath: string, projectName: string): string {
  const projectPath = join(rootPath, projectName);
  mkdirSync(projectPath, { recursive: true });

  return projectPath;
}

function commandKey(cwd: string, args: string[]): string {
  return `${cwd} :: ${args.join(" ")}`;
}

function countCommandsStartingWith(commands: IRecordedCommand[], firstArg: string): number {
  return commands.filter((command) => command.args[0] === firstArg).length;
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

function seedEventsJournalCommands(projectPath: string, outputs: Map<string, BeadsCliExecutionResult>): void {
  outputs.set(
    commandKey(projectPath, ["config", "get", "events-journal", "--json"]),
    success(JSON.stringify({ key: "events-journal", location: "config.yaml", schema_version: 1, value: "false" })),
  );
  outputs.set(
    commandKey(projectPath, ["config", "set", "events-journal", "true"]),
    success("Set events-journal = true"),
  );
}

function seedProjectCommands(
  projectPath: string,
  outputs: Map<string, BeadsCliExecutionResult>,
  issueCount: number,
): void {
  outputs.set(
    commandKey(projectPath, ["where", "--json"]),
    success(JSON.stringify({ schema_version: 1, path: `${projectPath}/.beads` })),
  );
  outputs.set(
    commandKey(projectPath, ["status", "--json"]),
    success(JSON.stringify({ schema_version: 1, summary: { total_issues: issueCount, closed_issues: 0 } })),
  );
  outputs.set(
    commandKey(projectPath, ["list", "--json", "--all", "--no-pager", "--sort", "updated", "--limit", "1"]),
    success("[]"),
  );
  seedEventsJournalCommands(projectPath, outputs);
}

describe("projectSettings", () => {
  it("reads configured projects from .projects.json and resolves relative paths", async () => {
    const rootPath = createTempRoot();
    const alphaPath = createProjectDirectory(rootPath, "alpha");
    const betaPath = createProjectDirectory(rootPath, "beta");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    seedProjectCommands(alphaPath, outputs, 1);
    seedProjectCommands(betaPath, outputs, 1);
    outputs.set(commandKey(join(rootPath, "missing"), ["where", "--json"]), failure());
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    writeFileSync(
      settingsPath,
      JSON.stringify(
        {
          projects: [{ path: "./alpha" }, { path: betaPath }, { path: "./missing" }],
        },
        null,
        2,
      ) + "\n",
    );

    const settings = await readProjectSettings(settingsPath);

    expect(settings.exists).toBe(true);
    expect(settings.projects).toEqual([
      {
        path: "./alpha",
        resolvedPath: alphaPath,
        name: "alpha",
        issueCount: 1,
        isValid: true,
        error: null,
      },
      {
        path: betaPath,
        resolvedPath: betaPath,
        name: "beta",
        issueCount: 1,
        isValid: true,
        error: null,
      },
      {
        path: "./missing",
        resolvedPath: join(rootPath, "missing"),
        name: null,
        issueCount: undefined,
        isValid: false,
        error: "No Beads project found by bd at the configured path.",
      },
    ]);
    expect((await getConfiguredProjects(settingsPath)).map((project) => project.name)).toEqual(["alpha", "beta"]);
    // The second read reuses the bd where results from the first one.
    expect(countCommandsStartingWith(recordedCommands, "where")).toBe(3);
  });

  it("reruns bd where after project settings change", async () => {
    const rootPath = createTempRoot();
    const alphaPath = createProjectDirectory(rootPath, "alpha");
    const betaPath = createProjectDirectory(rootPath, "beta");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    seedProjectCommands(alphaPath, outputs, 1);
    seedProjectCommands(betaPath, outputs, 1);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    writeFileSync(settingsPath, JSON.stringify({ projects: [{ path: alphaPath }] }, null, 2) + "\n");
    await getConfiguredProjects(settingsPath);
    expect(countCommandsStartingWith(recordedCommands, "where")).toBe(1);

    // Adding a project clears the scan cache, so the settings read rescans both.
    await addProjectSetting(settingsPath, betaPath);
    expect(countCommandsStartingWith(recordedCommands, "where")).toBe(3);
  });

  it("rejects duplicate configured project names that would collide in the API", async () => {
    const rootPath = createTempRoot();
    const firstPath = createProjectDirectory(join(rootPath, "workspace-one"), "shared-name");
    const secondPath = createProjectDirectory(join(rootPath, "workspace-two"), "shared-name");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    seedProjectCommands(firstPath, outputs, 1);
    seedProjectCommands(secondPath, outputs, 1);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    writeFileSync(
      settingsPath,
      JSON.stringify(
        {
          projects: [{ path: firstPath }, { path: secondPath }],
        },
        null,
        2,
      ) + "\n",
    );

    const settings = await readProjectSettings(settingsPath);

    expect(settings.projects).toEqual([
      {
        path: firstPath,
        resolvedPath: firstPath,
        name: "shared-name",
        issueCount: undefined,
        isValid: false,
        error: "Configured project name collides with another entry: shared-name",
      },
      {
        path: secondPath,
        resolvedPath: secondPath,
        name: "shared-name",
        issueCount: undefined,
        isValid: false,
        error: "Configured project name collides with another entry: shared-name",
      },
    ]);
    expect(await getConfiguredProjects(settingsPath)).toEqual([]);
  });

  it("migrates a configured project schema mismatch before loading it", async () => {
    const rootPath = createTempRoot();
    const alphaPath = createProjectDirectory(rootPath, "alpha");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult[]>([
      [
        commandKey(alphaPath, ["where", "--json"]),
        [success(JSON.stringify({ schema_version: 1, path: `${alphaPath}/.beads` }))],
      ],
      [
        commandKey(alphaPath, ["status", "--json"]),
        [
          {
            exitCode: 1,
            stdout: JSON.stringify({
              error:
                "database schema is at v66; this bd requires v75 (9 pending migration(s)), and bd no longer migrates a database without explicit consent",
              migrate_consent: { human_decision_required: true, options: [{ commands: ["bd migrate schema"] }] },
            }),
            stderr: "",
          },
          success(JSON.stringify({ schema_version: 1, summary: { total_issues: 2, closed_issues: 0 } })),
        ],
      ],
      [commandKey(alphaPath, ["migrate", "schema"]), [success("✓ Schema already at v75\n")]],
      [
        commandKey(alphaPath, ["list", "--json", "--all", "--no-pager", "--sort", "updated", "--limit", "1"]),
        [success("[]")],
      ],
    ]);
    setBeadsCliRunnerForTests(createSequenceRunner(outputs, recordedCommands));
    writeFileSync(settingsPath, JSON.stringify({ projects: [{ path: "./alpha" }] }, null, 2) + "\n");

    const settings = await readProjectSettings(settingsPath);
    const projects = await getConfiguredProjects(settingsPath);

    expect(settings.projects).toEqual([
      {
        path: "./alpha",
        resolvedPath: alphaPath,
        name: "alpha",
        issueCount: 2,
        isValid: true,
        error: null,
      },
    ]);
    expect(projects.map((project) => project.name)).toEqual(["alpha"]);
    expect(recordedCommands.map(({ args }) => args)).toEqual([
      ["where", "--json"],
      ["status", "--json"],
      ["migrate", "schema"],
      ["status", "--json"],
      ["list", "--json", "--all", "--no-pager", "--sort", "updated", "--limit", "1"],
    ]);
  });

  it("keeps other configured projects available when one cannot be migrated", async () => {
    const rootPath = createTempRoot();
    const alphaPath = createProjectDirectory(rootPath, "alpha");
    const betaPath = createProjectDirectory(rootPath, "beta");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map([
      [
        commandKey(alphaPath, ["where", "--json"]),
        success(JSON.stringify({ schema_version: 1, path: `${alphaPath}/.beads` })),
      ],
      [
        commandKey(alphaPath, ["status", "--json"]),
        {
          exitCode: 1,
          stdout: JSON.stringify({
            error:
              "database schema is at v66; this bd requires v75, and bd no longer migrates a database without explicit consent",
            migrate_consent: { human_decision_required: true },
          }),
          stderr: "",
        },
      ],
      [
        commandKey(alphaPath, ["migrate", "schema"]),
        {
          exitCode: 1,
          stdout: "",
          stderr: "historical SQLite workspace detected; explicit migration is required",
        },
      ],
      [
        commandKey(betaPath, ["where", "--json"]),
        success(JSON.stringify({ schema_version: 1, path: `${betaPath}/.beads` })),
      ],
      [
        commandKey(betaPath, ["status", "--json"]),
        success(JSON.stringify({ schema_version: 1, summary: { total_issues: 1, closed_issues: 0 } })),
      ],
      [
        commandKey(betaPath, ["list", "--json", "--all", "--no-pager", "--sort", "updated", "--limit", "1"]),
        success("[]"),
      ],
    ]);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));
    writeFileSync(
      settingsPath,
      JSON.stringify({ projects: [{ path: alphaPath }, { path: betaPath }] }, null, 2) + "\n",
    );

    const settings = await readProjectSettings(settingsPath);
    const projects = await getConfiguredProjects(settingsPath);

    expect(settings.projects[0]).toEqual({
      path: alphaPath,
      resolvedPath: alphaPath,
      name: "alpha",
      issueCount: undefined,
      isValid: false,
      error: expect.stringContaining("Failed to load Beads project"),
    });
    expect(settings.projects[0].error).toContain("Automatic migration is not supported");
    expect(settings.projects[1]).toEqual({
      path: betaPath,
      resolvedPath: betaPath,
      name: "beta",
      issueCount: 1,
      isValid: true,
      error: null,
    });
    expect(projects.map((project) => project.name)).toEqual(["beta"]);
  });

  it("adds, updates, and removes configured project paths", async () => {
    const rootPath = createTempRoot();
    const alphaPath = createProjectDirectory(rootPath, "alpha");
    const betaPath = createProjectDirectory(rootPath, "beta");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    seedProjectCommands(alphaPath, outputs, 1);
    seedProjectCommands(betaPath, outputs, 1);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const addedSettings = await addProjectSetting(settingsPath, "./alpha");
    expect(addedSettings.projects.map((project) => project.path)).toEqual(["./alpha"]);
    expect(JSON.parse(readFileSync(settingsPath, "utf8"))).toEqual({
      projects: [{ path: "./alpha" }],
    });

    const updatedSettings = await updateProjectSetting(settingsPath, "./alpha", "./beta");
    expect(updatedSettings.projects.map((project) => project.path)).toEqual(["./beta"]);
    expect(JSON.parse(readFileSync(settingsPath, "utf8"))).toEqual({
      projects: [{ path: "./beta" }],
    });

    const removedSettings = await removeProjectSetting(settingsPath, "./beta");
    expect(removedSettings.projects).toEqual([]);
    expect(JSON.parse(readFileSync(settingsPath, "utf8"))).toEqual({ projects: [] });

    const emptySettings = await readProjectSettings(settingsPath);
    assert(emptySettings.exists);
    expect(emptySettings.projects).toEqual([]);
  });

  it("enables the events journal for an added project path", async () => {
    const rootPath = createTempRoot();
    const alphaPath = createProjectDirectory(rootPath, "alpha");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    seedProjectCommands(alphaPath, outputs, 1);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    await addProjectSetting(settingsPath, "./alpha");

    expect(recordedCommands.filter((command) => command.args[0] === "config")).toEqual([
      { cwd: alphaPath, args: ["config", "get", "events-journal", "--json"] },
      { cwd: alphaPath, args: ["config", "set", "events-journal", "true"] },
    ]);
  });

  it("still adds a project when enabling the events journal fails", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const rootPath = createTempRoot();
    const alphaPath = createProjectDirectory(rootPath, "alpha");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    seedProjectCommands(alphaPath, outputs, 1);
    outputs.set(commandKey(alphaPath, ["config", "set", "events-journal", "true"]), failure());
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    const settings = await addProjectSetting(settingsPath, "./alpha");

    expect(settings.projects).toHaveLength(1);
    expect(settings.projects[0].isValid).toBe(true);
    expect(recordedCommands.some((command) => command.args[0] === "config")).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("enables the events journal for the updated path and leaves the removed path alone", async () => {
    const rootPath = createTempRoot();
    const alphaPath = createProjectDirectory(rootPath, "alpha");
    const betaPath = createProjectDirectory(rootPath, "beta");
    const settingsPath = join(rootPath, ".projects.json");
    const recordedCommands: IRecordedCommand[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    seedProjectCommands(alphaPath, outputs, 1);
    seedProjectCommands(betaPath, outputs, 1);
    setBeadsCliRunnerForTests(createRunner(outputs, recordedCommands));

    await addProjectSetting(settingsPath, "./alpha");
    recordedCommands.length = 0;
    await updateProjectSetting(settingsPath, "./alpha", "./beta");

    expect(recordedCommands.filter((command) => command.args[0] === "config")).toEqual([
      { cwd: betaPath, args: ["config", "get", "events-journal", "--json"] },
      { cwd: betaPath, args: ["config", "set", "events-journal", "true"] },
    ]);
  });
});
