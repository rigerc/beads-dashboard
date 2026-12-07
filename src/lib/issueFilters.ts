import type { ISsue, StatusFilter } from "../types";

export function isOverdueIssue(issue: ISsue, now: Date = new Date()): boolean {
  if (!issue.due_at || issue.status === "closed") {
    return false;
  }

  return new Date(issue.due_at) < now;
}

/** The status rules behind the issue list tabs and the dashboard counts, so the two always agree. */
export function matchesStatusFilter(issue: ISsue, filter: StatusFilter, now: Date = new Date()): boolean {
  switch (filter) {
    case "all":
      return true;
    case "epics":
      return issue.issue_type === "epic";
    // Epics are containers, not actionable work.
    case "ready":
      return issue.issue_type !== "epic" && Boolean(issue.isReady);
    case "blocked":
      return issue.issue_type !== "epic" && issue.status === "blocked";
    case "overdue":
      return isOverdueIssue(issue, now);
    case "open":
    case "in_progress":
    case "deferred":
    case "closed":
      return issue.status === filter;
  }
}
