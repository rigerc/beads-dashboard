import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { createAutoMigratingBeadsCliRunner } from "./bdMigration";
import { TtlCache } from "./cache";
import {
  getIssueFromBeadsCli,
  runBeadsCli,
  type BeadsCliExecutionResult,
  type BeadsCliRunner,
} from "./getIssueFromBeadsCli";

export interface ICreateIssueData {
  id: string;
  title: string;
  description?: string;
  priority?: number;
  issue_type?: string;
  assignee?: string;
  /** Create this issue as a child of an epic or other parent issue. */
  parent?: string;
}

export interface IProjectIssuesOptions {
  status?: string;
  limit?: number;
  offset?: number;
  includeLabels?: boolean;
}

export interface IAllIssuesOptions {
  status?: string;
  limit?: number;
}

interface IBlockedIssue extends IIssue {
  blocked_by_count: number;
}

interface IJsonObjectMap {
  [key: string]: unknown;
}

export interface IStatusSummary {
  total_issues?: number;
  open_issues?: number;
  in_progress_issues?: number;
  closed_issues?: number;
  blocked_issues?: number;
  deferred_issues?: number;
  ready_issues?: number;
  overdue_issues?: number;
}

interface IStatusResponse {
  summary: IStatusSummary;
}

export interface IProjectStatsSummary {
  total: number;
  open: number;
  ready: number;
}

export interface ILabelCount {
  label: string;
  count: number;
}

type BeadsCliArgs = string[];
type IssueFieldValue = string | number | null;

// The dashboard refreshes its own views far more often than the underlying
// issues change, so these caches trade a little staleness for far fewer `bd`
// process spawns.
const STATUS_SUMMARY_TTL_MS = 30_000;
const LAST_UPDATED_AT_TTL_MS = 5 * 60_000;
const PROJECT_SCAN_TTL_MS = 5 * 60_000;

// Mutable copies so tests can shorten a TTL without rebuilding the instances.
let statusSummaryTtlMs = STATUS_SUMMARY_TTL_MS;
let lastUpdatedAtTtlMs = LAST_UPDATED_AT_TTL_MS;
let projectScanTtlMs = PROJECT_SCAN_TTL_MS;

const statusSummaryCache = new TtlCache<IStatusSummary>({ getTtlMs: () => statusSummaryTtlMs });
// `null` means "the project has no issues", which is different from "not cached".
const lastUpdatedAtCache = new TtlCache<string | null>({ getTtlMs: () => lastUpdatedAtTtlMs });
const projectScanCache = new TtlCache<IProject | null>({ getTtlMs: () => projectScanTtlMs });

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".nuxt",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
]);

function wrapBeadsCliRunner(runner: BeadsCliRunner): BeadsCliRunner {
  return createAutoMigratingBeadsCliRunner(runner, {
    onMigration: (projectPath, result) => {
      if (result.status === "migrated") {
        console.log(`Migrated Beads schema in ${projectPath}`);
      }
    },
  });
}

let beadsCliRunner: BeadsCliRunner = wrapBeadsCliRunner(runBeadsCli);

export interface IProject {
  name: string;
  path: string;
  issueCount?: number;
  /** `updated_at` of the most recently changed issue (any status), or undefined when the project has none. */
  lastUpdatedAt?: string;
  /** Present when the project has an icon; changes with the icon file. See `server/projectIcons.ts`. */
  iconVersion?: string;
}

export interface IEpicChild {
  id: string;
  title: string;
  status: IIssue["status"];
  priority: number;
  issue_type: string;
  closed_at?: string | null;
}

export interface IIssue {
  id: string;
  title: string;
  description: string;
  status: "open" | "in_progress" | "closed" | "blocked" | "deferred";
  priority: number;
  issue_type: string;
  assignee: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  deleted_at?: string | null;
  project?: string;
  /** ID of the parent issue when this issue belongs to an epic or other hierarchy. */
  parent?: string | null;
  /** Direct children, populated for hydrated epic details from `bd show --refs`. */
  children?: IEpicChild[];
  design?: string;
  acceptance_criteria?: string;
  notes?: string;
  estimated_minutes?: number | null;
  due_at?: string | null;
  defer_until?: string | null;
  close_reason?: string;
  pinned?: number;
  external_ref?: string | null;
  labels?: string[];
  dependencies?: IDependency[];
  blockedBy?: IDependency[];
  events?: IIssueEvent[];
  comments?: IComment[];
  isReady?: boolean;
  blockedByCount?: number;
}

