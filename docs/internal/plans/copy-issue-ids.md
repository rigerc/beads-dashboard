# Plan: copying issue IDs

Status: implemented
Scope: issue list rows, Kanban cards, the issue detail panel, and the `c` shortcut. Project names,
paths and other identifiers are out of scope. No server changes.

## Behaviour

- Every issue row in the list gets a small copy control at its trailing edge. It copies the full
  `issue.id` (never the truncated text on screen) and confirms with a short toast: `Copied ALPHA-101`.
- The copy control appears on hover and keyboard focus from `md` up, and is always visible below `md`
  so touch users can reach it. It is a sibling of the row button, not a child: nesting a `<button>`
  inside the row's `<button>` is invalid HTML and breaks focus and screen-reader semantics.
- The issue detail panel shows the copy control next to the ID in its header, with the same toast.
- Kanban cards and their child rows get **Copy ID** in their existing trailing menu, alongside the
  **Move to** items. The menu stays usable on a read-only board by offering only **Copy ID** there.
- `c` copies the focused list row's ID; with the detail panel open it copies the open issue's ID.
  The shortcut is ignored while typing, while a dialog or menu other than issue details is open, and
  with Ctrl/Cmd/Alt held, so normal text copying is untouched.
- Copying is silent apart from the toast. No URL, filters, selection or detail-panel state changes.

## Decisions

| Decision           | Choice                                                                       |
| ------------------ | ---------------------------------------------------------------------------- |
| What is copied     | `issue.id` only; project context stays visible in the UI                     |
| Surfaces           | List rows, Kanban menus, detail header, `c` shortcut                         |
| List row control   | Sibling copy button in a positioned wrapper; hover/focus reveal on desktop   |
| Nested buttons     | Never; row/card click targets stay a single button                           |
| Feedback           | Toast with a stable ID so repeated presses update one notification           |
| Clipboard fallback | `navigator.clipboard` first, temporary `<textarea>` + `execCommand` fallback |
| Dashboard          | Out of scope for the first pass; rows are single buttons with no gutter      |

The dashboard rows are the one obvious missing surface. They are currently a single button with no
trailing space, so adding a copy control there means the same wrapper treatment and a layout change.
Ship list/detail/board first and treat the dashboard as a follow-up if the affordance proves useful.

## Clipboard helper

Add `src/lib/clipboard.ts`:

```ts
export async function copyText(text: string): Promise<boolean>;

/** Copies the ID and reports the outcome; the single entry point for UI code. */
export async function copyIssueId(id: string): Promise<void>;
```

`copyText` tries `navigator.clipboard.writeText` when available, then falls back to a fixed,
visually hidden, read-only `<textarea>` selected and copied with `document.execCommand("copy")`, then
removes it and restores focus. The fallback matters because the dashboard is routinely served over
plain HTTP on a LAN, where `navigator.clipboard` is unavailable outside a secure context. Neither
path rejects to callers; the helper returns `true` on success and `false` when both fail.

`copyIssueId` calls `copyText` and then either `notifyCopied(id)` or
`notifyError("Couldn't copy " + id, error)`. Keep the copy action here rather than spreading
`navigator.clipboard` calls across components.

Add to `src/lib/toasts.ts`:

```ts
export function notifyCopied(id: string): void;
```

It adds a short-lived toast (`id: "copied-issue-id"`, title `Copied ALPHA-101`) so rapid copies
replace the previous one instead of stacking.

## Components

### `CopyableIssueId`

New `src/components/CopyableIssueId.tsx` with a sibling story. Renders the ID in the existing
`monoMuted` style plus a toolbar icon button:

- `aria-label={`Copy ${id}`}`, `title="Copy issue ID"`.
- `Copy` icon from `lucide-react`; swap to `Check` for about a second after success (optional polish,
  the toast is the required feedback).
- `.touch-target` (or `size-11 md:size-6`) so the 44 px mobile target does not inflate the header.
- Calls `void copyIssueId(id)`.

Use it in `IssueDetail`'s header where `<Text variant="monoMuted" title={issue.id}>` currently sits.

### `IssueRow`

Wrap the existing row in `<div className="group relative" data-testid="IssueRow">` and move the
component test ID to that root. Keep `data-issue-key` on the inner row button so focus and navigation
are unchanged. Add a trailing copy button as a sibling of the row button:

- Positioned at the trailing edge, inside reserved right padding (`pr-10` on the row content) so it
  never covers the timestamp, assignee or project pill.
- `opacity-100` below `md`, `md:opacity-0 md:group-hover:opacity-100` plus its own
  `focus-visible:opacity-100` from `md` up.
- Same `aria-label` as `CopyableIssueId`.
- `onClick={() => void copyIssueId(issue.id)}`; being a sibling, it cannot trigger the row's
  `onClick`.

Both compact and comfortable branches share this wrapper; avoid duplicating the control in each
branch.

### `KanbanBoard`

Rename the trailing `MoveMenu` to `IssueMenu` (or add `onCopyId` to it) and add a **Copy ID** item
above the move items. Render the menu when either copying or moving is available; on a board without
`onMoveIssue` show only **Copy ID**. Use the same component for epic cards and nested child rows.
`onCopyId: (issue: ISsue) => void` flows down from `KanbanBoard`, backed by
`void copyIssueId(issue.id)`.

