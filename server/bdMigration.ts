import type { BeadsCliExecutionResult, BeadsCliRunner } from "./getIssueFromBeadsCli";

const DEFAULT_MIGRATION_RETRY_DELAY_MS = 60_000;

const SCHEMA_MIGRATION_REQUIRED_PATTERNS = [
  /schema version mismatch/i,
  /bd no longer migrates a database without explicit consent/i,
  /"migrate_consent"\s*:/i,
  /database schema is at v\d+/i,
  /pending deterministic schema migrations/i,
];

export type BdMigrationStatus = "migrated" | "failed" | "unsupported";

export interface IBdMigrationResult {
  status: BdMigrationStatus;
  message: string;
}

export interface IAutoMigratingBeadsCliRunnerOptions {
  migrationRetryDelayMs?: number;
  onMigration?: (projectPath: string, result: IBdMigrationResult) => void;
  now?: () => number;
}

interface IFailedMigration {
  result: IBdMigrationResult;
  retryAt: number;
}

function getResultOutput(result: BeadsCliExecutionResult): string {
  return `${result.stdout}\n${result.stderr}`;
}

/** Whether a `bd` error is the explicit-refusal response for pending schema migrations. */
export function isBdSchemaMigrationRequired(result: BeadsCliExecutionResult): boolean {
  if (result.exitCode === 0) {
    return false;
  }

  const output = getResultOutput(result);
  return SCHEMA_MIGRATION_REQUIRED_PATTERNS.some((pattern) => pattern.test(output));
}

/** Whether the workspace uses a pre-Dolt layout that needs the explicit cross-era bridge. */
export function isBdLegacyWorkspaceError(result: BeadsCliExecutionResult): boolean {
  const output = getResultOutput(result);
  return (
    /historical SQLite workspace detected/i.test(output) ||
    /legacy_upgrade_required/i.test(output) ||
    /cross-era-upgrades/i.test(output)
  );
}

function summarizeResult(result: BeadsCliExecutionResult): string {
  return (result.stderr || result.stdout || `exit ${result.exitCode}`).trim();
}

/**
 * Applies pending schema migrations to one project. Running `bd migrate schema`
 * is `bd`'s explicit consent form for its one-way schema migrations.
 */
export async function migrateBdProjectSchema(projectPath: string, runner: BeadsCliRunner): Promise<IBdMigrationResult> {
  const result = await runner(["migrate", "schema"], projectPath);
  if (result.exitCode === 0) {
    return { status: "migrated", message: "bd migrate schema completed." };
  }

  if (isBdLegacyWorkspaceError(result)) {
    return {
      status: "unsupported",
      message: `Automatic migration is not supported for this historical Beads workspace: ${summarizeResult(result)}`,
    };
  }

  return {
    status: "failed",
    message: `bd migrate schema failed: ${summarizeResult(result)}`,
  };
}

function appendMessage(stderr: string, message: string): string {
  if (!stderr) {
    return message;
  }

  const separator = stderr.endsWith("\n") ? "" : "\n";
  return `${stderr}${separator}${message}`;
}

/**
 * Wraps a `bd` runner so any command refused because of pending schema
 * migrations migrates the project once, then retries the original command.
 * Concurrent commands share one migration attempt and failed migrations are
 * not retried again for every command during the retry window.
 */
export function createAutoMigratingBeadsCliRunner(
  baseRunner: BeadsCliRunner,
  options: IAutoMigratingBeadsCliRunnerOptions = {},
): BeadsCliRunner {
  const migrationRetryDelayMs = options.migrationRetryDelayMs ?? DEFAULT_MIGRATION_RETRY_DELAY_MS;
  const now = options.now ?? Date.now;
  const migrationsInFlight = new Map<string, Promise<IBdMigrationResult>>();
  const failedMigrations = new Map<string, IFailedMigration>();

  function migrate(projectPath: string): Promise<IBdMigrationResult> {
    const inFlight = migrationsInFlight.get(projectPath);
    if (inFlight) {
      return inFlight;
    }

    const failure = failedMigrations.get(projectPath);
    if (failure && now() < failure.retryAt) {
      return Promise.resolve(failure.result);
    }

    const migration = migrateBdProjectSchema(projectPath, baseRunner)
      .then((result) => {
        options.onMigration?.(projectPath, result);
        if (result.status === "migrated") {
          failedMigrations.delete(projectPath);
        } else {
          failedMigrations.set(projectPath, { result, retryAt: now() + migrationRetryDelayMs });
        }
        return result;
      })
      .finally(() => {
        if (migrationsInFlight.get(projectPath) === migration) {
          migrationsInFlight.delete(projectPath);
        }
      });

    migrationsInFlight.set(projectPath, migration);
    return migration;
  }

  return async (args, cwd) => {
    const result = await baseRunner(args, cwd);
    if (result.exitCode === 0 || args[0] === "migrate" || !isBdSchemaMigrationRequired(result)) {
      return result;
    }

    const migration = await migrate(cwd);
    if (migration.status === "migrated") {
      return baseRunner(args, cwd);
    }

    return {
      ...result,
      stderr: appendMessage(result.stderr, migration.message),
    };
  };
}
