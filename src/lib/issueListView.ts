import type { IEpicProgress, IIssueListFilters, ISsue, IssueSort, IssueStatus, StatusFilter, ViewMode } from "../types";
import { isEpicExpanded } from "./epicExpansion";
import { matchesStatusFilter } from "./issueFilters";

export const DEFAULT_ISSUE_FILTERS: IIssueListFilters = {
  status: "all",
  search: "",
  labels: [],
  types: [],
  sort: "default",
};

export const STATUS_FILTERS: readonly StatusFilter[] = [
  "all",
  "open",
  "in_progress",
  "ready",
  "blocked",
  "deferred",
  "overdue",
  "epics",
  "closed",
];

export const ISSUE_SORT_LABELS: Record<IssueSort, string> = {
  default: "Priority",
  updated: "Recently updated",
  newest: "Newest",
  oldest: "Oldest",
  due: "Due date",
};

export const ISSUE_SORTS: readonly IssueSort[] = ["default", "updated", "newest", "oldest", "due"];

export const KANBAN_STATUSES: readonly IssueStatus[] = ["open", "in_progress", "blocked", "deferred", "closed"];

/** Order of the status sections below the epics in the unfiltered list. */
const SECTION_STATUSES: readonly IssueStatus[] = ["in_progress", "blocked", "open", "deferred", "closed"];

export interface IEpicGroup {
  epic: ISsue;
  children: ISsue[];
}

export interface IStatusGroup {
  status: IssueStatus;
  issues: ISsue[];
}

/** One card on the board: an epic carries the children nested under it. */
export interface IKanbanCard {
  issue: ISsue;
  children: ISsue[];
}

export interface IKanbanColumn {
  status: IssueStatus;
  cards: IKanbanCard[];
}

export interface IIssueListModel {
  /** Issues passing every filter. */
  filtered: ISsue[];
  /** Epics with their children; filled for the "all" and "epics" list views. */
  epicGroups: IEpicGroup[];
  /** Non-empty status sections; filled for the "all" list view. */
  sections: IStatusGroup[];
  /** Plain rows; filled for list views with any other status filter. */
  rows: ISsue[];
  /** One group per board column, empty ones included; filled for the board. */
  columns: IKanbanColumn[];
  /** Every issue in the order it appears on screen, each once. Keyboard navigation follows this. */
  ordered: ISsue[];
  epicProgressById: Map<string, IEpicProgress>;
}

export interface IBuildIssueListOptions {
  issues: ISsue[];
  filters: IIssueListFilters;
  viewMode: ViewMode;
  /** Board columns whose cards are hidden. */
  collapsedColumns?: readonly IssueStatus[];
  /** Keys of epics that show their children; every other epic is collapsed. */
  expandedEpics?: readonly string[];
  now?: Date;
}

/** Attribute each row or card carries so keyboard navigation can focus it. */
export const ISSUE_KEY_ATTRIBUTE = "data-issue-key";

type IssueComparator = (left: ISsue, right: ISsue) => number;

export function getIssueKey(issue: ISsue): string {
  return `${issue.project ?? ""}:${issue.id}`;
}

function toTime(value: string | null | undefined, fallback: number): number {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) ? fallback : time;
}

const compareUpdated: IssueComparator = (left, right) => toTime(right.updated_at, 0) - toTime(left.updated_at, 0);

const ISSUE_COMPARATORS: Record<Exclude<IssueSort, "default">, IssueComparator> = {
  updated: compareUpdated,
  newest: (left, right) => toTime(right.created_at, 0) - toTime(left.created_at, 0),
  oldest: (left, right) => toTime(left.created_at, 0) - toTime(right.created_at, 0),
  // Issues without a due date go last.
  due: (left, right) => {
    const leftDue = toTime(left.due_at, Number.MAX_SAFE_INTEGER);
    const rightDue = toTime(right.due_at, Number.MAX_SAFE_INTEGER);
    return leftDue - rightDue || left.priority - right.priority;
  },
};

/** "default" keeps the server's order (priority, then most recently updated). */
export function sortIssueList(issues: ISsue[], sort: IssueSort): ISsue[] {
  return sort === "default" ? issues : [...issues].sort(ISSUE_COMPARATORS[sort]);
}

function matchesSearch(issue: ISsue, search: string): boolean {
  const query = search.trim().toLowerCase();
  if (!query) {
    return true;
  }

  return [issue.title, issue.id, issue.description, issue.assignee, ...(issue.labels ?? [])].some((value) =>
    value?.toLowerCase().includes(query),
  );
}

