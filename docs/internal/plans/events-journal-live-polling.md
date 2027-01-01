# Plan: journal-based live state polling

Status: implemented
Scope: server live-change detection and project configuration. Frontend WebSocket
protocol and `useLiveUpdates` stay unchanged.

Today `server/changeMonitor.ts` notices outside changes by running
`bd list --json --all --no-pager --limit 0` for every viewed project every
`LIVE_POLL_INTERVAL_MS` (10 s) and hashing the whole list. The Beads **events
journal** gives us an ordered, gapless, incremental record of committed issue
mutations (`create`, `update`, `close`, `delete`, `dep_add`, `dep_remove`,
`comment`) that can be read from a sequence checkpoint. This plan switches live
polling to that journal, enables the journal by default for projects added to
the dashboard, and keeps full-list polling as a fallback and reconciliation
safety net.

## Goals

- Detect outside changes with incremental journal reads instead of full
  `bd list` snapshots on every poll.
- Turn the journal on (`bd config set events-journal true`) for projects added
  through **Manage Projects**, including already-configured entries.
- Preserve existing behaviour: poll only projects a WebSocket client reports as
  viewed (`watch-projects`), announce changes as the current `project-changed`
  message, and stay silent on first baseline.
- Degrade safely: older `bd` without `bd events`, a disabled journal,
  truncated checkpoints, journal resets, and unjournaled writes (sync, raw SQL,
  compaction/restore) must not break or silently stall live updates.

## Non-goals

- No `bd events tail --follow` long-lived processes. Polling with a cursor fits
  the existing watch/unwatch lifecycle, avoids per-project child process
  cleanup, and the docs recommend polling unless the delay is the point.
- No HTTP `bd serve` integration; the dashboard continues to use the `bd` CLI.
- No frontend changes: `watch-projects`, `project-changed`, reconnect/coalesce
  behaviour, and Dashboard/All Projects "nothing watched" semantics stay as-is.
- No journal enabling for projects found by automatic `BEADS_ROOT` scanning;
  only paths added/configured through the dashboard settings (`.projects.json`).

## Decisions

| Decision | Choice |
| - | - |
| Journal polling | `bd events tail --since <cursor> --limit 500 --json` on `LIVE_POLL_INTERVAL_MS` |
| Enable journal | best-effort `bd config set events-journal true` on add/update-path and once for existing configured projects |
| Baseline | drain existing records silently, then read current snapshot; start notifying from the drained head |
| Disabled / unsupported journal | fall back to the existing `getProjectChangeSnapshot` signature polling for that project |
| Truncated checkpoint | use the error's `head` to advance the cursor and emit one change (re-baseline), log once |
| Unjournaled changes / seq reset | periodic full-snapshot reconciliation (new `LIVE_RECONCILE_INTERVAL_MS`, default 60 s) |
| Dashboard's own writes | keep direct broadcasts; journal will also see them, duplicate `project-changed` is harmless and browser-coalesced |
| Cursor storage | in-memory per project path; reset on server restart and re-baselined silently |

## Enabling the journal by default

New module `server/eventsJournal.ts` owns all journal CLI interaction:

```ts
export interface IBeadsJournalRecord {
  seq: number;
  op: "create" | "update" | "close" | "delete" | "dep_add" | "dep_remove" | "comment";
  issue_id: string;
  issue: unknown | null;
  // dep/comment/actor/ts are parsed but not required by the watcher
}

export type ReadEventsJournalResult =
  | { kind: "records"; records: IBeadsJournalRecord[] }
  | { kind: "disabled" }
  | { kind: "truncated"; since: number; floor: number; head: number }
  | { kind: "unsupported" };

export async function enableEventsJournal(projectPath: string): Promise<void>;
export async function readEventsJournal(projectPath: string, since: number, limit: number): Promise<ReadEventsJournalResult>;
export function parseEventsJournalOutput(stdout: string, stderr: string, exitCode: number): ReadEventsJournalResult;
```

- `enableEventsJournal` runs `bd config get events-journal --json` first and
  runs `bd config set events-journal true` only when the value is not already
  `"true"`. This avoids rewriting `.beads/config.yaml` on every add/start.
