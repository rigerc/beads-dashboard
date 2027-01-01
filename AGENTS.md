# beads-dashboard

React + Vite frontend with an Express/WebSocket backend for browsing Beads projects. This repo is single-package; use this file as the root instruction set.

## Commands

- Prepare dependencies, install the pinned Playwright Chromium, and verify the Beads CLI prerequisite: `just setup`
- Start packaged dashboard: `npx beads-dashboard [path]` (requires Bun on `PATH`)
- Start frontend + API: `just run` (`bun dev:all`)
- Start API only: `bun dev:server`
- Start frontend only: `bun dev:ui`
- Lint: `bun lint`
- Build: `bun run build`
- Root validation: `bun run validate` (lint, build, frontend Vitest unit and Bun Storybook browser tests, and Bun server tests)
- Frontend tests: `bun run test`
- Full server tests: `bun run test:server`
- Format check: `bun run format:check`
- Format: `bun run format`
- Start Storybook and its MCP server (`http://localhost:6006/mcp`, registered in `.mcp.json`): `bun run storybook`
- Targeted server test: `bun test server/__tests__/db.test.ts`
- Targeted project settings test: `bun test server/__tests__/projectSettings.test.ts`
- Targeted migration test: `bun test server/__tests__/bdMigration.test.ts`
- Real `bd` CLI compatibility test (skips when `bd` is not on `PATH`): `bun test server/__tests__/bdCliCompatibility.test.ts`

## Setup

- Default flow: start the app, then use **Manage Projects** in the UI to add local Beads project paths. This creates `.projects.json` in the server working directory; once that file exists, it becomes the source of truth and automatic `BEADS_ROOT` scanning stops.
- `npx beads-dashboard [path]` changes the server working directory to the provided path, or the current directory when no path is provided, and serves the built UI plus API from one Express server on `PORT`.
- `BEADS_ROOT` is optional and only applies when `.projects.json` does not exist. In that mode, the server scans `BEADS_ROOT` or the current working directory.
- Use `bun --cwd /path/to/beads-dashboard run ...` when launching from inside a Beads project directory instead of the dashboard repo.
- The dev server is intentionally exposed on `0.0.0.0`; the frontend reaches the backend through Vite proxying for `/api` and `/ws`.
- Set `ALLOWED_HOSTS` in `.env` as a comma-separated list when you need Vite to answer to named hosts such as `devbox`.

## Conventions

- Keep frontend API calls in `src/lib/api.ts` same-origin by default. Do not hardcode `localhost:3001`; use `VITE_API_BASE_URL` / `VITE_WS_URL` only when explicit overrides are needed.
- Keep `src/index.css` limited to Tailwind imports, theme tokens, base/global document styles, and reusable utility classes. Put component- or feature-specific styling in the owning React component through `className`, CVA variants, or inline `style` props; add CSS selectors there only when the styling cannot be expressed through those mechanisms.
- Treat the `bd` CLI as the Beads data source. Do not read Beads storage files directly for project discovery, issue lists, detail panels, stats, labels, relationships, comments, history, or mutations.
- Keep the view, project, list filters, sort, layout and open issue in the URL through `src/lib/appUrl.ts` and `useAppLocation`; do not add parallel React state for them.
- Build list and board contents with `buildIssueListModel` in `src/lib/issueListView.ts`, so keyboard navigation follows the on-screen order. Global key handlers must use the guards in `src/lib/keyboard.ts`.
- Keep epic expansion in `src/lib/epicExpansion.ts` and the `expandedEpics` (`All`/`Epics`) and `collapsedEpics` (filtered tabs) local-storage keys. Every view groups children under their epic: filtered tabs only show matching children and start open. `buildIssueListModel().ordered` must only contain rows or cards that are actually visible, so collapsed children never receive keyboard focus.
- Report failed changes with `notifyError` from `src/lib/toasts.ts` instead of only logging them.
- Copy issue IDs through `src/lib/clipboard.ts` (`copyIssueId`), which centralizes the toast and the non-secure-context fallback. Never nest a copy button inside an issue row or card button; use the sibling row control, the card menu, or the `c` shortcut.
- Mobile touch targets: use the `.touch-target` utility when a small icon button must keep its compact box (44 px `::after` hit area) and a real `size-11 md:size-6` box where the layout can absorb it. Keep sideways-scrolling strips on `.scroll-fade-x` so cut-off content reads as scrollable.
- Live updates come from `server/changeMonitor.ts`, which polls through the `bd` CLI (`LIVE_POLL_INTERVAL_MS`) only the projects WebSocket clients report as viewed (`watch-projects`, sent by `useLiveUpdates`). Do not widen polling to all projects. Journal CLI calls (`bd events tail --since`, `bd config get/set events-journal`) belong in `server/eventsJournal.ts`; projects added/updated through `.projects.json` and existing configured entries on startup enable the journal by default (best-effort, deduplicated per process, failures non-fatal), while auto-discovered `BEADS_ROOT` projects are not mutated. Older/disabled/unsupported journals fall back to full-list snapshot polling, and `LIVE_RECONCILE_INTERVAL_MS` snapshot reconciliation covers unjournaled writes, sync/merge, and journal sequence resets.
- Keep issue detail reads routed through `server/getIssueFromBeadsCli.ts`, which runs `bd show --json --long --include-comments` from the configured project path so newer `bd` versions return comment bodies.
- Keep `bd` compatibility in `server/db.ts` and `server/getIssueFromBeadsCli.ts`: newer `bd` needs `--force` for UUID `--id` creation, rejects `--id` with `--parent`, refuses note replacement/clearing and closing parents without `--force`/`--clear-notes`, leaves blocked issues stored as `open`, and counts closed blockers in `dependency_count`; derive active blockers and ready state from `bd list --all` dependency rows and map `pinned`/`hooked` statuses instead of trusting the stored status. `bd ready`/`bd blocked` ignore blocking edges between different ID prefixes (including UUID pairs), so those views and stats derive from the normalized list instead of those commands.
- Keep automatic schema upgrades in `server/bdMigration.ts`, wired into the production `bd` runners in `server/db.ts` and `server/getIssueFromBeadsCli.ts`: only a pending-schema refusal triggers `bd migrate schema`, then retry the refused command once; share in-flight migrations per project and cache failures for the retry window. Do not auto-migrate historical SQLite workspaces (`historical SQLite workspace detected` / `legacy_upgrade_required`); report them as unsupported and require the documented cross-era bridge. Migration runs use the 120-second timeout in `runBeadsCli`; per-project load failures stay isolated in `server/projectSettings.ts` and `getAvailableProjectStats`.
- Keep backend tests adjacent to the backend code under `server/__tests__/`. The canonical CLI-backed project source coverage is `server/__tests__/db.test.ts`, and `server/__tests__/bdCliCompatibility.test.ts` exercises the real installed `bd` CLI through production server functions when `bd` is on `PATH` (skip cleanly when it is absent). Keep migration coverage in `server/__tests__/bdMigration.test.ts`, `db.test.ts`, and `projectSettings.test.ts`.