export type DependencyType =
  | "blocks"
  | "related"
  | "parent-child"
  | "discovered-from"
  | "tracks"
  | "until"
  | "caused-by"
  | "validates"
  | "relates-to"
  | "supersedes";

export interface IDependency {
  issue_id: string;
  depends_on_id: string;
  type: DependencyType;
  created_at: string;
  created_by: string;
  title?: string;
  status?: string;
  priority?: number;
  issue_type?: string;
  closed_at?: string | null;
}

export interface IIssueEvent {
  id: number;
  issue_id: string;
  event_type: string;
  actor: string;
  old_value: string | null;
  new_value: string | null;
  comment: string | null;
  created_at: string;
}

export type CommentId = number | string;

export interface IComment {
  id: CommentId;
  issue_id: string;
  author: string;
  text: string;
  created_at: string;
}

export interface IProjectStats {
  total: number;
  open: number;
  in_progress: number;
  closed: number;
  blocked: number;
  ready: number;
  overdue: number;
  byPriority: Record<number, number>;
  byType: Record<string, number>;
}

function isJsonObject(value: unknown): value is IJsonObjectMap {
  return typeof value === "object" && value !== null;
}

function getProperty(value: IJsonObjectMap, propertyName: string): unknown {
  return Object.getOwnPropertyDescriptor(value, propertyName)?.value;
}

function unwrapBdJsonEnvelope(value: unknown): unknown {
  if (!isJsonObject(value)) {
    return value;
  }

  const data = getProperty(value, "data");
  if (data !== undefined) {
    return data;
  }

  return value;
}

