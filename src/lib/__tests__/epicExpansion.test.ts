import { describe, expect, it } from "vitest";

import {
  COLLAPSED_EPIC_EXPANSION,
  getEpicChildrenId,
  isEpicExpanded,
  OPEN_EPIC_EXPANSION,
  parseEpicKeys,
  toggleEpicKey,
} from "../epicExpansion";

describe("parseEpicKeys", () => {
  it("turns anything unusable into an empty list", () => {
    expect(parseEpicKeys(null)).toEqual([]);
    expect(parseEpicKeys("")).toEqual([]);
    expect(parseEpicKeys("not json")).toEqual([]);
    expect(parseEpicKeys('{"epic":true}')).toEqual([]);
    expect(parseEpicKeys('"alpha:epic-1"')).toEqual([]);
  });

  it("keeps the string keys, dropping duplicates and other values", () => {
    expect(parseEpicKeys('["alpha:epic-1","alpha:epic-1",7,null,"beta:epic-2"]')).toEqual([
      "alpha:epic-1",
      "beta:epic-2",
    ]);
  });
});

describe("isEpicExpanded", () => {
  it("starts collapsed in All and Epics until the key is stored", () => {
    expect(isEpicExpanded(COLLAPSED_EPIC_EXPANSION, "alpha:epic-1")).toBe(false);
    expect(isEpicExpanded({ ...COLLAPSED_EPIC_EXPANSION, expanded: ["alpha:epic-1"] }, "alpha:epic-1")).toBe(true);
  });

  it("starts open in a filtered tab until the key is stored as collapsed", () => {
    expect(isEpicExpanded(OPEN_EPIC_EXPANSION, "alpha:epic-1")).toBe(true);
    expect(isEpicExpanded({ ...OPEN_EPIC_EXPANSION, collapsed: ["alpha:epic-1"] }, "alpha:epic-1")).toBe(false);
    expect(isEpicExpanded(OPEN_EPIC_EXPANSION, "beta:epic-1")).toBe(true);
  });
});

describe("toggleEpicKey", () => {
  it("adds a key and removes it again without touching the others", () => {
    const keys = toggleEpicKey(["alpha:epic-1"], "alpha:epic-2");
    expect(keys).toEqual(["alpha:epic-1", "alpha:epic-2"]);
    expect(toggleEpicKey(keys, "alpha:epic-1")).toEqual(["alpha:epic-2"]);
  });
});

describe("getEpicChildrenId", () => {
  it("produces a valid element id for every issue key", () => {
    expect(getEpicChildrenId("alpha:epic-1")).toBe("epic-children-alpha-epic-1");
    expect(getEpicChildrenId("weird project:EPIC.1/x")).toBe("epic-children-weird-project-EPIC-1-x");
  });
});
