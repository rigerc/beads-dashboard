# Plan: expanding epics to show their children

Status: proposed
Scope: issue list (compact and comfortable) plus Kanban board. Issue detail panel unchanged.

## Behaviour

- Every list view groups children under their epic. In the **All** and **Epics** views an epic with
  children starts **collapsed**: only the epic row is shown, with a disclosure chevron and its progress
  indicator.
- Clicking the chevron (or `→` on the focused epic) reveals the indented children; `←` collapses them.
  Clicking the epic row still opens the epic's detail panel.
- The other tabs (**Open**, **In Progress**, **Deferred**, **Closed**, **Overdue**) group the children
  that match that tab and start **open**, so the work the tab advertises stays visible.
- **Ready** and **Blocked** exclude epics themselves, so an epic appears there as a header when it
  holds matching children.
- The expanded/collapsed choice is remembered per browser and shared between the list and the board,
  the same way Kanban column collapse is remembered today. All/Epics remember which epics are
  expanded; filtered tabs remember which epics the user collapsed.
- On the **Kanban** board an epic card carries the same disclosure control. Expanding it shows its
  child issues _inside_ the epic card, each with its real status, priority and **Move to** menu. Child
  cards no longer occupy their own columns while their epic is displayed.
- Children whose epic is filtered out (different project, search/type/label filter excludes the epic)
  stay standalone rows or cards, as they do now.
- Epics without matching children get no chevron and no progress indicator (already the case for
  progress).

## Decisions

| Decision       | Choice                                                                                  |
| -------------- | --------------------------------------------------------------------------------------- |
| Default state  | Collapsed in All/Epics; open in filtered tabs                                           |
| Views affected | List (compact/comfortable) and Kanban                                                   |
| Persistence    | `localStorage`, keys `expandedEpics` and `collapsedEpics`, values are `project:id` keys |
| URL            | No new parameter; expansion is a per-browser preference like `kanbanCollapsedColumns`   |
| Nesting depth  | One level (epic → direct children), matching today's grouping                           |
| Detail panel   | Unchanged                                                                               |

Expansion is stored as the set of keys that differ from the view's default: expanded keys for All and
Epics, collapsed keys for filtered tabs. Each payload stays small. The key is the existing
`getIssueKey()` form (`${project}:${id}`), so epics with the same ID in different projects are
independent, and stale keys for removed projects are harmless.

## Data model — `src/lib/issueListView.ts`

- Add `epicExpansion?: IEpicExpansion` (`{ expanded, collapsed, expandByDefault }`) to
  `IBuildIssueListOptions`.
- Add `isEpicExpanded(expansion, key)` and `getEpicChildrenId(key)` helpers in the new
  `epicExpansion.ts` so the model and components agree on the key format.
- `epicGroups` carries the children that match the current view: every child in All/Epics, and only
  the ones matching the tab in a filtered view.
- `ordered` must list **only visible rows**: epics, then children of expanded epics, then standalone
  rows or sections. This keeps `j`/`k` navigation on screen and prevents focusing `hidden` rows.
- Replace `columns: IStatusGroup[]` with a board-specific shape:

  ```ts
  interface IKanbanCard {
    issue: ISsue;
    children: ISsue[];
  }
  interface IKanbanColumn {
    status: IssueStatus;
    cards: IKanbanCard[];
  }
  ```

  - Top-level cards are epics plus orphan issues (children whose epic is not displayed).
  - `children` is `childrenByParent.get(epic)` filtered with the active refinements and, in a filtered
    tab, the status filter too, then sorted with the active sort.
  - `ordered` becomes: each non-collapsed column, then each card's issue and, when that epic is
    expanded, its children.

No server changes are needed: `bd list --json --all` already returns `parent` for every issue and
`server/db.ts` normalises it, so grouping stays client-side.

## New module — `src/lib/epicExpansion.ts`

Small, testable helpers shared by the list and the board:

