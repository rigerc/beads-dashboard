import assert from "node:assert";
import { describe, expect, it } from "bun:test";

import {
  createAutoMigratingBeadsCliRunner,
  isBdLegacyWorkspaceError,
  isBdSchemaMigrationRequired,
  migrateBdProjectSchema,
} from "../bdMigration";
import type { BeadsCliExecutionResult, BeadsCliRunner } from "../getIssueFromBeadsCli";

type RunnerResponse = BeadsCliExecutionResult | Promise<BeadsCliExecutionResult>;

interface IDeferred {
  promise: Promise<void>;
  resolve: () => void;
}

const SCHEMA_MISMATCH_JSON = JSON.stringify({
  error:
    "database schema is at v66; this bd requires v75 (9 pending migration(s)), and bd no longer migrates a database without explicit consent",
  hint: "Operator decision required",
  migrate_consent: {
    current_version: 66,
    human_decision_required: true,
    options: [{ commands: ["bd migrate schema"], id: "migrate" }],
    required_version: 75,
  },
});

const SCHEMA_MISMATCH_STDERR =
  "Error: failed to open database: embeddeddolt: init schema: schema version mismatch: database is at v66, binary expects v75; bd does not migrate a database without explicit consent — run `bd migrate schema` in that workspace to migrate";

const LEGACY_SQLITE_STDERR =
  "Error: historical SQLite workspace detected; explicit migration is required before this bd version can open or modify the workspace. Preserve .beads unchanged and follow docs/getting-started/upgrading.md#cross-era-upgrades";

function result(exitCode: number, stdout = "", stderr = ""): BeadsCliExecutionResult {
  return { exitCode, stdout, stderr };
}

function createDeferred(): IDeferred {
  let resolveDeferred = () => {};
  const promise = new Promise<void>((resolvePromise) => {
    resolveDeferred = () => resolvePromise();
  });
  return { promise, resolve: () => resolveDeferred() };
}

function createQueuedRunner(outputs: Map<string, RunnerResponse[]>, calls: string[][]): BeadsCliRunner {
  return async (args) => {
    calls.push(args);
    const command = args.join(" ");
    const queue = outputs.get(command);
    assert(queue, `Unexpected command: ${command}`);
    const response = queue.shift();
    assert(response, `No queued response for: ${command}`);
    return await response;
  };
}

describe("bd schema migration detection", () => {
  it("recognizes embedded, JSON refusal, and smart-gate schema mismatch responses", () => {
    expect(isBdSchemaMigrationRequired(result(1, "", SCHEMA_MISMATCH_STDERR))).toBe(true);
    expect(isBdSchemaMigrationRequired(result(1, SCHEMA_MISMATCH_JSON))).toBe(true);
    expect(
      isBdSchemaMigrationRequired(
        result(
          1,
          SCHEMA_MISMATCH_JSON,
          "Smart gate (BD_SMART_GATE): auto-applying 9 pending deterministic schema migrations to a remote-backed database",
        ),
      ),
    ).toBe(true);
    expect(isBdSchemaMigrationRequired(result(0, SCHEMA_MISMATCH_JSON))).toBe(false);
    expect(isBdSchemaMigrationRequired(result(1, "", "not a beads project"))).toBe(false);
  });

  it("keeps historical SQLite workspaces out of schema migration retries", () => {
    const legacy = result(1, "", LEGACY_SQLITE_STDERR);
    expect(isBdSchemaMigrationRequired(legacy)).toBe(false);
    expect(isBdLegacyWorkspaceError(legacy)).toBe(true);
    expect(isBdLegacyWorkspaceError(result(1, JSON.stringify({ code: "legacy_upgrade_required" })))).toBe(true);
  });
});

describe("migrateBdProjectSchema", () => {
  it("runs bare bd migrate schema and reports success", async () => {
    const calls: string[][] = [];
    const runner: BeadsCliRunner = async (args) => {
      calls.push(args);
      return result(0, "✓ Schema already at v75\n");
    };

    const migration = await migrateBdProjectSchema("/projects/example", runner);

    expect(migration.status).toBe("migrated");
    expect(calls).toEqual([["migrate", "schema"]]);
  });

  it("reports unsupported for historical workspaces without suggesting a retry loop", async () => {
    const runner: BeadsCliRunner = async () => result(1, "", LEGACY_SQLITE_STDERR);

    const migration = await migrateBdProjectSchema("/projects/legacy", runner);

    expect(migration.status).toBe("unsupported");
    expect(migration.message).toContain("historical Beads workspace");
  });

  it("reports failed migrations with the bd error output", async () => {
    const runner: BeadsCliRunner = async () => result(1, "", "remote diverged; run bd dolt pull first");

    const migration = await migrateBdProjectSchema("/projects/example", runner);

    expect(migration.status).toBe("failed");
    expect(migration.message).toContain("remote diverged");
  });
});

