import type { IBeadsJournalRecord, ReadEventsJournalResult } from "./eventsJournal";

export interface IMonitoredProject {
  name: string;
  path: string;
}

export interface IProjectChangeSnapshot {
  signature: string;
  lastUpdatedAt?: string;
}

/** Anything that differs after a change to a project's issues; equal values mean nothing changed. */
export type ReadProjectSnapshot = (projectPath: string) => Promise<IProjectChangeSnapshot>;
export type ReadProjectJournal = (
  projectPath: string,
  since: number,
  limit: number,
) => Promise<ReadEventsJournalResult>;
export type ListMonitoredProjects<TProject> = () => TProject[];
export type ProjectChangeListener<TProject> = (project: TProject) => Promise<void> | void;

export interface IChangeMonitorOptions<TProject extends IMonitoredProject> {
  intervalMs: number;
  reconcileIntervalMs: number;
  listProjects: ListMonitoredProjects<TProject>;
  snapshot: ReadProjectSnapshot;
  readJournal: ReadProjectJournal;
  onChange: ProjectChangeListener<TProject>;
}

type ProjectWatchMode = "journal" | "snapshot";
type JournalFallbackReason = "disabled" | "unsupported" | "backlog";

interface ITruncatedJournalResult {
  since: number;
  floor: number;
  head: number;
}

interface IProjectWatchState {
  mode: ProjectWatchMode;
  cursor?: number;
  signature?: string;
  lastUpdatedAt?: string;
  baselinePending: boolean;
  failing: boolean;
  nextReconcileAt?: number;
  lastReportedError?: string;
  journalFallbackLogged?: boolean;
  truncationLogged?: boolean;
}

export const DEFAULT_LIVE_POLL_INTERVAL_MS = 10_000;
export const DEFAULT_LIVE_RECONCILE_INTERVAL_MS = 60_000;
const MIN_LIVE_POLL_INTERVAL_MS = 1_000;
const MIN_LIVE_RECONCILE_INTERVAL_MS = 1_000;
const JOURNAL_PAGE_LIMIT = 500;
const JOURNAL_BASELINE_MAX_PAGES = 20;
const JOURNAL_INCREMENTAL_MAX_PAGES = 10;

/** The message a browser sends to say which projects it has on screen. */
export const WATCH_PROJECTS_MESSAGE_TYPE = "watch-projects";

function resolveIntervalSetting(value: string | undefined, defaultValue: number, minimumValue: number): number {
  const interval = value?.trim() ? Number(value) : defaultValue;
  if (!Number.isFinite(interval) || interval < 0) {
    return defaultValue;
  }

  return interval === 0 ? 0 : Math.max(interval, minimumValue);
}

/** Reads `LIVE_POLL_INTERVAL_MS`; 0 turns polling off, and unusable values fall back to the default. */
export function resolveLivePollInterval(value: string | undefined): number {
  return resolveIntervalSetting(value, DEFAULT_LIVE_POLL_INTERVAL_MS, MIN_LIVE_POLL_INTERVAL_MS);
}

/** Reads `LIVE_RECONCILE_INTERVAL_MS`; 0 turns snapshot reconciliation off. */
export function resolveReconcileInterval(value: string | undefined): number {
  return resolveIntervalSetting(value, DEFAULT_LIVE_RECONCILE_INTERVAL_MS, MIN_LIVE_RECONCILE_INTERVAL_MS);
}

/** The project names in a client's watch message, or null for anything else. */
export function parseWatchMessage(raw: string): string[] | null {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof message !== "object" || message === null || !("type" in message) || !("projects" in message)) {
    return null;
  }

  const { type, projects } = message;
  if (type !== WATCH_PROJECTS_MESSAGE_TYPE || !Array.isArray(projects)) {
    return null;
  }

  return projects.filter((name): name is string => typeof name === "string");
}

function highestSeq(records: IBeadsJournalRecord[], current: number): number {
  let highest = current;
  for (const record of records) {
    if (record.seq > highest) {
      highest = record.seq;
    }
  }

  return highest;
}

