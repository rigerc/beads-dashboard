import assert from "node:assert";
import { afterEach, describe, expect, spyOn, test } from "bun:test";

import {
  enableEventsJournal,
  ensureEventsJournalEnabled,
  parseEventsJournalOutput,
  readEventsJournal,
  resetEventsJournalEnableAttemptsForTests,
} from "../eventsJournal";
import type { BeadsCliExecutionResult, BeadsCliRunner } from "../getIssueFromBeadsCli";

interface IRecordedCall {
  cwd: string;
  args: string[];
}

function commandKey(cwd: string, args: string[]): string {
  return `${cwd} :: ${args.join(" ")}`;
}

function success(stdout: string): BeadsCliExecutionResult {
  return { exitCode: 0, stdout, stderr: "" };
}

function failure(stderr: string, stdout = ""): BeadsCliExecutionResult {
  return { exitCode: 1, stdout, stderr };
}

function createRunner(outputs: Map<string, BeadsCliExecutionResult>, calls: IRecordedCall[]): BeadsCliRunner {
  return async (args, cwd) => {
    calls.push({ cwd, args });
    const output = outputs.get(commandKey(cwd, args));
    assert(output, `Missing fake bd output for ${commandKey(cwd, args)}`);
    return output;
  };
}

function configGetOutput(value: string): BeadsCliExecutionResult {
  return success(JSON.stringify({ key: "events-journal", location: "config.yaml", schema_version: 1, value }));
}

afterEach(() => {
  resetEventsJournalEnableAttemptsForTests();
});

describe("parseEventsJournalOutput", () => {
  test("parses JSONL records, blank lines, a comment record, and wrapped data envelopes", () => {
    const stdout = [
      '{"seq":1,"ts":"2026-01-02T03:04:05Z","op":"create","issue_id":"bd-1","actor":"worker","issue":{"id":"bd-1"}}',
      "",
      '{"data":{"seq":2,"ts":"2026-01-02T03:04:06Z","op":"update","issue_id":"bd-1","issue":{"id":"bd-1","status":"in_progress"}}}',
      '{"seq":3,"ts":"2026-01-02T03:04:07Z","op":"comment","issue_id":"bd-1","issue":{"id":"bd-1"},"comment":{"id":"cmt-1","text":"hi"}}',
    ].join("\n");

    const result = parseEventsJournalOutput(stdout, "", 0);

    assert(result.kind === "records");
    expect(result.records).toHaveLength(3);
    expect(result.records[0]).toEqual({
      seq: 1,
      ts: "2026-01-02T03:04:05Z",
      op: "create",
      issue_id: "bd-1",
      actor: "worker",
      issue: { id: "bd-1" },
    });
    expect(result.records[1].seq).toBe(2);
    expect(result.records[1].op).toBe("update");
    expect(result.records[1].issue).toEqual({ id: "bd-1", status: "in_progress" });
    expect(result.records[2].op).toBe("comment");
    expect(result.records[2].comment).toEqual({ id: "cmt-1", text: "hi" });
  });

  test("returns an empty record list for empty stdout", () => {
    expect(parseEventsJournalOutput("\n", "", 0)).toEqual({ kind: "records", records: [] });
  });

  test("parses events_journal_truncated with since, floor and head", () => {
    const stdout = JSON.stringify({
      code: "events_journal_truncated",
      error: "events journal truncated: checkpoint 12 is below the retained window [41..980]",
      floor: 41,
      head: 980,
      schema_version: 1,
      since: 12,
    });

    expect(parseEventsJournalOutput(stdout, "", 1)).toEqual({
      kind: "truncated",
      since: 12,
      floor: 41,
      head: 980,
    });

    expect(parseEventsJournalOutput("", stdout, 1)).toEqual({
      kind: "truncated",
      since: 12,
      floor: 41,
      head: 980,
    });
  });

  test("classifies disabled journals from the stderr note and JSON error code", () => {
    const disabledNote =
      "note: the events journal is disabled for this workspace (enable with 'bd config set events-journal true')";
    expect(parseEventsJournalOutput("", disabledNote, 0)).toEqual({ kind: "disabled" });

    const codePayload = JSON.stringify({ code: "events_journal_disabled", error: "events journal is disabled" });
    expect(parseEventsJournalOutput(codePayload, "", 1)).toEqual({ kind: "disabled" });
  });

  test("classifies older bd unknown commands and flags as unsupported", () => {
    expect(parseEventsJournalOutput("", 'Error: unknown command "events" for "bd"', 1)).toEqual({
      kind: "unsupported",
    });
    expect(parseEventsJournalOutput("", "unknown flag: --since", 1)).toEqual({ kind: "unsupported" });
  });

  test("throws on unexpected failure output", () => {
    expect(() => parseEventsJournalOutput("", "database unavailable", 1)).toThrow("database unavailable");
  });
});