/** Every filter except the status tab, which epic children ignore. */
function matchesRefinements(issue: ISsue, filters: IIssueListFilters): boolean {
  const labels = new Set(issue.labels ?? []);
  if (!filters.labels.every((label) => labels.has(label))) {
    return false;
  }

  if (filters.types.length > 0 && !filters.types.includes(issue.issue_type)) {
    return false;
  }

  return matchesSearch(issue, filters.search);
}

function groupChildren(issues: ISsue[]): Map<string, ISsue[]> {
  const childrenByParent = new Map<string, ISsue[]>();
  for (const issue of issues) {
    if (!issue.parent) {
      continue;
    }

    const parentKey = getIssueKey({ ...issue, id: issue.parent });
    childrenByParent.set(parentKey, [...(childrenByParent.get(parentKey) ?? []), issue]);
  }
  return childrenByParent;
}

function uniqueByKey(issues: ISsue[]): ISsue[] {
  return Array.from(new Map(issues.map((issue) => [getIssueKey(issue), issue])).values());
}

export function buildIssueListModel({
  issues,
  filters,
  viewMode,
  collapsedColumns = [],
  expandedEpics = [],
  now = new Date(),
}: IBuildIssueListOptions): IIssueListModel {
  const childrenByParent = groupChildren(issues);
  const epicProgressById = new Map<string, IEpicProgress>();
  for (const issue of issues) {
    const children = childrenByParent.get(getIssueKey(issue));
    if (issue.issue_type === "epic" && children) {
      const closed = children.filter((child) => child.status === "closed").length;
      epicProgressById.set(getIssueKey(issue), { closed, total: children.length });
    }
  }

  const filtered = sortIssueList(
    issues.filter((issue) => matchesStatusFilter(issue, filters.status, now) && matchesRefinements(issue, filters)),
    filters.sort,
  );
  const childrenOf = (epic: ISsue): ISsue[] =>
    sortIssueList(
      (childrenByParent.get(getIssueKey(epic)) ?? []).filter((child) => matchesRefinements(child, filters)),
      filters.sort,
    );
  /** True for epics and for children whose epic is not one of `displayedEpicKeys`. */
  const isTopLevel = (issue: ISsue, displayedEpicKeys: ReadonlySet<string>): boolean =>
    issue.issue_type === "epic" || !issue.parent || !displayedEpicKeys.has(getIssueKey({ ...issue, id: issue.parent }));
  const isExpanded = (issue: ISsue): boolean => isEpicExpanded(expandedEpics, getIssueKey(issue));

  const model: IIssueListModel = {
    filtered,
    epicGroups: [],
    sections: [],
    rows: [],
    columns: [],
    ordered: [],
    epicProgressById,
  };

  if (viewMode === "kanban") {
    const displayedEpicKeys = new Set(filtered.filter((issue) => issue.issue_type === "epic").map(getIssueKey));
    model.columns = KANBAN_STATUSES.map((status) => ({
      status,
      cards: filtered
        .filter((issue) => issue.status === status && isTopLevel(issue, displayedEpicKeys))
        .map((issue) => ({ issue, children: issue.issue_type === "epic" ? childrenOf(issue) : [] })),
    }));
    model.ordered = uniqueByKey(
      model.columns
        .filter((column) => !collapsedColumns.includes(column.status))
        .flatMap((column) =>
          column.cards.flatMap((card) => [card.issue, ...(isExpanded(card.issue) ? card.children : [])]),
        ),
    );
    return model;
  }

  if (filters.status !== "all" && filters.status !== "epics") {
    model.rows = filtered;
    model.ordered = filtered;
    return model;
  }

  model.epicGroups = filtered
    .filter((issue) => issue.issue_type === "epic")
    .map((epic) => ({ epic, children: childrenOf(epic) }));

  // Children are shown under their epic; keep them out of the standalone status sections.
  const displayedEpicKeys = new Set(model.epicGroups.map((group) => getIssueKey(group.epic)));
  const standalone = filtered.filter((issue) => issue.issue_type !== "epic" && isTopLevel(issue, displayedEpicKeys));

  if (filters.status === "all") {
    model.sections = SECTION_STATUSES.map((status) => ({
      status,
      issues: standalone.filter((issue) => issue.status === status),
    })).filter((section) => section.issues.length > 0);
  }

  model.ordered = uniqueByKey([
    ...model.epicGroups.flatMap((group) => [group.epic, ...(isExpanded(group.epic) ? group.children : [])]),
    ...model.sections.flatMap((section) => section.issues),
  ]);
  return model;
}
