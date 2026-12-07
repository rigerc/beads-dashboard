import { describe, expect, it } from "vitest";

import type { IIssueListFilters, ISsue, ViewMode } from "../../types";
import { buildIssueListModel, DEFAULT_ISSUE_FILTERS } from "../issueListView";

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

// Deliberately not in the order the list shows them.
const issues: ISsue[] = [
  issue("open-1", { labels: ["ui"], created_at: "2026-03-02T00:00:00Z" }),
  issue("closed-1", { status: "closed", issue_type: "bug" }),
  issue("child-1", { parent: "epic-1", assignee: "Sam", due_at: "2026-04-01T00:00:00Z" }),
  issue("progress-1", { status: "in_progress", issue_type: "bug", due_at: "2026-03-05T00:00:00Z" }),
  issue("epic-1", { issue_type: "epic" }),
];

function orderedIds(
  filters: Partial<IIssueListFilters> = {},
  viewMode: ViewMode = "compact",
  expandedEpics: string[] = [],
): string[] {
  return buildIssueListModel({
    issues,
    filters: { ...DEFAULT_ISSUE_FILTERS, ...filters },
    viewMode,
    expandedEpics,
  }).ordered.map((entry) => entry.id);
}

describe("buildIssueListModel", () => {
  it("shows epics collapsed until they are expanded, then follows them with their children", () => {
    expect(orderedIds()).toEqual(["epic-1", "progress-1", "open-1", "closed-1"]);
    expect(orderedIds({}, "compact", ["alpha:epic-1"])).toEqual([
      "epic-1",
      "child-1",
      "progress-1",
      "open-1",
      "closed-1",
    ]);
  });

  it("orders the board column by column and skips collapsed columns", () => {
    expect(orderedIds({}, "kanban")).toEqual(["open-1", "epic-1", "progress-1", "closed-1"]);
    expect(orderedIds({}, "kanban", ["alpha:epic-1"])).toEqual([
      "open-1",
      "epic-1",
      "child-1",
      "progress-1",
      "closed-1",
    ]);
    const collapsed = buildIssueListModel({
      issues,
      filters: DEFAULT_ISSUE_FILTERS,
      viewMode: "kanban",
      collapsedColumns: ["open"],
    });
    expect(collapsed.ordered.map((entry) => entry.id)).toEqual(["progress-1", "closed-1"]);
  });

  it("keeps a child under its epic on the board even when its own status would not match the tab", () => {
    const model = buildIssueListModel({
      issues,
      filters: { ...DEFAULT_ISSUE_FILTERS, status: "epics" },
      viewMode: "kanban",
    });
    const openColumn = model.columns.find((column) => column.status === "open");
    expect(openColumn?.cards.map((card) => card.issue.id)).toEqual(["epic-1"]);
    // The status tab only matched epics, but the child still nests under its epic.
    expect(openColumn?.cards[0].children.map((child) => child.id)).toEqual(["child-1"]);
  });

  it("leaves a child on its own when its epic is filtered out", () => {
    const model = buildIssueListModel({
      issues,
      filters: { ...DEFAULT_ISSUE_FILTERS, search: "child-1" },
      viewMode: "kanban",
    });
    expect(model.columns.flatMap((column) => column.cards).map((card) => card.issue.id)).toEqual(["child-1"]);
    expect(model.epicGroups).toHaveLength(0);
  });

  it("searches labels and assignees as well as text", () => {
    expect(orderedIds({ status: "open", search: "ui" })).toEqual(["open-1"]);
    expect(orderedIds({ status: "open", search: "sam" })).toEqual(["child-1"]);
  });

  it("filters by type and label", () => {
    expect(orderedIds({ types: ["bug"] })).toEqual(["progress-1", "closed-1"]);
    expect(orderedIds({ labels: ["ui"] })).toEqual(["open-1"]);
  });

  it("sorts by due date with undated issues last, and by creation", () => {
    expect(orderedIds({ status: "open", sort: "due" })[0]).toBe("child-1");
    expect(orderedIds({ status: "open", sort: "newest" })[0]).toBe("open-1");
  });

  it("keeps same-named issues of different projects apart", () => {
    const model = buildIssueListModel({
      issues: [issue("x-1"), issue("x-1", { project: "beta" })],
      filters: DEFAULT_ISSUE_FILTERS,
      viewMode: "compact",
    });
    expect(model.ordered).toHaveLength(2);
  });
});
