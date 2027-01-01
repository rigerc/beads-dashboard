import type { BeadsCliRunner } from "./getIssueFromBeadsCli";
import { runBeadsCliCommand } from "./db";

export type EventsJournalOperation = "create" | "update" | "close" | "delete" | "dep_add" | "dep_remove" | "comment";

export interface IBeadsJournalRecord {
  seq: number;
  op: EventsJournalOperation;
  issue_id: string;
  issue: unknown | null;
  ts?: string;
  actor?: string;
  dep?: unknown;
  comment?: unknown;
}

export type ReadEventsJournalResult =
  | { kind: "records"; records: IBeadsJournalRecord[] }
  | { kind: "disabled" }
  | { kind: "truncated"; since: number; floor: number; head: number }
  | { kind: "unsupported" };

export interface IEventsJournalOptions {
  runner?: BeadsCliRunner;
}

interface IParsedErrorPayload {
  code?: string;
  error?: string;
  since?: number;
  floor?: number;
  head?: number;
}

interface ITruncatedErrorPayload extends IParsedErrorPayload {
  since: number;
  floor: number;
  head: number;
}

const JOURNAL_OPERATIONS = new Set<string>(["create", "update", "close", "delete", "dep_add", "dep_remove", "comment"]);

const enableAttempts = new Map<string, Promise<void>>();

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function getProperty(value: object, propertyName: string): unknown {
  return Object.getOwnPropertyDescriptor(value, propertyName)?.value;
}

function getStringProperty(value: object, propertyName: string): string | undefined {
  const propertyValue = getProperty(value, propertyName);
  return typeof propertyValue === "string" ? propertyValue : undefined;
}

function getNumberProperty(value: object, propertyName: string): number | undefined {
  const propertyValue = getProperty(value, propertyName);
  return typeof propertyValue === "number" && Number.isFinite(propertyValue) ? propertyValue : undefined;
}

function unwrapDataEnvelope(value: unknown): unknown {
  if (!isObject(value)) {
    return value;
  }

  const dataDescriptor = Object.getOwnPropertyDescriptor(value, "data");
  return dataDescriptor ? dataDescriptor.value : value;
}

function parseRecord(value: unknown): IBeadsJournalRecord {
  if (!isObject(value)) {
    throw new Error("bd events tail returned a record that was not a JSON object");
  }

  const seq = getNumberProperty(value, "seq");
  if (seq === undefined) {
    throw new Error("bd events tail returned a record without a numeric seq");
  }

  const op = getStringProperty(value, "op");
  if (!op || !JOURNAL_OPERATIONS.has(op)) {
    throw new Error(`bd events tail returned a record with an unknown op: ${String(op)}`);
  }

  const issueId = getStringProperty(value, "issue_id");
  if (!issueId) {
    throw new Error("bd events tail returned a record without an issue_id");
  }

  const record: IBeadsJournalRecord = {
    seq,
    op: op as EventsJournalOperation,
    issue_id: issueId,
    issue: getProperty(value, "issue") ?? null,
  };

  const ts = getStringProperty(value, "ts");
  if (ts !== undefined) {
    record.ts = ts;
  }
  const actor = getStringProperty(value, "actor");
  if (actor !== undefined) {
    record.actor = actor;
  }
  const dep = getProperty(value, "dep");
  if (dep !== undefined) {
    record.dep = dep;
  }
  const comment = getProperty(value, "comment");
  if (comment !== undefined) {
    record.comment = comment;
  }

  return record;
}

function collectRecords(value: unknown, records: IBeadsJournalRecord[]): void {
  const unwrapped = unwrapDataEnvelope(value);
  if (Array.isArray(unwrapped)) {
    for (const item of unwrapped) {
      collectRecords(item, records);
    }
    return;
  }

  records.push(parseRecord(unwrapped));
}

function parseErrorPayloadText(text: string): IParsedErrorPayload | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }

  const candidates = [trimmed, ...trimmed.split(/\r?\n/).reverse()];
  for (const candidate of candidates) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      continue;
    }

    const payload = unwrapDataEnvelope(parsed);
    if (!isObject(payload)) {
      continue;
    }

    const code = getStringProperty(payload, "code");
    const error = getStringProperty(payload, "error");
    const since = getNumberProperty(payload, "since");
    const floor = getNumberProperty(payload, "floor");
    const head = getNumberProperty(payload, "head");
    if (code !== undefined || error !== undefined || since !== undefined || floor !== undefined || head !== undefined) {
      return { code, error, since, floor, head };
    }
  }

  return null;
}

function findErrorPayload(stdout: string, stderr: string): IParsedErrorPayload | null {
  return parseErrorPayloadText(stdout) ?? parseErrorPayloadText(stderr);
}

function isTruncatedPayload(payload: IParsedErrorPayload | null): payload is ITruncatedErrorPayload {
  return (
    payload !== null &&
    payload.code === "events_journal_truncated" &&
    payload.since !== undefined &&
    payload.floor !== undefined &&
    payload.head !== undefined
  );
}