## Documentation maintenance

- Always update checked-in docs in the same change when commands, setup, validation policy, runtime behavior, storage support, API behavior, or contributor workflows change.
- Keep `README.md`, this `AGENTS.md`, and relevant `docs/internal/` files consistent with the scripts and behavior in the repository; do not leave stale command names or policy gaps behind.

## Local skills

- This repository does not currently have repo-local skills. If local skills are added, store them under `.agents/skills/<skill-name>/SKILL.md` and document when agents must load them.

## Shipping policy

- This repository has no supported server deploy process today; it is maintained as a local-only dashboard run with Bun commands from this repo or through the `beads-dashboard` package command.
- Package execution depends on the `bin/beads-dashboard.ts` entrypoint, the Express static fallback in `server/app.ts`, and frontend assets produced by `prepack`/`bun run build`.
- Never describe `bun run build`, `bun preview`, or copied `dist/` output as a standalone deploy artifact. If a deploy or publish workflow is added later, add the checked-in workflow or runbook, gate it on `bun run validate`, and update `README.md` and this file in the same change.

## Gotchas

- `bun dev:ui` starts only Vite. If `/api/*` requests fail with `ECONNREFUSED 127.0.0.1:3001`, start `bun dev:all` or `bun dev:server` too.
- If `.projects.json` exists, missing projects are usually a project-settings problem rather than a `BEADS_ROOT` problem. Update paths through **Manage Projects** or remove `.projects.json` to return to automatic discovery.
- `bun build` runs Bun's built-in bundler command, not this repo's package script. Use `bun run build` for the checked-in build workflow.
- `Unexpected token '<'` while parsing an `/api/*` response means the browser got HTML instead of API JSON. The usual causes are the UI running without the API, or a mis-set `VITE_API_BASE_URL` that points at the frontend origin.
- Remote/LAN access requires the Vite hostname to be explicitly allowed through `ALLOWED_HOSTS` in `.env`. Do not bypass this by setting `allowedHosts: true`.
- If the dashboard reports `Found 0 projects`, verify the `bd` CLI is installed on `PATH` and can run `bd where --json` from the configured project path or automatic discovery root.
- If issue detail panels fail while issue lists still load, verify `bd show <issue-id> --json --long --include-comments` works from the configured project path.
- A project reporting `historical SQLite workspace detected` (or `legacy_upgrade_required`) is a pre-Dolt workspace that cannot be auto-migrated by `bd migrate schema`; follow the cross-era upgrade guide and preserve `.beads` before retrying.
- The npm package name `beads-dashboard` already exists on the public registry. Before publishing, verify package ownership or choose an owned package name; otherwise `npx beads-dashboard` will resolve to someone else’s published package.

## Boundaries

- Always: run `bun run validate` before claiming completion after changing TypeScript, React, Vite, server code, test configuration, or validation policy.
- Always: run `bun run test` for frontend component, hook, Storybook, Vitest, or browser-test changes; use targeted Storybook/Vitest runs only as an intermediate step, not the final check.
- Always: run `bun run test:server` for backend route, storage, project-discovery, CORS, or response-shape changes; targeted server tests are acceptable during iteration but do not replace the full server suite when backend behavior changes.
- Always: run `bun test server/__tests__/db.test.ts` after changing `server/db.ts`, project discovery, CLI-backed Beads data access, or mutation routing.
- Always: run `bun test server/__tests__/projectSettings.test.ts` after changing configured-project discovery, `.projects.json` handling, or `/api/settings/projects` routes.
- Ask first: dependency changes, CI/workflow edits, broad CORS/host exposure changes, or any plan to bypass the `bd` CLI for Beads data access.
- Never: set `server.allowedHosts: true`, reintroduce bundled executables/raw binary download docs, commit secrets, or reintroduce direct `.beads` storage file reads as dashboard data sources.
- Never: run dev commands in the foreground or without a timeout as those are blocking operations and never exit by default.

## Done policy

- Only claim work is complete when required code changes, docs updates, and the applicable verification commands above are complete and passing.
- If a required check fails, a docs update is still missing, a requested deploy/release step has no supported path, or a blocker remains, report the work as incomplete and name the blocker instead of saying it is done.

## References

- `README.md`
- `server/index.ts`
- `server/db.ts`
- `src/lib/api.ts`
- `vite.config.ts`
