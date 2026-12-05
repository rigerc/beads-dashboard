/** Tile colours for projects without an icon; each pairs a tint with text readable in light and dark themes. */
export const PROJECT_MONOGRAM_COLOR_CLASSES = [
  "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
] as const;

/** The first letter or digit of the project name, upper-cased; "?" when the name has none. */
export function getProjectMonogram(name: string): string {
  const match = name.match(/[\p{L}\p{N}]/u);
  return match ? match[0].toLocaleUpperCase() : "?";
}

/** A stable colour per name (FNV-1a hash), so a project keeps its colour across reloads and sort orders. */
export function getProjectMonogramColorClass(name: string): string {
  let hash = 0x811c9dc5;
  for (const character of name) {
    hash ^= character.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return PROJECT_MONOGRAM_COLOR_CLASSES[(hash >>> 0) % PROJECT_MONOGRAM_COLOR_CLASSES.length];
}