function parseJsonPayload(stdout: string, commandName: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse ${commandName} JSON: ${message}`);
  }

  const payload = unwrapBdJsonEnvelope(parsed);
  if (isJsonObject(payload)) {
    const cliError = getStringProperty(payload, "error");
    if (cliError) {
      throw new Error(`${commandName} failed: ${cliError}`);
    }
  }

  return payload;
}

function getStringProperty(value: IJsonObjectMap, propertyName: string): string | undefined {
  const propertyValue = getProperty(value, propertyName);
  if (typeof propertyValue === "string") {
    return propertyValue;
  }

  return undefined;
}

function getNullableStringProperty(value: IJsonObjectMap, propertyName: string): string | null | undefined {
  const propertyValue = getProperty(value, propertyName);
  if (typeof propertyValue === "string" || propertyValue === null) {
    return propertyValue;
  }

  return undefined;
}

function getNumberProperty(value: IJsonObjectMap, propertyName: string): number | undefined {
  const propertyValue = getProperty(value, propertyName);
  if (typeof propertyValue === "number") {
    return propertyValue;
  }

  return undefined;
}

function getBooleanProperty(value: IJsonObjectMap, propertyName: string): boolean | undefined {
  const propertyValue = getProperty(value, propertyName);
  if (typeof propertyValue === "boolean") {
    return propertyValue;
  }

  return undefined;
}

function getBooleanLikeProperty(value: IJsonObjectMap, propertyName: string): boolean | undefined {
  const propertyValue = getProperty(value, propertyName);
  if (typeof propertyValue === "boolean") {
    return propertyValue;
  }
  if (propertyValue === "true") {
    return true;
  }
  if (propertyValue === "false") {
    return false;
  }

  return undefined;
}

function getObjectProperty(value: IJsonObjectMap, propertyName: string): IJsonObjectMap | undefined {
  const propertyValue = getProperty(value, propertyName);
  if (isJsonObject(propertyValue)) {
    return propertyValue;
  }

  return undefined;
}

function getArrayProperty(value: IJsonObjectMap, propertyName: string): unknown[] {
  const propertyValue = getProperty(value, propertyName);
  if (Array.isArray(propertyValue)) {
    return propertyValue;
  }

  return [];
}

function normalizeIssueStatus(status: string | undefined): IIssue["status"] {
  if (
    status === "open" ||
    status === "in_progress" ||
    status === "closed" ||
    status === "blocked" ||
    status === "deferred"
  ) {
    return status;
  }
  if (status === "hooked") {
    return "in_progress";
  }

  return "open";
}

interface INormalizedIssueEntry {
  raw: IJsonObjectMap;
  issue: IIssue;
}

type BlockerStateMode = "list" | "blocked" | "ready";

function normalizeIssueEntry(value: unknown): INormalizedIssueEntry | null {
  if (!isJsonObject(value)) {
    return null;
  }

  const id = getStringProperty(value, "id");
  if (!id) {
    return null;
  }

  const createdAt = getStringProperty(value, "created_at") || "";
  const issue: IIssue = {
    id,
    title: getStringProperty(value, "title") || id,
    description: getStringProperty(value, "description") || "",
    status: normalizeIssueStatus(getStringProperty(value, "status")),
    priority: getNumberProperty(value, "priority") ?? 2,
    issue_type: getStringProperty(value, "issue_type") || "task",
    assignee: getNullableStringProperty(value, "assignee") ?? null,
    created_at: createdAt,
    updated_at: getStringProperty(value, "updated_at") || createdAt,
    closed_at: getNullableStringProperty(value, "closed_at") ?? null,
  };

  const labels = getArrayProperty(value, "labels").filter((label) => typeof label === "string");
  if (labels.length > 0) {
    issue.labels = labels;
  }

  const parent = getNullableStringProperty(value, "parent");
  if (parent) {
    issue.parent = parent;
  }

  const pinnedNumber = getNumberProperty(value, "pinned");
  if (pinnedNumber !== undefined) {
    issue.pinned = pinnedNumber;
  }

  const pinnedBoolean = getBooleanProperty(value, "pinned");
  if (pinnedBoolean !== undefined) {
    issue.pinned = pinnedBoolean ? 1 : 0;
  }

  const metadata = getObjectProperty(value, "metadata");
  const isPinnedInMetadata = metadata ? getBooleanLikeProperty(metadata, "pinned") : undefined;
  if (isPinnedInMetadata !== undefined) {
    issue.pinned = isPinnedInMetadata ? 1 : 0;
  }

  return { raw: value, issue };
}

function normalizeIssueValues(values: unknown[]): INormalizedIssueEntry[] {
  const entries: INormalizedIssueEntry[] = [];
  for (const value of values) {
    const entry = normalizeIssueEntry(value);
    if (entry) {
      entries.push(entry);
    }
  }
  return entries;
}

function normalizeIssue(value: unknown): IIssue[] {
  const entry = normalizeIssueEntry(value);
  if (!entry) {
    return [];
  }

  return [entry.issue];
}

function getDependencyType(dependency: IJsonObjectMap): string | undefined {
  return getStringProperty(dependency, "type") ?? getStringProperty(dependency, "dependency_type");
}

/**
 * Newer bd versions leave blocked issues with a stored `open` status and count
 * all blocking edges in `dependency_count`, including edges to closed blockers.
 * Resolve active blockers from the list's dependency rows instead.
 */
function countActiveBlockersFromDependencies(raw: IJsonObjectMap, statusById: Map<string, string>): number | undefined {
  const dependencyValue = getProperty(raw, "dependencies");
  if (!Array.isArray(dependencyValue)) {
    return undefined;
  }

  let hasTypedDependency = false;
  let count = 0;
  for (const dependency of dependencyValue) {
    if (!isJsonObject(dependency)) {
      continue;
    }

    const dependencyType = getDependencyType(dependency);
    if (dependencyType === undefined) {
      continue;
    }
    hasTypedDependency = true;
    if (dependencyType !== "blocks") {
      continue;
    }

    const targetId = getStringProperty(dependency, "depends_on_id") ?? getStringProperty(dependency, "id");
    const targetStatus = targetId ? statusById.get(targetId) : undefined;
    if (targetStatus !== "closed") {
      count += 1;
    }
  }

  return hasTypedDependency ? count : undefined;
}

function getActiveBlockerCount(entry: INormalizedIssueEntry, statusById: Map<string, string>): number {
  const fromDependencies = countActiveBlockersFromDependencies(entry.raw, statusById);
  if (fromDependencies !== undefined) {
    return fromDependencies;
  }

  const blockedByCount = getNumberProperty(entry.raw, "blocked_by_count");
  if (blockedByCount !== undefined) {
    return blockedByCount;
  }

  return getNumberProperty(entry.raw, "dependency_count") ?? 0;
}

function applyBlockerState(entries: INormalizedIssueEntry[], mode: BlockerStateMode): IIssue[] {
  if (mode === "ready") {
    return entries.map(({ issue }) => ({ ...issue, blockedByCount: 0, isReady: true }));
  }

  const statusById = new Map(entries.map(({ issue }) => [issue.id, issue.status]));
  return entries.map((entry) => {
    const activeBlockers = getActiveBlockerCount(entry, statusById);
    const rawStatus = getStringProperty(entry.raw, "status");
    const isStoredOpen = rawStatus === undefined || rawStatus === "open";
    const status: IIssue["status"] = isStoredOpen && activeBlockers > 0 ? "blocked" : entry.issue.status;
    return {
      ...entry.issue,
      status,
      blockedByCount: activeBlockers,
      isReady: isStoredOpen && activeBlockers === 0,
    };
  });
}

function normalizeIssuesWithBlockerState(values: unknown[], mode: BlockerStateMode): IIssue[] {
  return applyBlockerState(normalizeIssueValues(values), mode);
}

function countLabels(issues: IIssue[]): ILabelCount[] {
  const countsByLabel = new Map<string, number>();
  for (const issue of issues) {
    for (const label of issue.labels ?? []) {
      countsByLabel.set(label, (countsByLabel.get(label) ?? 0) + 1);
    }
  }

  return Array.from(countsByLabel.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

async function runCli(args: BeadsCliArgs, projectPath: string, commandName: string): Promise<string> {
  const result = await beadsCliRunner(args, projectPath);
  if (result.exitCode !== 0) {
    throw new Error(`${commandName} failed in ${projectPath}: ${result.stderr || `exit ${result.exitCode}`}`);
  }

  return result.stdout;
}

function sortIssues(issues: IIssue[]): IIssue[] {
  return [...issues].sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }

    return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
  });
}

function applyPagination(issues: IIssue[], options: IProjectIssuesOptions): IIssue[] {
  const offset = options.offset ?? 0;
  const end = options.limit === undefined ? undefined : offset + options.limit;
  return issues.slice(offset, end);
}

function mapStatusResponse(payload: unknown): IStatusResponse {
  if (!isJsonObject(payload)) {
    return { summary: {} };
  }

  const summary = getProperty(payload, "summary");
  if (!isJsonObject(summary)) {
    return { summary: {} };
  }

  return {
    summary: {
      total_issues: getNumberProperty(summary, "total_issues"),
      open_issues: getNumberProperty(summary, "open_issues"),
      in_progress_issues: getNumberProperty(summary, "in_progress_issues"),
      closed_issues: getNumberProperty(summary, "closed_issues"),
      blocked_issues: getNumberProperty(summary, "blocked_issues"),
      deferred_issues: getNumberProperty(summary, "deferred_issues"),
      ready_issues: getNumberProperty(summary, "ready_issues"),
      overdue_issues: getNumberProperty(summary, "overdue_issues"),
    },
  };
}

async function fetchStatusSummary(projectPath: string): Promise<IStatusSummary> {
  const stdout = await runCli(["status", "--json"], projectPath, "bd status");
  return mapStatusResponse(parseJsonPayload(stdout, "bd status")).summary;
}

/**
 * Cached `bd status` summary for a project. Project loads refresh these
 * naturally, so the stats route can aggregate without extra `bd list` calls.
 */
export async function getProjectStatusSummary(projectPath: string): Promise<IStatusSummary> {
  const cachedSummary = statusSummaryCache.get(projectPath);
  if (cachedSummary !== undefined) {
    return cachedSummary;
  }

  return refreshStatusSummary(projectPath);
}

async function refreshStatusSummary(projectPath: string): Promise<IStatusSummary> {
  const summary = await fetchStatusSummary(projectPath);
  statusSummaryCache.set(projectPath, summary);
  return summary;
}

export interface IProjectStatusSummaryResult {
  path: string;
  summary: IStatusSummary | null;
}

/**
 * Status summaries for the given projects, loaded in parallel. A failing
 * project resolves to a null summary instead of failing the whole batch.
 */
export async function getProjectStatusSummaries(projectPaths: string[]): Promise<IProjectStatusSummaryResult[]> {
  return Promise.all(
    projectPaths.map(async (projectPath) => {
      try {
        return { path: projectPath, summary: await getProjectStatusSummary(projectPath) };
      } catch {
        return { path: projectPath, summary: null };
      }
    }),
  );
}

function countOpenIssues(summary: IStatusSummary): number {
  const total = summary.total_issues ?? 0;
  const closed = summary.closed_issues ?? 0;

  return Math.max(total - closed, 0);
}

/**
 * Refreshes one project after a dashboard mutation: one `bd status` run, then
 * the summary is written back into the cache and `lastUpdatedAt` is dropped so
 * the next project reload picks up the new timestamp. Returns the new
 * open-issue count for the caller's cached project entry.
 */
export async function refreshProjectSummary(projectPath: string): Promise<number> {
  const summary = await refreshStatusSummary(projectPath);
  lastUpdatedAtCache.delete(projectPath);
  return countOpenIssues(summary);
}

function summarizeIssues(issues: IIssue[], summary: IStatusSummary): IProjectStats {
  const byPriority: Record<number, number> = {};
  const byType: Record<string, number> = {};
  for (const issue of issues) {
    if (issue.status === "closed") {
      continue;
    }

    byPriority[issue.priority] = (byPriority[issue.priority] ?? 0) + 1;
    byType[issue.issue_type] = (byType[issue.issue_type] ?? 0) + 1;
  }

  return {
    total: summary.total_issues ?? issues.length,
    open: summary.open_issues ?? issues.filter((issue) => issue.status === "open").length,
    in_progress: summary.in_progress_issues ?? issues.filter((issue) => issue.status === "in_progress").length,
    closed: summary.closed_issues ?? issues.filter((issue) => issue.status === "closed").length,
    // `bd status` treats dependencies between issues with different ID prefixes
    // (such as dashboard-created UUIDs) as external and can report stale
    // blocked/ready counts, so derive these from the resolved issue list.
    blocked: issues.filter(
      (issue) =>
        issue.issue_type !== "epic" &&
        issue.status !== "closed" &&
        (issue.status === "blocked" || (issue.blockedByCount ?? 0) > 0),
    ).length,
    ready: issues.filter((issue) => issue.issue_type !== "epic" && issue.isReady === true).length,
    overdue: summary.overdue_issues ?? 0,
    byPriority,
    byType,
  };
}

export function setBeadsCliRunnerForTests(runner: BeadsCliRunner): void {
  beadsCliRunner = wrapBeadsCliRunner(runner);
}

/** Runs `bd` through the same injectable runner as the rest of the server. */
export function runBeadsCliCommand(args: string[], cwd: string): Promise<BeadsCliExecutionResult> {
  return beadsCliRunner(args, cwd);
}

export function resetBeadsCliRunnerForTests(): void {
  beadsCliRunner = wrapBeadsCliRunner(runBeadsCli);
}

export function clearStatusSummaryCache(): void {
  statusSummaryCache.clear();
}

export function clearLastUpdatedAtCache(): void {
  lastUpdatedAtCache.clear();
}

/** Drops one project's cached timestamp after a dashboard mutation. */
export function invalidateLastUpdatedAt(projectPath: string): void {
  lastUpdatedAtCache.delete(projectPath);
}

export function clearProjectScanCache(): void {
  projectScanCache.clear();
}

/**
 * Clears every project-level cache. A forced refresh must not reuse summaries,
 * timestamps, or `bd where` results that predate the reload.
 */
export function clearProjectDataCaches(): void {
  clearStatusSummaryCache();
  clearLastUpdatedAtCache();
  clearProjectScanCache();
}

export interface IProjectCacheTtlOverrides {
  statusSummaryMs?: number;
  lastUpdatedAtMs?: number;
  projectScanMs?: number;
}

export function setProjectCacheTtlsForTests(overrides: IProjectCacheTtlOverrides): void {
  if (overrides.statusSummaryMs !== undefined) {
    statusSummaryTtlMs = overrides.statusSummaryMs;
  }
  if (overrides.lastUpdatedAtMs !== undefined) {
    lastUpdatedAtTtlMs = overrides.lastUpdatedAtMs;
  }
  if (overrides.projectScanMs !== undefined) {
    projectScanTtlMs = overrides.projectScanMs;
  }
}

/** Clears the caches and restores the production TTLs after a test. */
export function resetProjectCachesForTests(): void {
  clearProjectDataCaches();
  statusSummaryTtlMs = STATUS_SUMMARY_TTL_MS;
  lastUpdatedAtTtlMs = LAST_UPDATED_AT_TTL_MS;
  projectScanTtlMs = PROJECT_SCAN_TTL_MS;
}

export async function scanProjectDirectory(projectPath: string): Promise<IProject | null> {
  const resolvedPath = path.resolve(projectPath);
  const result = await beadsCliRunner(["where", "--json"], resolvedPath);
  if (result.exitCode !== 0) {
    return null;
  }

  parseJsonPayload(result.stdout, "bd where");
  return {
    name: path.basename(resolvedPath),
    path: resolvedPath,
  };
}

/**
 * `scanProjectDirectory` with a 5 minute cache, used for configured project
 * paths so routine reloads do not re-run `bd where` for every project.
 * Settings changes and forced refreshes clear the cache.
 */
export async function scanProjectDirectoryCached(projectPath: string): Promise<IProject | null> {
  const resolvedPath = path.resolve(projectPath);
  const cachedProject = projectScanCache.get(resolvedPath);
  if (cachedProject !== undefined) {
    return cachedProject;
  }

  const project = await scanProjectDirectory(resolvedPath);
  projectScanCache.set(resolvedPath, project);
  return project;
}

export async function scanForProjects(rootDir: string): Promise<IProject[]> {
  const projectsByPath = new Map<string, IProject>();

  async function scanDirectory(directoryPath: string): Promise<void> {
    const project = await scanProjectDirectory(directoryPath);
    if (project) {
      projectsByPath.set(project.path, project);
      return;
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(directoryPath, { withFileTypes: true });
    } catch {
      return;
    }

    // readdir order varies by filesystem; visit children in name order so a
    // scan issues the same bd calls everywhere.
    const directories = entries
      .filter((entry) => entry.isDirectory() && !SKIP_DIRS.has(entry.name))
      .map((entry) => entry.name)
      .sort();
    for (const name of directories) {
      await scanDirectory(path.join(directoryPath, name));
    }
  }

  await scanDirectory(path.resolve(rootDir));
  return Array.from(projectsByPath.values()).sort((a, b) => a.name.localeCompare(b.name));
}

async function fetchNormalizedProjectIssues(projectPath: string, status?: string): Promise<IIssue[]> {
  const args = ["list", "--json", "--all", "--no-pager", "--limit", "0"];
  if (status && status !== "all") {
    args.push("--status", status);
  }

  const stdout = await runCli(args, projectPath, "bd list");
  const payload = parseJsonPayload(stdout, "bd list");
  if (!Array.isArray(payload)) {
    throw new Error("bd list JSON was not an array");
  }

  return normalizeIssuesWithBlockerState(payload, "list");
}

export async function getProjectIssues(projectPath: string, options: IProjectIssuesOptions = {}): Promise<IIssue[]> {
  if (options.status === "ready") {
    return applyPagination(await getReadyIssues(projectPath), options);
  }
  if (options.status === "blocked") {
    return applyPagination(await getBlockedIssues(projectPath), options);
  }

  const issues = await fetchNormalizedProjectIssues(projectPath, options.status);
  return applyPagination(sortIssues(issues), options);
}

export interface IProjectChangeSnapshot {
  /** Differs after any change `bd list` reports: fields, labels, dependency or comment counts, removals. */
  signature: string;
  lastUpdatedAt?: string;
}

/** One uncached `bd list` of a project, condensed for change detection. */
export async function getProjectChangeSnapshot(projectPath: string): Promise<IProjectChangeSnapshot> {
  const stdout = await runCli(["list", "--json", "--all", "--no-pager", "--limit", "0"], projectPath, "bd list");
  const payload = parseJsonPayload(stdout, "bd list");
  if (!Array.isArray(payload)) {
    throw new Error("bd list JSON was not an array");
  }

  const lastUpdatedAt = payload
    .flatMap(normalizeIssue)
    .map((issue) => issue.updated_at)
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0];
  return { signature: createHash("sha1").update(JSON.stringify(payload)).digest("hex"), lastUpdatedAt };
}

export async function getAllIssues(projects: IProject[], options: IAllIssuesOptions = {}): Promise<IIssue[]> {
  const issuesByProject = await Promise.all(
    projects.map(async (project) => {
      const projectIssues = await getProjectIssues(project.path, { status: options.status });
      return projectIssues.map((issue) => ({ ...issue, project: project.name }));
    }),
  );
  return sortIssues(issuesByProject.flat()).slice(0, options.limit);
}

export async function getIssue(projectPath: string, issueId: string): Promise<IIssue | null> {
  return getIssueFromBeadsCli(projectPath, issueId, { includeRelated: true, runner: beadsCliRunner });
}

export interface IProjectStatsOptions {
  /** Also look up `lastUpdatedAt` (one extra `bd list` per project). Defaults to true. */
  includeLastUpdatedAt?: boolean;
}

export async function getProjectStats(projects: IProject[], options: IProjectStatsOptions = {}): Promise<IProject[]> {
  const includeLastUpdatedAt = options.includeLastUpdatedAt ?? true;
  return Promise.all(
    projects.map(async (project) => {
      const [summary, lastUpdatedAt] = await Promise.all([
        getProjectStatusSummary(project.path),
        includeLastUpdatedAt ? getLastUpdatedAt(project.path) : undefined,
      ]);
      return { ...project, issueCount: countOpenIssues(summary), lastUpdatedAt };
    }),
  );
}

/**
 * Stats for the projects that load successfully. Used for auto-discovered
 * projects so one unreadable or unmigratable workspace does not hide the rest.
 */
export async function getAvailableProjectStats(
  projects: IProject[],
  options: IProjectStatsOptions = {},
): Promise<IProject[]> {
  const results = await Promise.all(
    projects.map(async (project) => {
      try {
        return await getProjectStats([project], options);
      } catch (error) {
        console.error(`Skipping Beads project ${project.path}:`, error);
        return [];
      }
    }),
  );

  return results.flat();
}

// `bd list --sort updated` puts the most recently updated issue first, so one row is enough.
const LAST_UPDATED_ISSUE_ARGS: BeadsCliArgs = [
  "list",
  "--json",
  "--all",
  "--no-pager",
  "--sort",
  "updated",
  "--limit",
  "1",
];

async function getLastUpdatedAt(projectPath: string): Promise<string | undefined> {
  const cachedLastUpdatedAt = lastUpdatedAtCache.get(projectPath);
  if (cachedLastUpdatedAt !== undefined) {
    return cachedLastUpdatedAt ?? undefined;
  }

  const lastUpdatedAt = await fetchLastUpdatedAt(projectPath);
  lastUpdatedAtCache.set(projectPath, lastUpdatedAt ?? null);
  return lastUpdatedAt;
}

async function fetchLastUpdatedAt(projectPath: string): Promise<string | undefined> {
  const stdout = await runCli(LAST_UPDATED_ISSUE_ARGS, projectPath, "bd list");
  const payload = parseJsonPayload(stdout, "bd list");
  if (!Array.isArray(payload)) {
    throw new Error("bd list JSON was not an array");
  }

  return payload.flatMap(normalizeIssue)[0]?.updated_at || undefined;
}

export async function getDetailedProjectStats(projectPath: string): Promise<IProjectStats> {
  const [summary, issues] = await Promise.all([getProjectStatusSummary(projectPath), getProjectIssues(projectPath)]);
  return summarizeIssues(issues, summary);
}

function isUnsupportedFlagError(stderr: string, flagName: string): boolean {
  return /unknown flag|flag provided but not defined|unknown shorthand flag/i.test(stderr) && stderr.includes(flagName);
}

export async function createIssue(projectPath: string, data: ICreateIssueData): Promise<boolean> {
  const args = ["create", "--id", data.id, "--title", data.title, "--json"];
  if (data.description !== undefined) {
    args.push("--description", data.description);
  }
  if (data.priority !== undefined) {
    args.push("--priority", String(data.priority));
  }
  if (data.issue_type !== undefined) {
    args.push("--type", data.issue_type);
  }
  if (data.assignee !== undefined) {
    args.push("--assignee", data.assignee);
  }
  // Dashboard-created IDs are UUIDs, which do not match the project's issue prefix.
  // Newer bd requires --force for them and rejects combining --id with --parent.
  args.push("--force");

  let result = await beadsCliRunner(args, projectPath);
  if (result.exitCode !== 0 && isUnsupportedFlagError(result.stderr, "--force")) {
    result = await beadsCliRunner(args.slice(0, -1), projectPath);
  }
  if (result.exitCode !== 0) {
    return false;
  }

  if (data.parent !== undefined) {
    const parentResult = await beadsCliRunner(["update", data.id, "--parent", data.parent, "--json"], projectPath);
    return parentResult.exitCode === 0;
  }

  return true;
}

async function updateIssueField(
  projectPath: string,
  issueId: string,
  flagName: string,
  value: IssueFieldValue,
): Promise<boolean> {
  const result = await beadsCliRunner(
    ["update", issueId, flagName, value === null ? "" : String(value), "--json"],
    projectPath,
  );
  return result.exitCode === 0;
}

export async function updateIssueStatus(projectPath: string, issueId: string, status: string): Promise<boolean> {
  if (status !== "closed") {
    return updateIssueField(projectPath, issueId, "--status", status);
  }

  // Newer bd refuses to close a parent with open children or a live blocker without --force.
  const forcedArgs = ["update", issueId, "--status", status, "--json", "--force"];
  const forcedResult = await beadsCliRunner(forcedArgs, projectPath);
  if (forcedResult.exitCode === 0) {
    return true;
  }
  if (!isUnsupportedFlagError(forcedResult.stderr, "--force")) {
    return false;
  }

  const legacyResult = await beadsCliRunner(forcedArgs.slice(0, -1), projectPath);
  return legacyResult.exitCode === 0;
}

export async function updateIssuePriority(projectPath: string, issueId: string, priority: number): Promise<boolean> {
  return updateIssueField(projectPath, issueId, "--priority", priority);
}

export async function updateIssueTitle(projectPath: string, issueId: string, title: string): Promise<boolean> {
  return updateIssueField(projectPath, issueId, "--title", title);
}

export async function updateIssueDescription(
  projectPath: string,
  issueId: string,
  description: string,
): Promise<boolean> {
  return updateIssueField(projectPath, issueId, "--description", description);
}

export async function updateIssueNotes(projectPath: string, issueId: string, notes: string): Promise<boolean> {
  if (notes.length === 0) {
    const clearResult = await beadsCliRunner(["update", issueId, "--clear-notes", "--json"], projectPath);
    if (clearResult.exitCode === 0) {
      return true;
    }
    if (!isUnsupportedFlagError(clearResult.stderr, "--clear-notes")) {
      return false;
    }

    const legacyResult = await beadsCliRunner(["update", issueId, "--notes", "", "--json"], projectPath);
    return legacyResult.exitCode === 0;
  }

  // Newer bd refuses to replace non-empty notes without --force.
  const forcedResult = await beadsCliRunner(["update", issueId, "--notes", notes, "--json", "--force"], projectPath);
  if (forcedResult.exitCode === 0) {
    return true;
  }
  if (!isUnsupportedFlagError(forcedResult.stderr, "--force")) {
    return false;
  }

  const legacyResult = await beadsCliRunner(["update", issueId, "--notes", notes, "--json"], projectPath);
  return legacyResult.exitCode === 0;
}

export async function updateIssueDueDate(projectPath: string, issueId: string, dueAt: string | null): Promise<boolean> {
  return updateIssueField(projectPath, issueId, "--due", dueAt);
}

export async function deleteIssue(projectPath: string, issueId: string): Promise<boolean> {
  const result = await beadsCliRunner(["delete", issueId, "--force", "--json"], projectPath);
  return result.exitCode === 0;
}

export function closeAllDbs(): void {}

export async function getIssueDependencies(projectPath: string, issueId: string): Promise<IDependency[]> {
  const issue = await getIssueFromBeadsCli(projectPath, issueId, { includeRelated: true, runner: beadsCliRunner });
  return issue?.dependencies ?? [];
}

export async function getIssueBlockedBy(projectPath: string, issueId: string): Promise<IDependency[]> {
  const issue = await getIssueFromBeadsCli(projectPath, issueId, { includeRelated: true, runner: beadsCliRunner });
  return issue?.blockedBy ?? [];
}

export async function getIssueEvents(projectPath: string, issueId: string): Promise<IIssueEvent[]> {
  const issue = await getIssueFromBeadsCli(projectPath, issueId, { includeRelated: true, runner: beadsCliRunner });
  return issue?.events ?? [];
}

export async function getIssueComments(projectPath: string, issueId: string): Promise<IComment[]> {
  const issue = await getIssueFromBeadsCli(projectPath, issueId, { includeRelated: true, runner: beadsCliRunner });
  return issue?.comments ?? [];
}

export async function getAllLabels(projectPath: string): Promise<ILabelCount[]> {
  return countLabels(await getProjectIssues(projectPath));
}

export async function getReadyIssues(projectPath: string): Promise<IIssue[]> {
  // Derive ready work from the full list instead of `bd ready`: bd ignores
  // blocking edges whose endpoints have different ID prefixes, which includes
  // every pair of dashboard-created UUID issues.
  const issues = await fetchNormalizedProjectIssues(projectPath);

  // Epics are containers, so they are not actionable ready work even though bd lists them.
  return sortIssues(issues).filter((issue) => issue.issue_type !== "epic" && issue.isReady === true);
}

export async function getBlockedIssues(projectPath: string): Promise<IBlockedIssue[]> {
  const issues = await fetchNormalizedProjectIssues(projectPath);

  return sortIssues(issues)
    .filter(
      (issue) =>
        issue.issue_type !== "epic" &&
        issue.status !== "closed" &&
        (issue.status === "blocked" || (issue.blockedByCount ?? 0) > 0),
    )
    .map((issue) => ({
      ...issue,
      blocked_by_count: issue.blockedByCount ?? 0,
    }));
}

export async function toggleIssuePinned(projectPath: string, issueId: string): Promise<boolean> {
  const issue = await getIssueFromBeadsCli(projectPath, issueId, { runner: beadsCliRunner });
  if (!issue) {
    return false;
  }

  const pinnedValue = issue.pinned === 1 ? "false" : "true";
  const result = await beadsCliRunner(
    ["update", issueId, "--set-metadata", `pinned=${pinnedValue}`, "--json"],
    projectPath,
  );
  return result.exitCode === 0;
}

export async function addIssueLabel(projectPath: string, issueId: string, label: string): Promise<boolean> {
  const result = await beadsCliRunner(["update", issueId, "--add-label", label, "--json"], projectPath);
  return result.exitCode === 0;
}

export async function removeIssueLabel(projectPath: string, issueId: string, label: string): Promise<boolean> {
  const result = await beadsCliRunner(["update", issueId, "--remove-label", label, "--json"], projectPath);
  return result.exitCode === 0;
}