describe("readEventsJournal", () => {
  test("runs bd events tail with the cursor and limit", async () => {
    const calls: IRecordedCall[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    const args = ["events", "tail", "--since", "7", "--limit", "500", "--json"];
    outputs.set(commandKey("/p/alpha", args), success('{"seq":8,"op":"update","issue_id":"bd-1","issue":{}}\n'));

    const result = await readEventsJournal("/p/alpha", 7, 500, {
      runner: createRunner(outputs, calls),
    });

    expect(calls).toEqual([{ cwd: "/p/alpha", args }]);
    expect(result).toEqual({
      kind: "records",
      records: [{ seq: 8, op: "update", issue_id: "bd-1", issue: {} }],
    });
  });
});

describe("enableEventsJournal", () => {
  test("only runs config set when the journal is not already true", async () => {
    const calls: IRecordedCall[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    const getArgs = ["config", "get", "events-journal", "--json"];
    const setArgs = ["config", "set", "events-journal", "true"];
    outputs.set(commandKey("/p/alpha", getArgs), configGetOutput("false"));
    outputs.set(commandKey("/p/alpha", setArgs), success("Set events-journal = true"));

    await enableEventsJournal("/p/alpha", { runner: createRunner(outputs, calls) });
    expect(calls).toEqual([
      { cwd: "/p/alpha", args: getArgs },
      { cwd: "/p/alpha", args: setArgs },
    ]);

    calls.length = 0;
    outputs.set(commandKey("/p/beta", getArgs), configGetOutput("true"));
    await enableEventsJournal("/p/beta", { runner: createRunner(outputs, calls) });
    expect(calls).toEqual([{ cwd: "/p/beta", args: getArgs }]);
  });

  test("throws when config set fails", async () => {
    const calls: IRecordedCall[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    const getArgs = ["config", "get", "events-journal", "--json"];
    const setArgs = ["config", "set", "events-journal", "true"];
    outputs.set(commandKey("/p/alpha", getArgs), configGetOutput("false"));
    outputs.set(commandKey("/p/alpha", setArgs), failure("read-only workspace"));

    await expect(enableEventsJournal("/p/alpha", { runner: createRunner(outputs, calls) })).rejects.toThrow(
      "read-only workspace",
    );
  });
});

describe("ensureEventsJournalEnabled", () => {
  test("runs once per project path and caches failures without retrying", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    const calls: IRecordedCall[] = [];
    const outputs = new Map<string, BeadsCliExecutionResult>();
    const getArgs = ["config", "get", "events-journal", "--json"];
    const setArgs = ["config", "set", "events-journal", "true"];
    outputs.set(commandKey("/p/alpha", getArgs), configGetOutput("false"));
    outputs.set(commandKey("/p/alpha", setArgs), failure("read-only"));
    const runner = createRunner(outputs, calls);

    await Promise.all([
      ensureEventsJournalEnabled("/p/alpha", { runner }),
      ensureEventsJournalEnabled("/p/alpha", { runner }),
    ]);
    await ensureEventsJournalEnabled("/p/alpha", { runner });

    expect(calls).toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
