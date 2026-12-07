import type { AppView, IIssueListFilters, IIssueRef, IssueSort, StatusFilter, ViewMode } from "../types";
import { DEFAULT_ISSUE_FILTERS, ISSUE_SORTS, STATUS_FILTERS } from "./issueListView";

/** What the address bar describes. */
export interface IAppLocation {
  view: AppView;
  /** Null for all projects. */
  project: string | null;
  filters: IIssueListFilters;
  /** Null when the address leaves the layout to the remembered preference. */
  layout: ViewMode | null;
  /** The issue open in the detail panel. */
  issue: IIssueRef | null;
}

// Parameters this app owns. Anything else in the query string is left alone.
const OWNED_PARAMS = ["view", "project", "status", "q", "label", "type", "sort", "layout", "issue", "issueProject"];

const VIEW_MODES: readonly ViewMode[] = ["compact", "comfortable", "kanban"];

function pickValue<TValue extends string>(value: string | null, allowed: readonly TValue[]): TValue | undefined {
  return allowed.find((candidate) => candidate === value);
}

export function parseViewMode(value: string | null): ViewMode | null {
  return pickValue(value, VIEW_MODES) ?? null;
}

export function parseAppLocation(search: string): IAppLocation {
  const params = new URLSearchParams(search);
  const view: AppView = params.get("view") === "issues" ? "issues" : "dashboard";
  const issueId = params.get("issue");
  const issueProject = params.get("issueProject") ?? params.get("project");
  const status: StatusFilter = pickValue(params.get("status"), STATUS_FILTERS) ?? DEFAULT_ISSUE_FILTERS.status;
  const sort: IssueSort = pickValue(params.get("sort"), ISSUE_SORTS) ?? DEFAULT_ISSUE_FILTERS.sort;
  const isIssueList = view === "issues";

  return {
    view,
    project: isIssueList ? params.get("project") || null : null,
    filters: isIssueList
      ? { status, sort, search: params.get("q") ?? "", labels: params.getAll("label"), types: params.getAll("type") }
      : DEFAULT_ISSUE_FILTERS,
    layout: parseViewMode(params.get("layout")),
    issue: issueId && issueProject ? { id: issueId, project: issueProject } : null,
  };
}

/** The query string for a location, "?" included, keeping unrelated parameters of `currentSearch`. */
export function formatAppLocation(location: IAppLocation, currentSearch = ""): string {
  const params = new URLSearchParams(currentSearch);
  for (const name of OWNED_PARAMS) {
    params.delete(name);
  }

  if (location.view === "issues") {
    const { filters } = location;
    params.set("view", "issues");
    if (location.project) params.set("project", location.project);
    if (filters.status !== DEFAULT_ISSUE_FILTERS.status) params.set("status", filters.status);
    if (filters.search) params.set("q", filters.search);
    for (const label of filters.labels) params.append("label", label);
    for (const type of filters.types) params.append("type", type);
    if (filters.sort !== DEFAULT_ISSUE_FILTERS.sort) params.set("sort", filters.sort);
  }

  if (location.layout) params.set("layout", location.layout);

  if (location.issue) {
    params.set("issue", location.issue.id);
    // Within a project's own list the project parameter already names it.
    if (location.view !== "issues" || location.issue.project !== location.project) {
      params.set("issueProject", location.issue.project);
    }
  }

  const query = params.toString();
  return query ? `?${query}` : "";
}
