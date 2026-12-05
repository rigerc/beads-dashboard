import type { IProject } from "../types";

export type ProjectSortOrder = "name-asc" | "name-desc" | "issues-desc" | "issues-asc" | "updated-desc";

export type ProjectSortOrderChangeHandler = (order: ProjectSortOrder) => void;

export const PROJECT_SORT_ORDERS: readonly ProjectSortOrder[] = [
  "name-asc",
  "name-desc",
  "updated-desc",
  "issues-desc",
  "issues-asc",
];

export const DEFAULT_PROJECT_SORT_ORDER: ProjectSortOrder = "name-asc";

export function isProjectSortOrder(value: unknown): value is ProjectSortOrder {
  return typeof value === "string" && (PROJECT_SORT_ORDERS as readonly string[]).includes(value);
}

const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function compareNames(left: IProject, right: IProject): number {
  return nameCollator.compare(left.name, right.name);
}

function lastUpdatedTime(project: IProject): number {
  const time = project.lastUpdatedAt ? Date.parse(project.lastUpdatedAt) : Number.NaN;
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

function compareRecentlyUpdated(left: IProject, right: IProject): number {
  const leftTime = lastUpdatedTime(left);
  const rightTime = lastUpdatedTime(right);
  if (leftTime !== rightTime) {
    return rightTime > leftTime ? 1 : -1;
  }

  return compareNames(left, right);
}

/**
 * Returns a sorted copy. Names compare case-insensitively with natural number order ("app2" before "app10");
 * issue-count orders treat a missing count as 0 and break ties by name; "updated-desc" puts the most recently
 * changed project first and projects without a (valid) timestamp last.
 */
export function sortProjects(projects: readonly IProject[], order: ProjectSortOrder): IProject[] {
  const sortedProjects = [...projects];

  switch (order) {
    case "name-asc":
      return sortedProjects.sort(compareNames);
    case "name-desc":
      return sortedProjects.sort((left, right) => compareNames(right, left));
    case "issues-desc":
      return sortedProjects.sort(
        (left, right) => (right.issueCount ?? 0) - (left.issueCount ?? 0) || compareNames(left, right),
      );
    case "issues-asc":
      return sortedProjects.sort(
        (left, right) => (left.issueCount ?? 0) - (right.issueCount ?? 0) || compareNames(left, right),
      );
    case "updated-desc":
      return sortedProjects.sort(compareRecentlyUpdated);
  }
}
