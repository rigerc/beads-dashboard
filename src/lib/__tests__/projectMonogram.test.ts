import { describe, expect, it } from "vitest";

import { getProjectMonogram, getProjectMonogramColorClass, PROJECT_MONOGRAM_COLOR_CLASSES } from "../projectMonogram";

describe("getProjectMonogram", () => {
  it("uses the first letter or digit, upper-cased", () => {
    expect(getProjectMonogram("kglint")).toBe("K");
    expect(getProjectMonogram(".dotfiles")).toBe("D");
    expect(getProjectMonogram("2fa-tool")).toBe("2");
    expect(getProjectMonogram("émile")).toBe("É");
  });

  it("falls back to a question mark when the name has no letter or digit", () => {
    expect(getProjectMonogram("---")).toBe("?");
    expect(getProjectMonogram("")).toBe("?");
  });
});

describe("getProjectMonogramColorClass", () => {
  it("is stable for a name and always one of the palette classes", () => {
    for (const name of ["alpha", "beta", "gamma", "nori", "kglint", ""]) {
      const colorClass = getProjectMonogramColorClass(name);
      expect(getProjectMonogramColorClass(name)).toBe(colorClass);
      expect(PROJECT_MONOGRAM_COLOR_CLASSES).toContain(colorClass);
    }
  });

  it("spreads different names across the palette", () => {
    const names = Array.from({ length: 40 }, (_, index) => `project-${index}`);
    expect(new Set(names.map(getProjectMonogramColorClass)).size).toBeGreaterThan(4);
  });
});
