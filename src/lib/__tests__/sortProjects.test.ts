import { describe, expect, it } from "vitest";

import type { IProject } from "../../types";
import { isProjectSortOrder, sortProjects } from "../sortProjects";

const projects: IProject[] = [
  { name: "beta", path: "/p/beta", issueCount: 5, lastUpdatedAt: "2026-03-01T10:00:00Z" },
  { name: "Alpha", path: "/p/alpha", issueCount: 5, lastUpdatedAt: "2026-03-04T08:30:00Z" },
  { name: "app10", path: "/p/app10", issueCount: 0, lastUpdatedAt: "not a date" },
  { name: "app2", path: "/p/app2" },
  { name: "gamma", path: "/p/gamma", issueCount: 12, lastUpdatedAt: "2026-03-01T10:00:00.000Z" },
];

function names(sortedProjects: IProject[]): string[] {
  return sortedProjects.map((project) => project.name);
}

describe("sortProjects", () => {
  it("sorts by name case-insensitively with natural number order", () => {
    expect(names(sortProjects(projects, "name-asc"))).toEqual(["Alpha", "app2", "app10", "beta", "gamma"]);
    expect(names(sortProjects(projects, "name-desc"))).toEqual(["gamma", "beta", "app10", "app2", "Alpha"]);
  });

  it("sorts by open issue count, treating a missing count as 0 and breaking ties by name", () => {
    expect(names(sortProjects(projects, "issues-desc"))).toEqual(["gamma", "Alpha", "beta", "app2", "app10"]);
    expect(names(sortProjects(projects, "issues-asc"))).toEqual(["app2", "app10", "Alpha", "beta", "gamma"]);
  });

  it("sorts by most recent change, breaking ties by name and putting missing or invalid timestamps last", () => {
    expect(names(sortProjects(projects, "updated-desc"))).toEqual(["Alpha", "beta", "gamma", "app2", "app10"]);
  });

  it("returns a copy and leaves the input order unchanged", () => {
    const original = [...projects];
    sortProjects(projects, "name-asc");
    expect(projects).toEqual(original);
  });
});

describe("isProjectSortOrder", () => {
  it("accepts known orders only", () => {
    expect(isProjectSortOrder("issues-desc")).toBe(true);
    expect(isProjectSortOrder("updated-desc")).toBe(true);
    expect(isProjectSortOrder("recent")).toBe(false);
    expect(isProjectSortOrder(null)).toBe(false);
  });
});