```ts
export const EXPANDED_EPICS_KEY = "expandedEpics";
export const COLLAPSED_EPICS_KEY = "collapsedEpics";
export interface IEpicExpansion {
  expanded: readonly string[];
  collapsed: readonly string[];
  expandByDefault: boolean;
}
export function parseEpicKeys(stored: string | null): string[];
export function toggleEpicKey(keys: readonly string[], key: string): string[];
export function isEpicExpanded(expansion: IEpicExpansion, key: string): boolean;
```

`parseEpicKeys` returns `[]` for missing, malformed or non-array JSON, drops non-string entries,
deduplicates, and is stable. Unit tests cover each case.

## Components

### `IssueRow`

Unchanged. The chevron is a sibling of the row rather than a child of it: nesting a button inside the
row's `Button` would be invalid HTML and break keyboard and screen-reader semantics.

`IssueList` renders every row in a grouped view inside a narrow gutter (`flex` wrapper, 24 px) with a
`ChevronRight`/`ChevronDown` toolbar button (`aria-expanded`, `aria-controls`, `title`/`aria-label`
such as `Expand GAMMA-301`) in the epic's slot. The row button keeps `data-issue-key`; the wrapper does
not, so navigation and focus queries are unchanged. Rows in flat status tabs have no gutter.

On phones the disclosure is a 44 px square that sits `absolute left-0 top-1` inside the 24 px gutter, so
it covers the row's left padding instead of widening the gutter; from `md` up it returns to a 24 px
button centred in the gutter. The children container is inset 16 px (`ml-4`) with a left border and its
priority bars dimmed so nesting reads at a glance.

Trade-off: grouped views (All/Epics) sit 24 px further right than flat status tabs. Every row in those
views shares the gutter, so rows within a view stay aligned.

### `IssueList`

- Store both preferences: `expandedEpics` under `EXPANDED_EPICS_KEY` and `collapsedEpics` under
  `COLLAPSED_EPICS_KEY`, each parsed with `parseEpicKeys`.
- Build `epicExpansion` from the two lists plus `expandByDefault = status !== "all" && status !== "epics"`,
  and pass it to `buildIssueListModel` and to `KanbanBoard`.
- `toggleEpic(issue)` adds or removes `getIssueKey(issue)` from whichever list the current view uses:
  `collapsedEpics` in filtered tabs, `expandedEpics` in All and Epics.
- `EpicGroupRows` passes `disclosure` to the epic row and renders the children container with a stable
  `id` (for `aria-controls`) and the `hidden` attribute when collapsed. Keeping the children mounted
  behind `hidden` makes `aria-controls` valid and keeps browser `hidden` semantics (not focusable);
  the rendered row count is still small for typical projects. If profiling shows a problem, render
  children only when expanded and drop `aria-controls`.
- Section header: keep the epic count in All and Epics. Optional follow-up: an **Expand all /
  Collapse all** control.
- Filtered tabs render their epic groups above `model.rows` and keep the shared gutter so groups and
  standalone rows line up; they show no "Epics" section header.

### `useIssueListNavigation`

Extend with optional epic-toggling callbacks:

```ts
interface IEpicToggling {
  canToggle: (issue: ISsue) => boolean;
  isExpanded: (issue: ISsue) => boolean;
  onToggle: (issue: ISsue) => void;
}
```

- `ArrowRight` expands the focused epic when collapsed; `ArrowLeft` collapses it when expanded.
  Arrow keys are currently unused, so nothing is taken away.
- When collapsing, if focus is on a child (possible via Tab), move focus to its epic row instead of
  leaving focus on a `hidden` element.
- `j`/`k`/`↑`/`↓`, `o`/`Enter` and `Esc` keep working as today.

### `KanbanBoard`

- Accept `columns: IKanbanColumn[]`, `expandedEpics`, `onToggleEpic`.
- `KanbanCard` renders the epic header with a small disclosure button when `children.length > 0`,
  then, when expanded, a nested list of child rows. Each child row shows status icon/badge, ID, title,
  priority, the project pill (only in All Projects) and its own **Move to** menu.
