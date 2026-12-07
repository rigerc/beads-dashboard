/** Per-browser preference for the All and Epics views: which epics show their children. */
export const EXPANDED_EPICS_KEY = "expandedEpics";
/** Per-browser preference for filtered tabs, which start open: which epics the user collapsed. */
export const COLLAPSED_EPICS_KEY = "collapsedEpics";

export interface IEpicExpansion {
  /** Keys that show their children when `expandByDefault` is false. */
  expanded: readonly string[];
  /** Keys that stay collapsed when `expandByDefault` is true. */
  collapsed: readonly string[];
  /** Filtered status views show every epic's children unless it is in `collapsed`. */
  expandByDefault: boolean;
}

/** The All and Epics views: every epic starts collapsed. */
export const COLLAPSED_EPIC_EXPANSION: IEpicExpansion = { expanded: [], collapsed: [], expandByDefault: false };
/** Filtered tabs such as Ready or In Progress: every epic starts open so the tab's work stays visible. */
export const OPEN_EPIC_EXPANSION: IEpicExpansion = { expanded: [], collapsed: [], expandByDefault: true };

/** Whatever is stored, including nothing or junk, becomes a list of unique issue keys. */
export function parseEpicKeys(stored: string | null): string[] {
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

/** Adds the key, or removes it when it is already there. */
export function toggleEpicKey(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((candidate) => candidate !== key) : [...keys, key];
}

export function isEpicExpanded(expansion: IEpicExpansion, key: string): boolean {
  return expansion.expandByDefault ? !expansion.collapsed.includes(key) : expansion.expanded.includes(key);
}

/** DOM id of the element holding an epic's children, referenced by `aria-controls`. */
export function getEpicChildrenId(key: string): string {
  return `epic-children-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}