/**
 * Notices changes made outside the dashboard (the `bd` CLI, agents) by polling the projects somebody is
 * viewing. While nothing is watched it spawns nothing.
 */
export class ProjectChangeMonitor<TProject extends IMonitoredProject> {
  // Kept after a project stops being watched, so a change made meanwhile is noticed on return.
  private readonly states = new Map<string, IProjectWatchState>();
  private readonly readingProjects = new Set<string>();
  private readonly watches = new Map<object, ReadonlySet<string>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped whenever polling starts or stops, so only one chain of polls is ever scheduled. */
  private generation = 0;
  private isRunning = false;

  constructor(private readonly options: IChangeMonitorOptions<TProject>) {}

  /**
   * Replaces the projects `watcher` is viewing. A newly viewed project is checked straight away, and the
   * returned promise settles once that check has finished.
   */
  async watch(watcher: object, projectNames: readonly string[]): Promise<void> {
    const before = this.watchedNames();
    if (projectNames.length > 0) {
      this.watches.set(watcher, new Set(projectNames));
    } else {
      this.watches.delete(watcher);
    }

    const after = this.watchedNames();
    if (after.size === 0) {
      this.stop();
    } else if (this.options.intervalMs <= 0) {
      return;
    } else if (!this.isRunning) {
      this.isRunning = true;
      this.generation += 1;
      await this.run(this.generation);
    } else if (Array.from(after).some((name) => !before.has(name))) {
      await this.poll();
    }
  }

  async unwatch(watcher: object): Promise<void> {
    await this.watch(watcher, []);
  }

  /** Checks every watched project using the events journal, or the snapshot fallback. */
  async poll(): Promise<void> {
    const watched = this.watchedNames();
    const due = this.options
      .listProjects()
      .filter((project) => watched.has(project.name) && !this.readingProjects.has(project.path));
    await Promise.all(due.map((project) => this.check(project)));
  }

  private watchedNames(): Set<string> {
    return new Set(Array.from(this.watches.values()).flatMap((names) => Array.from(names)));
  }

  private getState(projectPath: string): IProjectWatchState {
    const existing = this.states.get(projectPath);
    if (existing) {
      return existing;
    }

    const state: IProjectWatchState = {
      mode: "journal",
      cursor: 0,
      baselinePending: true,
      failing: false,
    };
    this.states.set(projectPath, state);
    return state;
  }

  private async check(project: TProject): Promise<void> {
    this.readingProjects.add(project.path);
    const state = this.getState(project.path);
    try {
      if (state.mode === "journal") {
        if (state.baselinePending) {
          await this.baselineJournal(project, state);
        } else {
          await this.checkJournal(project, state);
        }
      } else {
        await this.checkSnapshot(project, state);
      }
      state.failing = false;
    } catch (error) {
      // Report a broken project once, not on every poll.
      if (!state.failing) {
        state.failing = true;
        console.error(`Error checking ${project.path} for changes:`, error);
      }
    } finally {
      this.readingProjects.delete(project.path);
    }
  }

  private async baselineJournal(project: TProject, state: IProjectWatchState): Promise<void> {
    let cursor = state.cursor ?? 0;
    let caughtUp = false;

    for (let page = 0; page < JOURNAL_BASELINE_MAX_PAGES; page += 1) {
      const result = await this.options.readJournal(project.path, cursor, JOURNAL_PAGE_LIMIT);
      if (result.kind === "disabled" || result.kind === "unsupported") {
        this.switchToSnapshot(state, project.path, result.kind);
        await this.baselineSnapshot(project, state);
        return;
      }

      if (result.kind === "truncated") {
        cursor = result.head;
        this.logTruncatedOnce(state, project.path, result);
        caughtUp = true;
        break;
      }

      if (result.records.length === 0) {
        caughtUp = true;
        break;
      }

      cursor = highestSeq(result.records, cursor);
      if (result.records.length < JOURNAL_PAGE_LIMIT) {
        caughtUp = true;
        break;
      }
    }

    state.cursor = cursor;
    if (!caughtUp) {
      // An enormous retained backlog should not block startup polling; snapshots cover it
      // until the next server restart re-evaluates the journal.
      this.switchToSnapshot(state, project.path, "backlog");
      await this.baselineSnapshot(project, state);
      return;
    }

    await this.baselineSnapshot(project, state);
    this.scheduleReconcile(state);
  }

