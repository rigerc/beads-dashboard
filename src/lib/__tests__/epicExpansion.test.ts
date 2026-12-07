import { describe, expect, it } from "vitest";

import { getEpicChildrenId, isEpicExpanded, parseExpandedEpics, toggleExpandedEpic } from "../epicExpansion";

describe("parseExpandedEpics", () => {
  it("turns anything unusable into an empty list", () => {
    expect(parseExpandedEpics(null)).toEqual([]);
    expect(parseExpandedEpics("")).toEqual([]);
    expect(parseExpandedEpics("not json")).toEqual([]);
    expect(parseExpandedEpics('{"epic":true}')).toEqual([]);
    expect(parseExpandedEpics('"alpha:epic-1"')).toEqual([]);
  });

  it("keeps the string keys, dropping duplicates and other values", () => {
    expect(parseExpandedEpics('["alpha:epic-1","alpha:epic-1",7,null,"beta:epic-2"]')).toEqual([
      "alpha:epic-1",
      "beta:epic-2",
    ]);
  });
});

describe("isEpicExpanded", () => {
  it("is false unless the key is stored", () => {
    expect(isEpicExpanded([], "alpha:epic-1")).toBe(false);
    expect(isEpicExpanded(["alpha:epic-1"], "alpha:epic-1")).toBe(true);
    expect(isEpicExpanded(["alpha:epic-1"], "beta:epic-1")).toBe(false);
  });
});

describe("toggleExpandedEpic", () => {
  it("adds a key and removes it again without touching the others", () => {
    const expanded = toggleExpandedEpic(["alpha:epic-1"], "alpha:epic-2");
    expect(expanded).toEqual(["alpha:epic-1", "alpha:epic-2"]);
    expect(toggleExpandedEpic(expanded, "alpha:epic-1")).toEqual(["alpha:epic-2"]);
  });
});

describe("getEpicChildrenId", () => {
  it("produces a valid element id for every issue key", () => {
    expect(getEpicChildrenId("alpha:epic-1")).toBe("epic-children-alpha-epic-1");
    expect(getEpicChildrenId("weird project:EPIC.1/x")).toBe("epic-children-weird-project-EPIC-1-x");
  });
});