- On phones the whole `N children` strip is the disclosure button (44 px tall) rather than a 24 px
  chevron; from `md` up it shrinks back to a compact strip.
- Child rows stack the ID above the title and are at least 44 px tall on phones: side by side, the long
  ID ate half the 288 px column and left the title unreadable.
- Child rows are clickable/focusable with `data-issue-key` so keyboard navigation reaches them.
  Dragging stays on top-level cards in this iteration; a nested child is moved with **Move to**.
- Column header counts top-level cards only (an epic counts once regardless of children). Empty-column
  and drop-target behaviour is unchanged.

## Keyboard help

Add a row to `src/components/ShortcutHelpDialog.tsx`:

- `→` — Expand epic
- `←` — Collapse epic

## Tests

Unit (`vitest`, `bun run test:unit`):

- `src/lib/__tests__/issueListView.test.ts`
  - collapsed by default in All: `ordered` excludes epic children;
  - expanded keys include them again in epic → children order;
  - filtered tabs start open and list only their matching children;
  - Ready and Blocked show an epic header for matching children;
  - kanban: top-level cards are epics + orphans, child cards nest, collapsed epic children are skipped;
  - child still shown when its own status would not match the tab;
  - collapsed kanban columns still drop their cards from `ordered`.
- New `src/lib/__tests__/epicExpansion.test.ts` for the parser, both defaults and the toggle.
- `src/hooks/__tests__/useIssueListNavigation.test.ts` for `→`/`←`, including focus moving from a
  collapsed child to its epic.

Component (`Storybook` play tests, run by `bun run test`):

- Update `IssueList` → `EpicGrouping`: children hidden initially, `Expand GAMMA-301` reveals them,
  `Collapse` hides them, `aria-expanded` flips, and the progress indicator stays on the epic row.
- Add a filtered-tab story: the Open tab groups its open child under the epic, hides the closed child
  and starts open.
- Add a Kanban epic story: nested children appear after expanding and disappear after collapsing.
- Add `beforeEach` at the meta level to clear both `localStorage.expandedEpics` and
  `localStorage.collapsedEpics`, so expansion state in one story cannot leak into another.

Verification: `bun run test`, `bun run test:server` (unchanged but part of the gate), then
`bun run validate` before claiming completion.

## Documentation

- `README.md` feature bullet: epic children expand/collapse in the list and board, remembered per
  browser. Extend the epic paragraph in **Usage** with the chevron, arrow keys and persistence.
- `ShortcutHelpDialog` entries above.
- `AGENTS.md` conventions: expansion lives in `epicExpansion.ts` / keys `expandedEpics` and
  `collapsedEpics`; `buildIssueListModel().ordered` must always match the rows actually on screen.

## Risks and edge cases

- **Behaviour change:** children are hidden by default in All/Epics and on the board. This is the
  requested default, but it changes what existing users see on first load.
- **Board semantics:** when an epic is displayed, its children no longer appear in their own status
  columns. This is the largest UX change; document it in the README and reconsider if feedback says
  status columns must remain exhaustive.
- **Search:** typing a child's title still finds it. If the epic itself does not match the filters, the
  child renders standalone exactly as today; expansion does not hide search results.
- **Filters:** the chevron appears only when there are children left after search/label/type filters;
  progress still reflects all children, as today.
- **Deep links:** `?issue=…` opens the detail panel and is unaffected by expansion state.
- **Nested epics (grandchildren):** unchanged pre-existing limitation — the model groups only direct
  children. Call this out if a future request needs recursive trees.
- **Storybook storage:** handled by the meta-level `beforeEach`.

## Sequencing

1. `epicExpansion.ts` + model changes + unit tests (no UI change yet; pass `expandedEpics` explicitly).
2. List: `IssueRow` disclosure, `IssueList` persistence and grouping, navigation arrows, stories.
3. Kanban: card nesting, column model switch, keyboard order, stories.
4. README, shortcut help, AGENTS convention; `bun run validate`.