  private async baselineSnapshot(project: TProject, state: IProjectWatchState): Promise<void> {
    const snapshot = await this.options.snapshot(project.path);
    state.signature = snapshot.signature;
    state.lastUpdatedAt = snapshot.lastUpdatedAt;
    state.baselinePending = false;
  }

  private async checkJournal(project: TProject, state: IProjectWatchState): Promise<void> {
    if (
      this.options.reconcileIntervalMs > 0 &&
      state.nextReconcileAt !== undefined &&
      Date.now() >= state.nextReconcileAt
    ) {
      const snapshot = await this.options.snapshot(project.path);
      const changedByReconcile = state.signature !== undefined && snapshot.signature !== state.signature;
      state.signature = snapshot.signature;
      state.lastUpdatedAt = snapshot.lastUpdatedAt;
      this.scheduleReconcile(state);
      if (changedByReconcile) {
        state.cursor = 0;
        await this.options.onChange(project);
        return;
      }
    }

    let cursor = state.cursor ?? 0;
    let changed = false;

    for (let page = 0; page < JOURNAL_INCREMENTAL_MAX_PAGES; page += 1) {
      const result = await this.options.readJournal(project.path, cursor, JOURNAL_PAGE_LIMIT);
      if (result.kind === "disabled" || result.kind === "unsupported") {
        state.cursor = cursor;
        this.switchToSnapshot(state, project.path, result.kind);
        await this.checkSnapshot(project, state);
        return;
      }

      if (result.kind === "truncated") {
        cursor = result.head;
        this.logTruncatedOnce(state, project.path, result);
        changed = true;
        break;
      }

      if (result.records.length === 0) {
        break;
      }

      cursor = highestSeq(result.records, cursor);
      changed = true;
      if (result.records.length < JOURNAL_PAGE_LIMIT) {
        break;
      }
    }

    state.cursor = cursor;
    if (changed) {
      await this.options.onChange(project);
    }
  }

  private async checkSnapshot(project: TProject, state: IProjectWatchState): Promise<void> {
    const snapshot = await this.options.snapshot(project.path);
    const previous = state.signature;
    state.signature = snapshot.signature;
    state.lastUpdatedAt = snapshot.lastUpdatedAt;
    if (previous !== undefined && previous !== snapshot.signature) {
      await this.options.onChange(project);
    }
  }

  private switchToSnapshot(state: IProjectWatchState, projectPath: string, reason: JournalFallbackReason): void {
    state.mode = "snapshot";
    state.baselinePending = false;
    if (!state.journalFallbackLogged) {
      state.journalFallbackLogged = true;
      console.warn(`Beads events journal ${reason} for ${projectPath}; falling back to snapshot polling.`);
    }
  }

  private logTruncatedOnce(state: IProjectWatchState, projectPath: string, result: ITruncatedJournalResult): void {
    if (state.truncationLogged) {
      return;
    }

    state.truncationLogged = true;
    console.warn(
      `Beads events journal truncated for ${projectPath} (since ${result.since}, floor ${result.floor}, head ${result.head}); re-baselining.`,
    );
  }

  private scheduleReconcile(state: IProjectWatchState): void {
    state.nextReconcileAt =
      this.options.reconcileIntervalMs > 0 ? Date.now() + this.options.reconcileIntervalMs : undefined;
  }

  private stop(): void {
    this.isRunning = false;
    this.generation += 1;
    clearTimeout(this.timer);
  }

  // Polls are chained rather than scheduled on an interval, so slow ones never pile up.
  private async run(generation: number): Promise<void> {
    await this.poll();
    if (generation === this.generation) {
      this.timer = setTimeout(() => void this.run(generation), this.options.intervalMs);
    }
  }
}