- The config write is best-effort: log failures once and still add the project.
  The resulting project runs in snapshot fallback mode until the journal is
  enabled. A read-only or unsupported project must not fail the settings route.
- `readEventsJournal` runs `bd events tail --since <since> --limit <limit> --json`
  (also pass `--no-pager` if the CLI requires it for non-TTY output; verify
  against the installed `bd`). Parse JSON Lines from stdout, ignoring blank
  lines, and unwrap a `data` envelope if present. On non-zero exit, classify:
  - `events_journal_truncated` (JSON body, `stdout` or `stderr`, with
    `since`/`floor`/`head`) → `{ kind: "truncated", ... }`;
  - `events_journal_disabled` or stderr saying the journal is disabled →
    `{ kind: "disabled" }`;
  - unknown command/flag for `events` (older `bd`) → `{ kind: "unsupported" }`;
  - anything else → throw, reported once per project by the monitor.
- Test the parser against real `bd 1.5.1` output shape and keep the classifier
  independent of exact human wording where a JSON `code` exists.

### Where enabling runs

- `POST /api/settings/projects`: after `addProjectSetting` succeeds and the
  new entry validates, resolve its `resolvedPath` from the returned settings
  and call `enableEventsJournal`. Run it before/alongside `refreshProjects`,
  but catch failures so the project is still added.
- `PATCH /api/settings/projects`: after updating the path, enable the new
  resolved path (it is a newly added path); do not touch the removed path.
- Startup / refresh reconciliation: when `.projects.json` exists, run
  `enableEventsJournal` once per configured project per process (deduplicated
  by path, failures cached so they are not retried every refresh). This turns
  the journal on for projects added before this feature. Do not enable for
  auto-discovered projects when `.projects.json` is absent.
- Add a short note in the settings response? No wire-format change required;
  the watcher detects and falls back automatically. If a warning is desired,
  log server-side, not through the existing settings payload.

## Change monitor flow

Refactor `server/changeMonitor.ts` around per-project state instead of a single
signature map. Keep its public polling lifecycle (`watch`, `unwatch`, `poll`,
interval chaining, only-read-watched-projects, report errors once, `intervalMs:
0` disables) and its `parseWatchMessage` / `resolveLivePollInterval` exports.

```ts
interface IProjectWatchState {
  mode: "journal" | "snapshot";
  cursor?: number;          // last durably consumed journal seq
  signature?: string;       // snapshot fallback / reconciliation
  lastUpdatedAt?: string;
  baselinePending: boolean; // first journal read is silent
  failing: boolean;
  nextReconcileAt?: number;
  lastReportedError?: string;
}
```

Options become strategy-oriented, e.g.:

```ts
interface IChangeMonitorOptions<TProject extends IMonitoredProject> {
  intervalMs: number;
  reconcileIntervalMs: number;
  listProjects: () => TProject[];
  snapshot: (projectPath: string) => Promise<IProjectChangeSnapshot>;
  readJournal: (projectPath: string, since: number, limit: number) => Promise<ReadEventsJournalResult>;
  onChange: (project: TProject) => Promise<void> | void;
}
```

Keeping the snapshot reader injected makes the journal/fallback/reconcile paths
unit-testable without real `bd` processes.

### First watch / baseline

1. If no state exists for the project path, enter journal mode with
   `baselinePending: true`, `cursor: 0`.
2. Drain `readEventsJournal(path, cursor, LIMIT)` until an empty page, advancing
   `cursor` to the highest `seq` **without** calling `onChange`. Cap the
   baseline drain (e.g. 20 pages of 500 = 10 000 records); if still not caught
   up, switch to snapshot mode for that project rather than blocking the poll
   loop or reading an unbounded journal.
3. Read the current snapshot (`getProjectChangeSnapshot`) and store its
   `signature`/`lastUpdatedAt` for fallback and reconciliation.
4. Clear `baselinePending`. Subsequent non-empty journal reads advance `cursor`
   and call `onChange(project)` once per batch (not once per record).

