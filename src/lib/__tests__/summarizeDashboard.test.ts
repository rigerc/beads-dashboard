import { describe, expect, it } from "vitest";

import type { IProject, ISsue } from "../../types";
import { DASHBOARD_LIST_LIMIT, summarizeDashboard } from "../summarizeDashboard";

const now = new Date("2026-03-10T12:00:00Z");

function issue(id: string, overrides: Partial<ISsue> = {}): ISsue {
  return {
    id,
    project: "alpha",
    title: id,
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

function ids(issues: ISsue[]): string[] {
  return issues.map((entry) => entry.id);
}

const projects: IProject[] = [
  { name: "alpha", path: "/p/alpha", lastUpdatedAt: "2026-03-01T00:00:00Z" },
  { name: "beta", path: "/p/beta", lastUpdatedAt: "2026-03-05T00:00:00Z" },
];

describe("summarizeDashboard", () => {
  it("lists an issue that is both overdue and blocked once, most urgent first", () => {
    const summary = summarizeDashboard(
      projects,
      [
        issue("late", { priority: 3, due_at: "2026-03-02T00:00:00Z" }),
        issue("both", { priority: 1, status: "blocked", due_at: "2026-03-02T00:00:00Z" }),
        issue("stuck", { priority: 0, status: "blocked" }),
        issue("fine"),
      ],
      now,
    );

    expect(summary.counts).toEqual({ open: 2, in_progress: 0, ready: 0, blocked: 2, overdue: 2 });
    expect(ids(summary.needsAttention.issues)).toEqual(["stuck", "both", "late"]);
    expect(summary.needsAttention.total).toBe(3);
  });

  it("caps each list while keeping the full total, ordering work in progress newest first", () => {
    const issues = Array.from({ length: DASHBOARD_LIST_LIMIT + 2 }, (_, index) =>
      issue(`A-${index}`, { status: "in_progress", updated_at: `2026-03-0${1 + (index % 9)}T0${index % 10}:00:00Z` }),
    );
    issues.push(issue("newest", { status: "in_progress", updated_at: "2026-03-10T00:00:00Z" }));

    const summary = summarizeDashboard(projects, issues, now);

    expect(summary.inProgress.issues).toHaveLength(DASHBOARD_LIST_LIMIT);
    expect(summary.inProgress.total).toBe(DASHBOARD_LIST_LIMIT + 3);
    expect(summary.inProgress.issues[0]?.id).toBe("newest");
  });

  it("orders ready work by priority, then by most recent change", () => {
    const summary = summarizeDashboard(
      projects,
      [
        issue("low", { priority: 3, isReady: true }),
        issue("high-old", { priority: 1, isReady: true }),
        issue("high-new", { priority: 1, isReady: true, updated_at: "2026-03-04T00:00:00Z" }),
      ],
      now,
    );

    expect(ids(summary.ready.issues)).toEqual(["high-new", "high-old", "low"]);
  });

  it("puts the most recently changed project first and counts its work in progress", () => {
    const summary = summarizeDashboard(projects, [issue("A-1", { status: "in_progress" })], now);

    expect(summary.projects.map((entry) => [entry.project.name, entry.inProgressCount])).toEqual([
      ["beta", 0],
      ["alpha", 1],
    ]);
  });
});