function hasDisabledMarker(text: string): boolean {
  const normalized = text.toLowerCase();
  return (
    normalized.includes("events_journal_disabled") ||
    normalized.includes("events journal is disabled") ||
    (normalized.includes("events journal") && normalized.includes("disabled"))
  );
}

function isDisabledPayload(payload: IParsedErrorPayload | null): boolean {
  if (!payload) {
    return false;
  }

  return payload.code === "events_journal_disabled" || hasDisabledMarker(payload.error ?? "");
}

function isUnsupportedError(stderr: string): boolean {
  const normalized = stderr.toLowerCase();
  if (hasDisabledMarker(normalized)) {
    return false;
  }

  return (
    /unknown (command|flag)/i.test(normalized) ||
    normalized.includes("flag provided but not defined") ||
    normalized.includes("unknown shorthand flag") ||
    normalized.includes("unrecognized command") ||
    (normalized.includes("no help topic") && normalized.includes("events"))
  );
}

/**
 * Classifies and parses one `bd events tail ... --json` execution. Unexpected
 * failures throw so the monitor can report them once per project.
 */
export function parseEventsJournalOutput(stdout: string, stderr: string, exitCode: number): ReadEventsJournalResult {
  if (exitCode !== 0) {
    const payload = findErrorPayload(stdout, stderr);
    if (isTruncatedPayload(payload)) {
      return { kind: "truncated", since: payload.since, floor: payload.floor, head: payload.head };
    }
    if (isDisabledPayload(payload) || hasDisabledMarker(stderr) || hasDisabledMarker(stdout)) {
      return { kind: "disabled" };
    }
    if (isUnsupportedError(stderr) || isUnsupportedError(stdout)) {
      return { kind: "unsupported" };
    }

    const message = stderr.trim() || stdout.trim() || `bd events tail exited with code ${exitCode}`;
    throw new Error(`bd events tail failed in project: ${message}`);
  }

  // Newer bd versions exit 0 and print a note on stderr when the journal is off.
  if (hasDisabledMarker(stderr)) {
    return { kind: "disabled" };
  }

  const records: IBeadsJournalRecord[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to parse bd events tail JSON line: ${message}`);
    }
    collectRecords(parsed, records);
  }

  return { kind: "records", records };
}

export async function readEventsJournal(
  projectPath: string,
  since: number,
  limit: number,
  options: IEventsJournalOptions = {},
): Promise<ReadEventsJournalResult> {
  const runner = options.runner ?? runBeadsCliCommand;
  const result = await runner(
    ["events", "tail", "--since", String(since), "--limit", String(limit), "--json"],
    projectPath,
  );
  return parseEventsJournalOutput(result.stdout, result.stderr, result.exitCode);
}

function parseConfigGetValue(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return "";
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    const payload = unwrapDataEnvelope(parsed);
    if (isObject(payload)) {
      const value = getProperty(payload, "value");
      if (typeof value === "string") {
        return value;
      }
      if (typeof value === "boolean") {
        return value ? "true" : "false";
      }
    }
  } catch {
    return trimmed;
  }

  return trimmed;
}

function formatCliFailure(args: string[], stderr: string, exitCode: number): string {
  return `bd ${args.join(" ")} exited with code ${exitCode}${stderr ? `: ${stderr.trim()}` : ""}`;
}

/** Best-effort: ensures `events-journal: true` is set for a configured project. */
export async function enableEventsJournal(projectPath: string, options: IEventsJournalOptions = {}): Promise<void> {
  const runner = options.runner ?? runBeadsCliCommand;
  const getArgs = ["config", "get", "events-journal", "--json"];
  const getResult = await runner(getArgs, projectPath);
  if (getResult.exitCode !== 0) {
    throw new Error(formatCliFailure(getArgs, getResult.stderr || getResult.stdout, getResult.exitCode));
  }

  if (parseConfigGetValue(getResult.stdout).trim().toLowerCase() === "true") {
    return;
  }

  const setArgs = ["config", "set", "events-journal", "true"];
  const setResult = await runner(setArgs, projectPath);
  if (setResult.exitCode !== 0) {
    throw new Error(formatCliFailure(setArgs, setResult.stderr || setResult.stdout, setResult.exitCode));
  }
}

/**
 * Enables the journal once per configured project path per process. Failures are
 * logged and cached so project loads do not retry a broken workspace every time.
 */
export function ensureEventsJournalEnabled(projectPath: string, options: IEventsJournalOptions = {}): Promise<void> {
  const existingAttempt = enableAttempts.get(projectPath);
  if (existingAttempt) {
    return existingAttempt;
  }

  const attempt = enableEventsJournal(projectPath, options).catch((error: unknown) => {
    console.warn(`Could not enable the Beads events journal for ${projectPath}:`, error);
  });
  enableAttempts.set(projectPath, attempt);
  return attempt;
}

export function resetEventsJournalEnableAttemptsForTests(): void {
  enableAttempts.clear();
}
