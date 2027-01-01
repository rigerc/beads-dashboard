import assert from "node:assert";

import type { ReadProjectJournal } from "../changeMonitor";
import type { IBeadsJournalRecord, ReadEventsJournalResult } from "../eventsJournal";

export type UnavailableJournalKind = "disabled" | "unsupported";

export interface IJournalCall {
  path: string;
  since: number;
  limit: number;
}

/** Stateful fake of the events journal reader for monitor tests. */
export class FakeJournal {
  readonly recordsByPath = new Map<string, IBeadsJournalRecord[]>();
  readonly calls: IJournalCall[] = [];
  private readonly unavailable = new Map<string, UnavailableJournalKind>();
  private readonly failing = new Set<string>();
  private readonly forcedResults = new Map<string, ReadEventsJournalResult[]>();

  addRecord(path: string, seq: number, op: IBeadsJournalRecord["op"] = "update"): void {
    const records = this.recordsByPath.get(path) ?? [];
    records.push({ seq, op, issue_id: `${path}-${seq}`, issue: { id: `${path}-${seq}` } });
    this.recordsByPath.set(path, records);
  }

  setUnavailable(path: string, kind: UnavailableJournalKind): void {
    this.unavailable.set(path, kind);
  }

  fail(path: string): void {
    this.failing.add(path);
  }

  forceNext(path: string, result: ReadEventsJournalResult): void {
    const results = this.forcedResults.get(path) ?? [];
    results.push(result);
    this.forcedResults.set(path, results);
  }

  readonly read: ReadProjectJournal = async (path, since, limit) => {
    this.calls.push({ path, since, limit });
    assert(!this.failing.has(path), "bd failed");

    const forced = this.forcedResults.get(path);
    if (forced && forced.length > 0) {
      const result = forced.shift();
      assert(result);
      return result;
    }

    const unavailable = this.unavailable.get(path);
    if (unavailable) {
      return { kind: unavailable };
    }

    const records = (this.recordsByPath.get(path) ?? [])
      .filter((record) => record.seq > since)
      .sort((left, right) => left.seq - right.seq)
      .slice(0, limit);
    return { kind: "records", records };
  };
}
