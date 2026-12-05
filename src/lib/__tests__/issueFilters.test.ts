import { describe, expect, it } from "vitest";

import type { ISsue } from "../../types";
import { isOverdueIssue, matchesStatusFilter } from "../issueFilters";

const now = new Date("2026-03-10T12:00:00Z");

function issue(overrides: Partial<ISsue>): ISsue {
  return {
    id: "A-1",
    title: "Issue",
    description: "",
    status: "open",
    priority: 2,
    issue_type: "task",
    assignee: null,
    created_at: "2026-03-01T00:00:00Z",
    updated_at: "2026-03-01T00:00:00Z",
    closed_at: null,
    ...overrides,
  };
}

describe("isOverdueIssue", () => {
  it("is true only for unclosed issues past their due date", () => {
    expect(isOverdueIssue(issue({ due_at: "2026-03-09T00:00:00Z" }), now)).toBe(true);
    expect(isOverdueIssue(issue({ due_at: "2026-03-11T00:00:00Z" }), now)).toBe(false);
    expect(isOverdueIssue(issue({ due_at: "2026-03-09T00:00:00Z", status: "closed" }), now)).toBe(false);
    expect(isOverdueIssue(issue({}), now)).toBe(false);
  });
});

describe("matchesStatusFilter", () => {
  it("leaves epics out of ready and blocked work", () => {
    expect(matchesStatusFilter(issue({ isReady: true }), "ready", now)).toBe(true);
    expect(matchesStatusFilter(issue({ isReady: true, issue_type: "epic" }), "ready", now)).toBe(false);
    expect(matchesStatusFilter(issue({ status: "blocked" }), "blocked", now)).toBe(true);
    expect(matchesStatusFilter(issue({ status: "blocked", issue_type: "epic" }), "blocked", now)).toBe(false);
  });

  it("matches plain status filters, epics and all", () => {
    expect(matchesStatusFilter(issue({ status: "in_progress" }), "in_progress", now)).toBe(true);
    expect(matchesStatusFilter(issue({ status: "in_progress" }), "open", now)).toBe(false);
    expect(matchesStatusFilter(issue({ issue_type: "epic" }), "epics", now)).toBe(true);
    expect(matchesStatusFilter(issue({ status: "deferred" }), "all", now)).toBe(true);
  });
});
