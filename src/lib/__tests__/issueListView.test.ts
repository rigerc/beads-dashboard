import { describe, expect, it } from "vitest";

import type { IIssueListFilters, ISsue, ViewMode } from "../../types";
import { COLLAPSED_EPIC_EXPANSION, OPEN_EPIC_EXPANSION, type IEpicExpansion } from "../epicExpansion";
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

function expandedEpics(...keys: string[]): IEpicExpansion {
  return { expanded: keys, collapsed: [], expandByDefault: false };
}

function orderedIds(
  filters: Partial<IIssueListFilters> = {},
  viewMode: ViewMode = "compact",
  epicExpansion: IEpicExpansion = COLLAPSED_EPIC_EXPANSION,
): string[] {
  return buildIssueListModel({
    issues,
    filters: { ...DEFAULT_ISSUE_FILTERS, ...filters },
    viewMode,
    epicExpansion,
  }).ordered.map((entry) => entry.id);
}

function buildFor(
  list: ISsue[],
  filters: Partial<IIssueListFilters>,
  epicExpansion: IEpicExpansion = COLLAPSED_EPIC_EXPANSION,
) {
  return buildIssueListModel({
    issues: list,
    filters: { ...DEFAULT_ISSUE_FILTERS, ...filters },
    viewMode: "compact",
    epicExpansion,
  });
}

describe("buildIssueListModel", () => {
  it("shows epics collapsed in All until they are expanded, then follows them with their children", () => {
    expect(orderedIds()).toEqual(["epic-1", "progress-1", "open-1", "closed-1"]);
    expect(orderedIds({}, "compact", expandedEpics("alpha:epic-1"))).toEqual([
      "epic-1",
      "child-1",
      "progress-1",
      "open-1",
      "closed-1",
    ]);
  });

  it("orders the board column by column and skips collapsed columns", () => {
    expect(orderedIds({}, "kanban")).toEqual(["open-1", "epic-1", "progress-1", "closed-1"]);
    expect(orderedIds({}, "kanban", expandedEpics("alpha:epic-1"))).toEqual([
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

  it("groups matching children under their epic in every filtered tab, open by default", () => {
    expect(orderedIds({ status: "open" }, "compact", OPEN_EPIC_EXPANSION)).toEqual(["epic-1", "child-1", "open-1"]);

    const collapsed: IEpicExpansion = { expanded: [], collapsed: ["alpha:epic-1"], expandByDefault: true };
    expect(orderedIds({ status: "open" }, "compact", collapsed)).toEqual(["epic-1", "open-1"]);
  });

  it("shows only the children that match the tab", () => {
    const mixed = [
      issue("epic-2", { issue_type: "epic", status: "deferred" }),
      issue("open-child", { parent: "epic-2" }),
      issue("closed-child", { parent: "epic-2", status: "closed" }),
    ];

    const open = buildFor(mixed, { status: "open" }, OPEN_EPIC_EXPANSION);
    expect(open.epicGroups.map((group) => group.children.map((child) => child.id))).toEqual([["open-child"]]);
    expect(open.ordered.map((entry) => entry.id)).toEqual(["epic-2", "open-child"]);

    const closed = buildFor(mixed, { status: "closed" }, OPEN_EPIC_EXPANSION);
    expect(closed.epicGroups.map((group) => group.children.map((child) => child.id))).toEqual([["closed-child"]]);
    expect(closed.ordered.map((entry) => entry.id)).toEqual(["epic-2", "closed-child"]);
  });

  it("keeps an epic as a header for Ready and Blocked work it owns", () => {
    const backlog = [
      issue("epic-3", { issue_type: "epic", status: "deferred" }),
      issue("ready-1", { parent: "epic-3", isReady: true }),
      issue("blocked-1", { parent: "epic-3", status: "blocked" }),
    ];

    expect(buildFor(backlog, { status: "ready" }, OPEN_EPIC_EXPANSION).ordered.map((entry) => entry.id)).toEqual([
      "epic-3",
      "ready-1",
    ]);
    expect(buildFor(backlog, { status: "blocked" }, OPEN_EPIC_EXPANSION).ordered.map((entry) => entry.id)).toEqual([
      "epic-3",
      "blocked-1",
    ]);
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
    const filters: IIssueListFilters = { ...DEFAULT_ISSUE_FILTERS, status: "open" };
    expect(buildFor(issues, { ...filters, sort: "due" }).filtered.map((entry) => entry.id)).toEqual([
      "child-1",
      "open-1",
      "epic-1",
    ]);
    expect(buildFor(issues, { ...filters, sort: "newest" }).filtered.map((entry) => entry.id)).toEqual([
      "open-1",
      "child-1",
      "epic-1",
    ]);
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
