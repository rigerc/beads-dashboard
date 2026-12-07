export interface IMonitoredProject {
  name: string;
  path: string;
}

/** Anything that differs after a change to a project's issues; equal values mean nothing changed. */
export type ReadProjectSignature = (projectPath: string) => Promise<string>;
export type ListMonitoredProjects<TProject> = () => TProject[];
export type ProjectChangeListener<TProject> = (project: TProject) => Promise<void> | void;

export interface IChangeMonitorOptions<TProject extends IMonitoredProject> {
  intervalMs: number;
  listProjects: ListMonitoredProjects<TProject>;
  readSignature: ReadProjectSignature;
  onChange: ProjectChangeListener<TProject>;
}

export const DEFAULT_LIVE_POLL_INTERVAL_MS = 10_000;
const MIN_LIVE_POLL_INTERVAL_MS = 1_000;
/** The message a browser sends to say which projects it has on screen. */
export const WATCH_PROJECTS_MESSAGE_TYPE = "watch-projects";

/** Reads `LIVE_POLL_INTERVAL_MS`; 0 turns polling off, and unusable values fall back to the default. */
export function resolveLivePollInterval(value: string | undefined): number {
  const interval = value?.trim() ? Number(value) : DEFAULT_LIVE_POLL_INTERVAL_MS;
  if (!Number.isFinite(interval) || interval < 0) {
    return DEFAULT_LIVE_POLL_INTERVAL_MS;
  }

  return interval === 0 ? 0 : Math.max(interval, MIN_LIVE_POLL_INTERVAL_MS);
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

/**
 * Notices changes made outside the dashboard (the `bd` CLI, agents) by polling the projects somebody is
 * viewing. While nothing is watched it spawns nothing.
 */
export class ProjectChangeMonitor<TProject extends IMonitoredProject> {
  // Kept after a project stops being watched, so a change made meanwhile is noticed on return.
  private readonly signatures = new Map<string, string>();
  private readonly failingProjects = new Set<string>();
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

  /** Compares every watched project with its last reading. The first reading of a project only records it. */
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

  private async check(project: TProject): Promise<void> {
    this.readingProjects.add(project.path);
    try {
      const signature = await this.options.readSignature(project.path);
      const previous = this.signatures.get(project.path);
      this.signatures.set(project.path, signature);
      this.failingProjects.delete(project.path);
      if (previous !== undefined && previous !== signature) {
        await this.options.onChange(project);
      }
    } catch (error) {
      // Report a broken project once, not on every poll.
      if (!this.failingProjects.has(project.path)) {
        this.failingProjects.add(project.path);
        console.error(`Error checking ${project.path} for changes:`, error);
      }
    } finally {
      this.readingProjects.delete(project.path);
    }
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