describe("createAutoMigratingBeadsCliRunner", () => {
  it("migrates once and retries the refused command", async () => {
    const calls: string[][] = [];
    const migrations: string[] = [];
    const outputs = new Map<string, RunnerResponse[]>([
      ["list --json", [result(1, SCHEMA_MISMATCH_JSON), result(0, "[]")]],
      ["migrate schema", [result(0, "✓ Schema already at v75\n")]],
    ]);
    const runner = createQueuedRunner(outputs, calls);

    const wrapped = createAutoMigratingBeadsCliRunner(runner, {
      onMigration: (projectPath, migration) => migrations.push(`${projectPath}:${migration.status}`),
    });
    const response = await wrapped(["list", "--json"], "/projects/example");

    expect(response).toEqual(result(0, "[]"));
    expect(calls).toEqual([
      ["list", "--json"],
      ["migrate", "schema"],
      ["list", "--json"],
    ]);
    expect(migrations).toEqual(["/projects/example:migrated"]);
  });

  it("shares one migration attempt across concurrent refused commands", async () => {
    const calls: string[][] = [];
    const migrationStarted = createDeferred();
    const releaseMigration = createDeferred();
    const migrationResponse = (async () => {
      migrationStarted.resolve();
      await releaseMigration.promise;
      return result(0, "✓ Schema already at v75\n");
    })();
    const outputs = new Map<string, RunnerResponse[]>([
      ["list --json", [result(1, SCHEMA_MISMATCH_JSON), result(0, "[]")]],
      ["status --json", [result(1, SCHEMA_MISMATCH_JSON), result(0, "[]")]],
      ["migrate schema", [migrationResponse]],
    ]);
    const runner = createQueuedRunner(outputs, calls);

    const wrapped = createAutoMigratingBeadsCliRunner(runner);
    const listPromise = wrapped(["list", "--json"], "/projects/example");
    const statusPromise = wrapped(["status", "--json"], "/projects/example");
    await migrationStarted.promise;
    releaseMigration.resolve();

    await expect(Promise.all([listPromise, statusPromise])).resolves.toEqual([result(0, "[]"), result(0, "[]")]);
    expect(calls.filter((args) => args[0] === "migrate")).toHaveLength(1);
  });

  it("does not retry a failed migration for every command in the retry window", async () => {
    let now = 1_000;
    const calls: string[][] = [];
    const outputs = new Map<string, RunnerResponse[]>([
      ["list --json", [result(1, SCHEMA_MISMATCH_JSON), result(1, SCHEMA_MISMATCH_JSON)]],
      ["status --json", [result(1, SCHEMA_MISMATCH_JSON)]],
      ["migrate schema", [result(1, "", "remote diverged"), result(1, "", "remote diverged")]],
    ]);
    const runner = createQueuedRunner(outputs, calls);

    const wrapped = createAutoMigratingBeadsCliRunner(runner, {
      migrationRetryDelayMs: 500,
      now: () => now,
    });

    const first = await wrapped(["list", "--json"], "/projects/example");
    const second = await wrapped(["status", "--json"], "/projects/example");
    now += 500;
    const third = await wrapped(["list", "--json"], "/projects/example");

    expect(calls.filter((args) => args[0] === "migrate")).toHaveLength(2);
    expect(first.stderr).toContain("bd migrate schema failed: remote diverged");
    expect(second.stderr).toContain("bd migrate schema failed: remote diverged");
    expect(third.stderr).toContain("bd migrate schema failed: remote diverged");
  });

  it("does not try to migrate legacy workspaces or migration commands", async () => {
    const calls: string[][] = [];
    const outputs = new Map<string, RunnerResponse[]>([
      ["status --json", [result(1, "", LEGACY_SQLITE_STDERR)]],
      ["migrate schema", [result(1, "", LEGACY_SQLITE_STDERR)]],
    ]);
    const runner = createQueuedRunner(outputs, calls);

    const wrapped = createAutoMigratingBeadsCliRunner(runner);
    const legacyResponse = await wrapped(["status", "--json"], "/projects/legacy");
    const migrateResponse = await wrapped(["migrate", "schema"], "/projects/legacy");

    expect(legacyResponse.exitCode).toBe(1);
    expect(legacyResponse.stderr).toBe(LEGACY_SQLITE_STDERR);
    expect(migrateResponse.exitCode).toBe(1);
    expect(calls).toEqual([
      ["status", "--json"],
      ["migrate", "schema"],
    ]);
  });
});
