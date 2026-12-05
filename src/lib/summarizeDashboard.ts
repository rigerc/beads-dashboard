import type { DashboardCountFilter, IProject, ISsue } from "../types";
import { matchesStatusFilter } from "./issueFilters";
import { sortProjects } from "./sortProjects";

/** Rows shown per dashboard list; the section header still reports the full total. */
export const DASHBOARD_LIST_LIMIT = 8;

export interface IDashboardIssueList {
  issues: ISsue[];
  total: number;
}

export interface IDashboardProject {
  project: IProject;
  inProgressCount: number;
}

export interface IDashboardSummary {
  counts: Record<DashboardCountFilter, number>;
  inProgress: IDashboardIssueList;
  /** Overdue or blocked issues, each listed once. */
  needsAttention: IDashboardIssueList;
  ready: IDashboardIssueList;
  recentlyUpdated: IDashboardIssueList;
  /** Most recently changed first. */
  projects: IDashboardProject[];
}

type IssueComparator = (left: ISsue, right: ISsue) => number;

function updatedTime(issue: ISsue): number {
  const time = Date.parse(issue.updated_at);
  return Number.isNaN(time) ? 0 : time;
}

function compareNewest(left: ISsue, right: ISsue): number {
  return updatedTime(right) - updatedTime(left);
}

// Priority 0 is the most urgent.
function compareUrgency(left: ISsue, right: ISsue): number {
  return left.priority - right.priority || compareNewest(left, right);
}

function toIssueList(issues: ISsue[], compare: IssueComparator): IDashboardIssueList {
  return { issues: [...issues].sort(compare).slice(0, DASHBOARD_LIST_LIMIT), total: issues.length };
}

export function summarizeDashboard(projects: IProject[], issues: ISsue[], now: Date = new Date()): IDashboardSummary {
  const open = issues.filter((issue) => matchesStatusFilter(issue, "open", now));
  const inProgress = issues.filter((issue) => matchesStatusFilter(issue, "in_progress", now));
  const ready = issues.filter((issue) => matchesStatusFilter(issue, "ready", now));
  const blocked = issues.filter((issue) => matchesStatusFilter(issue, "blocked", now));
  const overdue = issues.filter((issue) => matchesStatusFilter(issue, "overdue", now));

  return {
    counts: {
      open: open.length,
      in_progress: inProgress.length,
      ready: ready.length,
      blocked: blocked.length,
      overdue: overdue.length,
    },
    inProgress: toIssueList(inProgress, compareNewest),
    needsAttention: toIssueList(Array.from(new Set([...overdue, ...blocked])), compareUrgency),
    ready: toIssueList(ready, compareUrgency),
    recentlyUpdated: toIssueList(issues, compareNewest),
    projects: sortProjects(projects, "updated-desc").map((project) => ({
      project,
      inProgressCount: inProgress.filter((issue) => issue.project === project.name).length,
    })),
  };
}