Ordering matters: drain the journal *before* the snapshot. A mutation committed
between the drain and the snapshot is seen by the next journal read and only
causes a harmless duplicate refresh; a mutation between a snapshot and a drain
would be lost if we did it the other way around.

### Incremental poll

- In journal mode, skip the full snapshot and run one bounded `readEventsJournal`
  (`--limit` 500). If `records` is non-empty:
  - advance `cursor` to the highest `seq`;
  - call `onChange` once for the project;
  - if the page was full, continue draining in the same check up to a small
    bound (e.g. 10 pages), then let the next interval pick up the rest.
- A `comment` record also triggers `onChange`: comment bodies appear in the
  detail panel even though the issue snapshot is unchanged.
- Dashboard-originated mutations still broadcast directly and are also
  journaled; the monitor may emit a second `project-changed` for them. That is
  acceptable because `useLiveUpdates` coalesces within 250 ms and the refresh
  is idempotent. Do not try to identify self-writes by actor.
- Keep `cursor` after a project is unwatched so returning to it catches changes
  made while away on the next poll (same intent as the retained signatures
  today). Cap stale checkpoints by truncation handling rather than evicting
  them.

### Fallback, truncation, and reset

- `disabled` / `unsupported`: switch that project to `snapshot` mode and use
  the existing signature comparison at `LIVE_POLL_INTERVAL_MS`. Retry journal
  mode on a later watch cycle (not every poll, to avoid spamming `bd events`),
  or at least re-evaluate on server restart. Log once.
- `truncated`: set `cursor = head` from the error payload, emit `onChange` once
  (current state may differ because records were lost while away), log once,
  and continue in journal mode. On a silent baseline, just adopt `head`.
- Journal reset / unjournaled writes (sync, `bd dolt pull`, raw SQL,
  compaction/restore): no cursor or journal record announces these. Run the
  snapshot read on `LIVE_RECONCILE_INTERVAL_MS` (default 60 s, minimum 1 s, `0`
  disables) per watched project. If the signature differs from the stored one:
  - call `onChange` once;
  - reset `cursor` to `0` so the journal is re-baselined on the next poll; the
    resulting replay only produces harmless duplicate refresh notifications and
    recovers from a sequence counter reset (where an old cursor above the new
    head would otherwise read as forever caught up);
  - update `signature`/`lastUpdatedAt`.
- If a journal read throws transiently, keep the cursor unchanged, report the
  error once per project (same as today), and retry next interval.
- `resolveLivePollInterval` keeps its current meaning and default
  (`LIVE_POLL_INTERVAL_MS`, default 10 000, min 1 000, `0` disables all outside
  change detection). Add `resolveReconcileInterval` for the new variable.

### Wire-up in `server/app.ts`

- Keep `changeMonitor` wired to `projectsCache`, WebSocket clients, and
  `refreshProjectAfterMutation` + `broadcastUpdate({ type: "project-changed" })`.
- Replace `readSignature` with `snapshot: (projectPath) => getProjectChangeSnapshot(projectPath)`
  and `readJournal: (projectPath, since, limit) => readEventsJournal(projectPath, since, limit)`.
- Keep the `polledLastUpdatedAt` handling when `onChange` runs and when the
  snapshot path records a timestamp, so the sidebar's most-recent-change sort
  still updates.
- Start the configured-project enablement pass from `loadProjects`/startup
  without widening polling to unviewed projects.

## Tests

Server tests (`bun test server/__tests__`):

- New `server/__tests__/eventsJournal.test.ts`
  - parses multiple JSONL records, blank lines, a `comment` record, and a
    wrapped `data` envelope;
  - parses `events_journal_truncated` with `since`/`floor`/`head`;
  - classifies disabled and older-`bd` unknown-command output;
  - `enableEventsJournal` runs `config get` and only runs `config set
    events-journal true` when needed;
  - throws on unexpected failure output.
