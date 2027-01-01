# Beads Dashboard

> [!WARNING]
> This repository preserves and continues work originally authored by [Vasileios Lagios](https://github.com/lagiosv) (`@lagiosv`).
> Early commits in this history and the original README referenced `lagiosv/beads-dashboard`; the original public repository was not publicly locatable when this copy was adopted.

A web dashboard for [beads](https://github.com/steveyegge/beads), the local-first issue tracker for software projects.

![Beads Dashboard](docs/dark_theme.png)

## Features

- Multi-project issue browsing through the `bd` CLI
- Dashboard landing page with open, in-progress, ready, blocked and overdue counts, short issue lists, and per-project summaries
- Built-in project manager for adding and persisting local project paths
- Sidebar project sorting by name, most recent change or open-issue count, remembered per browser
- Project icons discovered from each repo (favicons, `assets/icon.svg`, `<link rel="icon">` in `index.html`, …) using T3 Code's lookup order, with a coloured letter tile when none is found
- Issue listing, details, labels, and edits routed through `bd`
- Compact (default), comfortable and Kanban views; board columns collapse, and each card has a "Move to" menu for touch and keyboard
- Phone-ready layout: 44 px touch targets for the epic chevron, column and card controls, sideways-scrolling status tabs with edge fades, and board child rows that stack the issue ID above the title
- Search across ID, title, description, assignee and labels; status tabs, type and label filters; sort by priority, recent update, age or due date
- Bookmarkable addresses: the view, project, filters, sort, layout and open issue survive a reload and work with Back and Forward
- Epic support: child issues collapse under their epic in the list and on the board, with progress indicators, parent/child navigation, create child from an epic, and close an epic once every child is complete. Expanded epics are remembered per browser
- Inline editing for titles, descriptions, notes, labels, and due dates
- On-demand git branch/worktree diffs for ticket branches whose branch name or worktree path contains the issue ID
- Keyboard shortcuts for navigation, search and quick status changes; press `?` for the list
- Copy an issue ID from its row, a Kanban card menu or the detail header, or with `c`; the row control is visible on touch and on hover
- Failed changes are reported on screen, and a status changed with a number key can be undone
- Live updates: changes made in the dashboard appear in every open browser, and changes made with `bd` in a terminal or by an agent appear for the project being viewed

## Requirements

- Bun
- Node.js/npm when using the `npx` package-entry form
- `bd` CLI on `PATH` for project discovery, issue reads, and issue mutations
- One or more projects that use [beads](https://github.com/steveyegge/beads)

## Installation

Run the packaged dashboard for the current directory or for an explicit directory:

```bash
npx beads-dashboard .
npx beads-dashboard /path/to/projects
```

The `npx` form downloads and invokes the package command; Bun must still be installed and available on `PATH`.

For repository development, clone the repository from the trusted location you intend to use, then install dependencies:

```bash
git clone <repository-url>
cd beads-dashboard
just setup
just run
```

`just setup` installs the locked dependencies and the Chromium build the browser tests use, and verifies that the `bd` CLI is available. `just run` starts both development servers.

## Configuration

Start the app, open **Manage Projects** in the UI, and add the local Beads project paths you want to browse. Those
entries are stored in a local `.projects.json` file in the dashboard working directory. With the package command, that
working directory is the provided path, or the current directory when no path is provided. With the repository
development commands, that working directory is the dashboard repo root.

If `.projects.json` does not exist yet, the API falls back to automatic discovery. In that mode it scans from
`BEADS_ROOT`, or from the current working directory when `BEADS_ROOT` is unset.

| Variable                     | Description                                                                                                                          | Default                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `HOST`                       | Interface for the API server and WebSocket server                                                                                    | `0.0.0.0`                                                                                 |
| `PORT`                       | API server port                                                                                                                      | `3001`                                                                                    |
| `BEADS_ROOT`                 | Optional root directory to scan for Beads projects when not using `.projects.json`                                                   | current working directory                                                                 |
| `CORS_ORIGIN`                | Comma-separated extra browser origins (the server's own origin is always allowed)                                                    | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173` |
| `ALLOWED_HOSTS`              | Comma-separated Vite dev-server host allowlist                                                                                       | empty                                                                                     |
| `LIVE_POLL_INTERVAL_MS`      | How often the server polls the events journal for each viewed project (minimum `1000`, `0` disables live detection)                  | `10000`                                                                                   |
| `LIVE_RECONCILE_INTERVAL_MS` | How often each viewed project is checked with a full issue-list snapshot to catch unjournaled changes (minimum `1000`, `0` disables) | `60000`                                                                                   |

Optional automatic-discovery example:

```bash
BEADS_ROOT=/path/to/projects bun dev:all
```

To allow named hosts such as `devbox` or `devbox.local` in development, set `ALLOWED_HOSTS` in `.env`:

```ini
ALLOWED_HOSTS=devbox,devbox.local
```

### Beads data access

The dashboard treats the `bd` CLI as the Beads data source. Project discovery runs `bd where --json` from candidate
directories. Issue lists, detail panels, statistics, labels, and mutations run the relevant `bd` commands from the
configured project path.

Issue detail reads use `bd show --json --long --include-comments`; newer `bd` versions omit comment bodies from JSON
unless `--include-comments` is explicitly passed. The server does not read Beads storage files directly. If a path does
not work with `bd where --json`, the dashboard does not treat it as a supported project.

Compatibility with newer `bd`: dashboard-generated UUID issue IDs are created with `bd create --force`, and a parent is
linked with a follow-up `bd update --parent` because newer `bd` rejects combining `--id` with `--parent`. Replacing
notes, closing issues with open children or blockers, and clearing notes use the newer `bd update --force` and
`--clear-notes` flags. Newer `bd` lists dependency-blocked issues with stored status `open` and keeps closed blocker
edges in `dependency_count`, so the server derives active blockers and ready state from the list's dependency rows.
Ready and blocked views, plus those counts in project statistics, are derived from the same full `bd list --all`
output: `bd ready` and `bd blocked` treat blocking edges between different ID prefixes (including two dashboard-created
UUIDs) as external and ignore them. The additional `pinned` and `hooked` statuses map to `open` and `in_progress` for
the dashboard status model. The dashboard uses `bd list --all`, so system/ephemeral types that `bd` hides by default
(such as `gate` and `message`) are not shown.

Projects with a pending `bd` database schema are migrated automatically on load. When a project command is refused
because its schema is behind the installed `bd` version, the server runs the explicit `bd migrate schema` consent
command (with a 120-second timeout), then retries the refused command once. Concurrent commands for one project share a
single migration attempt, and a failed migration is retried after 60 seconds rather than on every request. A failed or
unsupported migration is reported as that project's load error and does not prevent other configured or discovered
projects from loading. Pre-Dolt historical SQLite workspaces are not migrated automatically; they require the
cross-era upgrade path from the `bd` documentation, and the dashboard reports the unsupported workspace instead of
modifying it.

To avoid spawning `bd` on every request, the server caches project-level data: the project list for 30 seconds
(concurrent requests share a reload, and `GET /api/projects?refresh=1` forces one), each project's status summary for
30 seconds, the most recently updated issue timestamp for 5 minutes, and `bd where` results for configured paths for
5 minutes. Issue mutations refresh only the affected project; project-settings changes and forced refreshes clear the
caches.

To notice changes made outside the dashboard, the server polls only the projects being viewed: the one whose issue list
is open, and the project of an issue open in the detail panel. For each it reads the Beads events journal with
`bd events tail --since <cursor> --limit 500 --json` every `LIVE_POLL_INTERVAL_MS` (10 seconds by default); a newly
viewed project is baselined straight away by draining existing journal records silently and recording its current
issue snapshot. When new records appear (including comments), the server refreshes that project and tells connected
browsers over `/ws`. Nothing is polled while no project is being viewed, so on **Dashboard** and **All Projects**, with
no issue open, outside changes appear only after a refresh (`r`) or reload. Changes made in the dashboard are announced
to every browser regardless. Set `LIVE_POLL_INTERVAL_MS` to `0` to turn outside-change detection off.

Adding a project through **Manage Projects** turns on the journal by default (`bd config set events-journal true` in
that project's `.beads/config.yaml`), and configured projects in `.projects.json` are reconciled the same way once on
startup. Projects found by automatic discovery are not modified. If a project uses an older `bd`, has the journal
disabled, or falls back after a large backlog, the server polls `bd list --json --all` snapshots instead so live
updates keep working.

The journal is per clone and branch: `bd dolt pull`, merges/sync, raw SQL, compaction, restore, and a reset sequence
are not journaled. To cover those, every `LIVE_RECONCILE_INTERVAL_MS` (60 seconds by default) each viewed project is
also checked with a full issue-list snapshot; a difference triggers one refresh and re-baselines the journal cursor.
Set `LIVE_RECONCILE_INTERVAL_MS` to `0` to disable snapshot reconciliation, or below `1000` to clamp it to one second.

## Usage

Use the package command to serve the built dashboard UI and API from one server:

```bash
npx beads-dashboard .
```

Then open `http://localhost:3001` in your browser.

For repository development, start the frontend and API server together:

```bash
bun dev:all
```

Or run them separately:

```bash
# Terminal 1
bun dev:server

# Terminal 2
bun dev:ui
```

Then open `http://localhost:5173` in your browser.

Use **Manage Projects** in the UI to add one or more local Beads project paths. Adding the first project creates
`.projects.json`, which becomes the source of truth for project discovery.

The app opens on the **Dashboard**, which summarizes every project. Select a count to open **All Projects** with that
status tab, an issue to open its detail panel, or a project card to open that project's issue list. Return to it from the
**Dashboard** entry in the sidebar.

The address bar follows what is on screen, so any view or issue can be reloaded, bookmarked or shared with anyone who
can reach the same dashboard. Without a `layout` parameter, the list uses the layout last chosen in that browser.

Press `?` (or use the keyboard button in the sidebar) for the shortcut list. `j`/`k` or the arrow keys walk the issues
in the order shown, `/` searches, and with an issue open `1`–`5` set its status. Press `c` to copy the focused
row's issue ID, or the open issue's ID while the detail panel is showing.

Every view groups children under their epic: in **All** and **Epics** an epic starts collapsed, while the filtered
tabs (**Open**, **In Progress**, **Ready**, **Blocked**, …) start open and show only the children that match that
tab. Use the epic's chevron, `→` or `←` to show or hide its children. The choice is remembered per browser and
shared between the list and the board. A child of a displayed epic sits inside it rather than in its own status
column; its row or card still shows its real status and keeps its **Move to** menu.

From an issue detail panel, use **Load diff** under **Worktree / Branch Diff** to inspect git changes for that ticket.
The dashboard looks for a local branch or linked git worktree whose name/path contains the issue ID, compares committed
branch changes against `origin/HEAD`, `main`, or `master`, and also shows uncommitted changes from the matching worktree
when one exists.

If you prefer automatic discovery from a single root instead of managing explicit project entries, point
`BEADS_ROOT` at the directory that contains your Beads projects:

```bash
BEADS_ROOT=/path/to/projects bun dev:all
```

If you are already inside the directory that contains your Beads projects, you can launch the dashboard repo with
`bun --cwd` while pointing `BEADS_ROOT` at the current folder:

```bash
BEADS_ROOT="$PWD" bun --cwd /path/to/beads-dashboard run dev:all
```

The package command accepts the target path directly instead:

```bash
npx beads-dashboard "$PWD"
```

### Remote / LAN development access

The Vite dev server and API server bind to `0.0.0.0` for local network access. In development, the frontend reaches
the backend through Vite proxying for `/api` and `/ws`, so remote browsers should use the dashboard origin instead of
calling `localhost:3001` directly.

If you access the dashboard through a hostname such as `http://devbox:5173`, add that name to `ALLOWED_HOSTS` in
`.env` and restart the dev server. When running through Bun, `.env` is loaded automatically.

The packaged dashboard (`npx beads-dashboard`) serves the UI and API from one origin, so it works from another device
at `http://<host-ip>:3001` without `CORS_ORIGIN` changes. Below the `md` breakpoint the project sidebar moves into a
menu sheet and the issue detail panel opens full width, so the dashboard is usable on phones.

## Scripts

| Command                   | Description                                       |
| ------------------------- | ------------------------------------------------- |
| `npx beads-dashboard .`   | Start the packaged dashboard for the current path |
| `bun dev:ui`              | Start the Vite frontend dev server                |
| `bun dev:server`          | Start the API server with Bun watch mode          |
| `bun dev:all`             | Start both development servers                    |
| `bun run build`           | Build the frontend bundle                         |
| `bun run validate`        | Run lint, build, frontend tests, and server tests |
| `bun lint`                | Run oxlint with warnings denied                   |
| `bun run test`            | Run Vitest unit and Bun Storybook browser tests   |
| `bun run test:server`     | Run Bun server tests                              |
| `bun run storybook`       | Start Storybook and its MCP server on port 6006   |
| `bun run storybook:build` | Build the static Storybook                        |
| `bun run format`          | Format source files with oxfmt                    |
| `bun run format:check`    | Check TypeScript source formatting                |
| `bun preview`             | Preview the frontend production build             |

## Screenshots

### Issue Detail

![Issue Detail](docs/task.png)

## Development

Validate the repository with:

```bash
bun run validate
```

`bun run validate` is the canonical root check. It runs linting, the production build, the frontend Vitest unit and Bun Storybook
browser suite, and the Bun server suite.

The server suite includes `server/__tests__/bdCliCompatibility.test.ts`, which creates a temporary Beads project with
the installed `bd` CLI and exercises discovery, UUID creation, relationships, labels, notes, comments, pinning,
closing, deletion, and blocker-aware views through the production server functions. The test runs whenever `bd` is on
`PATH` and is skipped automatically on machines without `bd` (including CI environments that do not install it). Run
it directly with `bun test server/__tests__/bdCliCompatibility.test.ts`. Schema auto-migration detection and retry
behavior are covered by `bun test server/__tests__/bdMigration.test.ts`; the CLI compatibility regression tests remain
in `bun test server/__tests__/db.test.ts` and `bun test server/__tests__/projectSettings.test.ts`.

### Storybook MCP

`@storybook/addon-mcp` serves an MCP endpoint from the Storybook dev server, so coding agents can look up component
documentation, story-writing instructions, and story preview URLs. Start Storybook with `bun run storybook`; the
endpoint is `http://localhost:6006/mcp`. The checked-in `.mcp.json` registers it as `storybook` for Claude Code, which
asks you to approve project MCP servers before first use. Other MCP clients need the same HTTP URL in their own
settings. The endpoint is only available while Storybook is running.

The addon's test tools require `@storybook/addon-vitest`, which this repository does not use; run story tests with
`bun run test:stories`.

### Pre-commit hooks

This repository includes a `.pre-commit-config.yaml` with a local hook that runs `bun run validate` before commits. If
you use the Python `pre-commit` tool, install the hook with:

```bash
pre-commit install
```

## Shipping policy

This repository has no supported server deployment process. The package metadata defines the `beads-dashboard` command
for package execution with `npx`, and `prepack` builds the frontend assets included in the package. Do not treat
`bun run build`, `bun preview`, or copied `dist/` files as a standalone deployment path unless a future change adds a
checked-in deploy workflow and gates it on `bun run validate`.

## License

MIT
