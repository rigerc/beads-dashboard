/** Per-browser preference: which epics show their children. Values are `issueKey` strings. */
export const EXPANDED_EPICS_KEY = "expandedEpics";

/** Whatever is stored, including nothing or junk, becomes a list of unique issue keys. */
export function parseExpandedEpics(stored: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(stored ?? "[]");
    if (!Array.isArray(parsed)) {
      return [];
    }

    return Array.from(new Set(parsed.filter((value): value is string => typeof value === "string")));
  } catch {
    return [];
  }
}

export function isEpicExpanded(expanded: readonly string[], key: string): boolean {
  return expanded.includes(key);
}

/** DOM id of the element holding an epic's children, referenced by `aria-controls`. */
export function getEpicChildrenId(key: string): string {
  return `epic-children-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

export function toggleExpandedEpic(expanded: readonly string[], key: string): string[] {
  return isEpicExpanded(expanded, key) ? expanded.filter((candidate) => candidate !== key) : [...expanded, key];
}