- Extend `server/__tests__/changeMonitor.test.ts` (and update its fake runner
  expectations):
  - still reads only viewed projects and keeps watching when one project fails;
  - baseline drains existing records silently, then emits once for new records;
  - multiple records in one batch emit one `onChange`; comments emit too;
  - a full page drains further records and advances the cursor without losing
    the backlog;
  - unwatch/rewatch catches changes made while nobody viewed the project;
  - truncated result advances to `head` and emits once;
  - disabled/unsupported switches to snapshot polling and still detects
    signature changes;
  - periodic reconciliation detects a snapshot change, emits once, and resets
    the cursor;
  - journal reset (cursor above new head) recovers via reconciliation;
  - `intervalMs: 0` still disables polling;
  - reconcile interval parsing/defaults.
- Extend `server/__tests__/projectSettings.test.ts` or route-level tests for:
  - adding a project triggers `bd config set events-journal true` for the
    resolved path;
  - a failed config write still adds the project;
  - path update enables the new path;
  - existing configured entries are reconciled once, and auto-discovered
    projects are not mutated.

Do not change `getProjectChangeSnapshot` semantics unless needed; its existing
test in `changeMonitor.test.ts` stays green.

## Documentation

- `README.md`:
  - **Live updates** section: describe journal-based polling via `bd events
    tail --since`, that adding a project through **Manage Projects** turns on
    `events-journal` in that project's `.beads/config.yaml` by default (and
    existing `.projects.json` entries are reconciled on startup), and that
    older/disabled/unsupported journals fall back to full-list polling.
  - Note the journal's boundaries (per clone/branch; sync/pull, raw SQL,
    compaction/restore are not journaled) and the periodic snapshot
    reconciliation that covers them.
  - Configuration table: add `LIVE_RECONCILE_INTERVAL_MS` (default `60000`,
    minimum `1000`, `0` disables) and update the `LIVE_POLL_INTERVAL_MS`
    description to journal poll cadence.
- `AGENTS.md` conventions: replace the polling bullet with the journal
  behaviour, the "only viewed projects" rule, enable-on-add default, fallback
  and reconciliation rules, and the new module ownership
  (`server/eventsJournal.ts`).
- Keep this plan in `docs/internal/plans/`; no other internal docs reference
  live polling today.

## Risks and edge cases

- **Project config mutation:** enabling writes `.beads/config.yaml` in each
  added workspace, which is intentionally a visible, version-control-friendly
  change in those repositories. Existing `.projects.json` entries are changed
  on upgrade. Failures are non-fatal and fall back to snapshot polling.
- **Older or disabled workspaces:** `bd events` may not exist or the journal may
  be off (a writer using another clone or an explicitly disabled workspace).
  Fallback keeps updates working, and the missing-journal case is logged.
- **Per-clone/per-branch limits:** a checkpoint is only meaningful for this
  clone/branch. Cursors are in-memory and reset on restart. Periodic snapshot
  reconciliation recovers state changes from sync/merge/raw SQL/reset, at the
  cost of one full `bd list` per watched project per reconcile interval.
- **Retention truncation:** if a checkpoint falls below the retained window,
  adopt `head` and notify once; intermediate changes are collapsed into one
  refresh, which is all the dashboard needs.
- **First baseline cost:** a previously enabled journal with a large retained
  history is drained once per server start; bounded page count falls back to
  snapshot mode rather than blocking.
- **Duplicate notifications:** dashboard mutations and cursor re-baselining can
  produce duplicate `project-changed` messages; the client coalesces them.
- **Journal polling still spawns `bd`:** one `bd events tail` process per viewed
  project per interval, just with much less output/work than `bd list --all`.

## Sequencing

1. Add `server/eventsJournal.ts` with result types, parser/classifier, reader,
   and enable helper, plus unit tests.
2. Refactor `changeMonitor.ts` to per-project state with journal baseline,
   incremental cursor polling, fallback, truncation, and reconciliation; extend
   tests.
3. Wire `app.ts`: inject journal reader and snapshot reader, enable journal on
   add/update-path and once for existing configured projects at startup, add
   `LIVE_RECONCILE_INTERVAL_MS`.
4. Update `README.md` and `AGENTS.md`; run `bun test server/__tests__/projectSettings.test.ts`,
   `bun test server/__tests__/changeMonitor.test.ts`,
   `bun run test:server`, and finally `bun run validate`.