### Keyboard

- `src/hooks/useIssueListNavigation.ts`: accept an optional `onCopy?: CopyIssueHandler` (named type)
  and, after resolving the active issue, handle `c` with `preventDefault()`, `onCopy(issue)` and
  return. `hasOpenLayer()` already suppresses the list while the detail sheet is open, and
  `isShortcutBlocked` suppresses modifiers and text entry.
- `src/App.tsx`: inside the existing `if (selectedIssue)` block, handle `c` by calling
  `void copyIssueId(selectedIssue.id)`. The detail sheet carries `ISSUE_DETAIL_ATTRIBUTE`, so
  `isShortcutBlocked` deliberately lets this shortcut through while the rest of the page waits.
- `src/components/IssueList.tsx`: pass `onCopy: (issue) => void copyIssueId(issue.id)` into the
  navigation hook.

No new state is required. The only state change is the toast manager.

## Tests

Unit (`vitest`, `bun run test:unit`):

- New `src/lib/__tests__/clipboard.test.ts`
  - resolves with `true` and calls `navigator.clipboard.writeText` when available;
  - falls back to the textarea and `document.execCommand("copy")` when the Clipboard API is missing
    or rejects;
  - returns `false` when both paths fail, without throwing;
  - removes the temporary textarea and restores focus after the fallback.
- `src/hooks/__tests__/useIssueListNavigation.test.ts`
  - `c` copies the focused issue;
  - `c` does nothing with no focused issue;
  - `c` is ignored with Ctrl/Cmd/Alt and while a dialog is open.

Component (`Storybook` play tests, run by `bun run test`):

- `CopyableIssueId` story: click `Copy ALPHA-101`, assert `navigator.clipboard.writeText` was called
  with `ALPHA-101`, the toast says `Copied ALPHA-101`, and the ID is still visible. Stub
  `navigator.clipboard.writeText` with `fn()` in `beforeEach` so the test does not depend on browser
  clipboard permission.
- `IssueRow` story: the copy button is reachable by name and clicking it copies without calling the
  row's `onClick`.
- `IssueDetail` story: the header copy button copies the open issue's ID and the toast appears.
- `KanbanBoard` story: **Copy ID** appears in a card menu, including a read-only board, and copies
  the card's ID. Existing move tests keep passing.
- `IssueList` story: focusing a row and pressing `c` copies that row's ID and shows the toast.

Verification: `bun run test`, `bun run test:server` (unchanged but part of the gate), then
`bun run validate` before claiming completion.

## Documentation

- `README.md` feature bullet: copy issue IDs from a row, a card menu or the detail panel, or with `c`.
- `README.md` usage paragraph near the shortcut list: explain `c` and the copy controls.
- `ShortcutHelpDialog`:
  - Issue list: `c` — Copy the focused issue ID.
  - Issue details: `c` — Copy this issue ID.
- `AGENTS.md` conventions: clipboard access goes through `src/lib/clipboard.ts`; never nest a copy
  button inside an issue row or card button. Use the sibling control, the card menu, or `c`.

## Risks and edge cases

- **Non-secure contexts:** `navigator.clipboard` is undefined over plain HTTP on a LAN; the fallback
  is required, not optional.
- **Clipboard permission:** browsers may reject the write even in a secure context. The error toast
  is the only recovery; do not loop or retry automatically.
- **Invalid nesting:** the single largest implementation risk is putting the copy button inside the
  row/card button. Keep it a sibling; a nested button also makes a click open the issue.
- **Long IDs:** copy always uses the full `issue.id`, while the row may truncate the visible text.
- **Selection:** `c` is suppressed with Ctrl/Cmd/Alt, so copying selected description text with
  Cmd/Ctrl+C is unaffected.
- **Layers:** the list shortcut waits while any dialog or menu is open; the detail shortcut works
  only because the detail sheet is explicitly exempted in `lib/keyboard.ts`.
- **Toasts:** deduplicate with a fixed toast ID so holding `c` does not fill the viewport.
- **Dashboard:** not covered initially; add it with the same wrapper/control if requested.

## Sequencing

1. `clipboard.ts`, `notifyCopied`, and unit tests.
2. `CopyableIssueId` plus the detail-header integration and story.
3. `IssueRow` copy control, `IssueList` wiring, navigation `c` shortcut and stories.
4. `KanbanBoard` menu item and stories.
5. README, shortcut help, AGENTS convention; `bun run validate`.

## Implementation notes

- The row component now has a positioned wrapper as its root, so `data-testid="IssueRow"` sits on the
  wrapper and the inner clickable row is `data-testid="IssueRow--button"`. The story that walks rows
  with `j`/`k` queries the latter.
- The Kanban trailing menu is always rendered now. A read-only board (no `onMoveIssue`) shows
  **Copy ID** only; an editable board shows the move items after a separator.
- Dashboard copy remains out of scope, as agreed above.
- Verification for this implementation: `bun run validate` and the touched-file formatting check
  passed (`bun run format:check` still reports the repository's pre-existing unformatted files).
