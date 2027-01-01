import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request } from "express";
import compression from "compression";
import cors from "cors";
import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import {
  scanForProjects,
  getAvailableProjectStats,
  getProjectIssues,
  getAllIssues,
  updateIssueStatus,
  updateIssuePriority,
  updateIssueTitle,
  updateIssueDescription,
  updateIssueNotes,
  createIssue,
  deleteIssue,
  closeAllDbs,
  getIssueDependencies,
  getIssueBlockedBy,
  getIssueEvents,
  getIssueComments,
  getAllLabels,
  getReadyIssues,
  getBlockedIssues,
  getDetailedProjectStats,
  getProjectStatusSummaries,
  refreshProjectSummary,
  clearProjectDataCaches,
  invalidateLastUpdatedAt,
  toggleIssuePinned,
  updateIssueDueDate,
  addIssueLabel,
  removeIssueLabel,
  getProjectChangeSnapshot,
  type IIssue,
  type IProject,
  type IStatusSummary,
} from "./db";
import {
  addProjectSetting,
  PROJECT_SETTINGS_FILE_NAME,
  projectSettingsFileExists,
  readProjectSettings,
  getConfiguredProjects,
  removeProjectSetting,
  updateProjectSetting,
} from "./projectSettings";
import { getAllowedCorsOrigins, isSameOrigin } from "./corsOrigins";
import { getIssueFromBeadsCli } from "./getIssueFromBeadsCli";
import { getIssueGitDiff } from "./gitDiff";
import { getServableProjectIcon } from "./projectIcons";
import { RefreshableLoader } from "./cache";
import {
  parseWatchMessage,
  ProjectChangeMonitor,
  resolveLivePollInterval,
  resolveReconcileInterval,
} from "./changeMonitor";
import { ensureEventsJournalEnabled, readEventsJournal } from "./eventsJournal";

export const app = express();
const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 3001);
const ROOT_DIR = process.env.BEADS_ROOT || process.cwd();
const PROJECT_SETTINGS_PATH = path.join(process.cwd(), PROJECT_SETTINGS_FILE_NAME);
const DASHBOARD_STATIC_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist");
const allowedOrigins = getAllowedCorsOrigins(process.env);

app.use(
  cors((req, callback) => {
    const origin = req.headers.origin;
    if (!origin || allowedOrigins.has(origin) || isSameOrigin(origin, req.headers.host)) {
      callback(null, { origin: true });
      return;
    }
    callback(new Error(`Origin not allowed by CORS: ${origin}`));
  }),
);
// Compress JSON/HTML responses (issue lists are large). WebSocket upgrades are
// handled by the HTTP server directly, so this middleware never sees them.
app.use(compression());
app.use(express.json());

export const server = http.createServer(app);

// In-memory cache for projects
let projectsCache: IProject[] = [];

// A project load runs `bd where`, `bd status`, and `bd list` per project, so the
// last result is shared for 30 s. Requests that arrive during a reload share
// its in-flight promise instead of starting another one.
const PROJECTS_CACHE_TTL_MS = 30_000;

const projectsLoader = new RefreshableLoader<IProject[]>({
  getTtlMs: () => PROJECTS_CACHE_TTL_MS,
  load: async () => {
    projectsCache = await loadProjects();
    return projectsCache;
  },
});

export async function loadProjects(): Promise<IProject[]> {
  // Only check that the file exists here: readProjectSettings would run every bd command a second time.
  const settingsExist = projectSettingsFileExists(PROJECT_SETTINGS_PATH);
  const projects = settingsExist
    ? await getConfiguredProjects(PROJECT_SETTINGS_PATH)
    : await getAvailableProjectStats(await scanForProjects(ROOT_DIR));
  if (settingsExist) {
    // Configured projects are reconciled once per process; failures fall back to snapshot polling.
    await Promise.all(projects.map((project) => ensureEventsJournalEnabled(project.path)));
  }
  return attachProjectIcons(projects);
}

async function attachProjectIcons(projects: IProject[]): Promise<IProject[]> {
  return Promise.all(
    projects.map(async (project) => {
      try {
        const icon = await getServableProjectIcon(project.path);
        return icon ? { ...project, iconVersion: icon.version } : project;
      } catch (error) {
        // A missing icon must never break the project list.
        console.error(`Error resolving icon for ${project.path}:`, error);
        return project;
      }
    }),
  );
}

// Icons are user files: SVGs must not run scripts even when opened directly, and nothing is sniffed.
const PROJECT_ICON_RESPONSE_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  "X-Content-Type-Options": "nosniff",
};

// Scan and cache projects on startup
async function refreshProjects(): Promise<IProject[]> {
  // A forced reload must not reuse summary, timestamp, or `bd where` caches
  // that predate the reload.
  clearProjectDataCaches();
  return projectsLoader.get(true);
}

// Serves the cached project list while it is fresh; concurrent callers share
// the same reload promise.
async function getProjects(): Promise<IProject[]> {
  return projectsLoader.get();
}

/**
 * Refreshes only the mutated project: one `bd status` run, then the cached
 * list entry and project-level caches are updated in place.
 */
async function refreshProjectAfterMutation(project: IProject): Promise<void> {
  const issueCount = await refreshProjectSummary(project.path);
  const cachedProject = projectsCache.find((entry) => entry.path === project.path);
  if (cachedProject) {
    cachedProject.issueCount = issueCount;
  }
}

// ============================================================================
// REST API Routes
// ============================================================================

// GET /api/projects - List all projects with issue counts
app.get("/api/projects", async (req, res) => {
  try {
    const projects = req.query.refresh === "1" ? await refreshProjects() : await getProjects();
    res.json({ ok: true, projects });
  } catch (error) {
    console.error("Error fetching projects:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch projects" });
  }
});

// GET /api/settings/projects - List configured project settings
app.get("/api/settings/projects", async (_req, res) => {
  try {
    const settings = await readProjectSettings(PROJECT_SETTINGS_PATH);
    res.json({ ok: true, settings });
  } catch (error) {
    console.error("Error fetching project settings:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch project settings" });
  }
});

// POST /api/settings/projects - Add configured project path
app.post("/api/settings/projects", async (req, res) => {
  try {
    const { path: projectPath } = req.body;
    if (typeof projectPath !== "string") {
      res.status(400).json({ ok: false, error: "path is required" });
      return;
    }

    const settings = await addProjectSetting(PROJECT_SETTINGS_PATH, projectPath);
    await refreshProjects();
    broadcastUpdate({ type: "projects-refreshed" });
    res.json({ ok: true, settings });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({ ok: false, error: error.message });
      return;
    }

    console.error("Error adding project setting:", error);
    res.status(500).json({ ok: false, error: "Failed to add project setting" });
  }
});

// PATCH /api/settings/projects - Update configured project path
app.patch("/api/settings/projects", async (req, res) => {
  try {
    const { currentPath, nextPath } = req.body;
    if (typeof currentPath !== "string" || typeof nextPath !== "string") {
      res.status(400).json({ ok: false, error: "currentPath and nextPath are required" });
      return;
    }

    const settings = await updateProjectSetting(PROJECT_SETTINGS_PATH, currentPath, nextPath);
    await refreshProjects();
    broadcastUpdate({ type: "projects-refreshed" });
    res.json({ ok: true, settings });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({ ok: false, error: error.message });
      return;
    }

    console.error("Error updating project setting:", error);
    res.status(500).json({ ok: false, error: "Failed to update project setting" });
  }
});

// DELETE /api/settings/projects - Remove configured project path
app.delete("/api/settings/projects", async (req, res) => {
  try {
    const { path: projectPath } = req.body;
    if (typeof projectPath !== "string") {
      res.status(400).json({ ok: false, error: "path is required" });
      return;
    }

    const settings = await removeProjectSetting(PROJECT_SETTINGS_PATH, projectPath);
    await refreshProjects();
    broadcastUpdate({ type: "projects-refreshed" });
    res.json({ ok: true, settings });
  } catch (error) {
    if (error instanceof Error) {
      res.status(400).json({ ok: false, error: error.message });
      return;
    }

    console.error("Error removing project setting:", error);
    res.status(500).json({ ok: false, error: "Failed to remove project setting" });
  }
});

// GET /api/projects/:name - Get single project by name
app.get("/api/projects/:name", (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    res.json({ ok: true, project });
  } catch (error) {
    console.error("Error fetching project:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch project" });
  }
});

// GET /api/projects/:name/icon - The project's auto-discovered icon (see server/projectIcons.ts)
app.get("/api/projects/:name/icon", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    const icon = project ? await getServableProjectIcon(project.path) : null;
    if (!icon) {
      res.status(404).json({ ok: false, error: "Project icon not found" });
      return;
    }

    // Requests carry ?v=<version>, so a changed icon gets a new URL and the old one can be cached.
    res.sendFile(icon.filePath, {
      dotfiles: "allow",
      maxAge: req.query.v === icon.version ? "1d" : 0,
      headers: { ...PROJECT_ICON_RESPONSE_HEADERS, "Content-Type": icon.contentType },
    });
  } catch (error) {
    console.error("Error fetching project icon:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch project icon" });
  }
});

// GET /api/issues - Get all issues across projects
app.get("/api/issues", async (req, res) => {
  try {
    const { status, limit, project } = req.query;

    let issues: IIssue[];
    if (project && project !== "__ALL__") {
      const proj = projectsCache.find((p) => p.name === project);
      if (!proj) {
        res.status(404).json({ ok: false, error: "Project not found" });
        return;
      }
      issues = await getProjectIssues(proj.path, {
        status: status as string | undefined,
        limit: limit ? parseInt(limit as string, 10) : undefined,
      });
      // Add project name to issues
      issues = issues.map((issue) => ({ ...issue, project: proj.name }));
    } else {
      issues = await getAllIssues(projectsCache, {
        status: status as string | undefined,
        limit: limit ? parseInt(limit as string, 10) : undefined,
      });
    }

    res.json({ ok: true, issues });
  } catch (error) {
    console.error("Error fetching issues:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch issues" });
  }
});

// GET /api/projects/:name/issues - Get issues for a specific project
app.get("/api/projects/:name/issues", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }

    const { status, limit, offset } = req.query;
    const issues = await getProjectIssues(project.path, {
      status: status as string | undefined,
      limit: limit ? parseInt(limit as string, 10) : undefined,
      offset: offset ? parseInt(offset as string, 10) : undefined,
    });

    // Add project name
    const issuesWithProject = issues.map((issue) => ({ ...issue, project: project.name }));

    res.json({ ok: true, issues: issuesWithProject });
  } catch (error) {
    console.error("Error fetching project issues:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch issues" });
  }
});

// GET /api/projects/:name/issues/:id - Get single issue
app.get("/api/projects/:name/issues/:id", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }

    const includeRelated = req.query.includeRelated === "true";
    const issue = await getIssueFromBeadsCli(project.path, req.params.id, { includeRelated });
    if (!issue) {
      res.status(404).json({ ok: false, error: "Issue not found" });
      return;
    }

    res.json({ ok: true, issue: { ...issue, project: project.name } });
  } catch (error) {
    console.error("Error fetching issue:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch issue" });
  }
});

// GET /api/projects/:name/issues/:id/diff - Get git branch/worktree diff for an issue
app.get("/api/projects/:name/issues/:id/diff", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }

    const diff = getIssueGitDiff({ issueId: req.params.id, projectPath: project.path });
    res.json({ ok: true, diff });
  } catch (error) {
    console.error("Error fetching issue git diff:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch issue git diff" });
  }
});

// POST /api/projects/:name/issues - Create new issue
app.post("/api/projects/:name/issues", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const { id, title, description, priority, issue_type, assignee, parent } = req.body;

    if (!id || !title) {
      res.status(400).json({ ok: false, error: "id and title are required" });
      return;
    }

    const success = await createIssue(project.path, {
      id,
      title,
      description,
      priority,
      issue_type,
      assignee,
      parent,
    });

    if (success) {
      // Refresh only this project instead of reloading the whole list.
      await refreshProjectAfterMutation(project);
      // Broadcast update
      broadcastUpdate({ type: "issue-created", project: project.name, issueId: id });
      res.json({ ok: true });
    } else {
      res.status(500).json({ ok: false, error: "Failed to create issue" });
    }
  } catch (error) {
    console.error("Error creating issue:", error);
    res.status(500).json({ ok: false, error: "Failed to create issue" });
  }
});

// PATCH /api/projects/:name/issues/:id - Update issue
app.patch("/api/projects/:name/issues/:id", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const { status, priority, title, description, notes, due_at } = req.body;
    let success = false;

    if (status !== undefined) {
      success = await updateIssueStatus(project.path, req.params.id, status);
    }
    if (priority !== undefined) {
      success = (await updateIssuePriority(project.path, req.params.id, priority)) || success;
    }
    if (title !== undefined) {
      success = (await updateIssueTitle(project.path, req.params.id, title)) || success;
    }
    if (description !== undefined) {
      success = (await updateIssueDescription(project.path, req.params.id, description)) || success;
    }
    if (notes !== undefined) {
      success = (await updateIssueNotes(project.path, req.params.id, notes)) || success;
    }
    if (due_at !== undefined) {
      success = (await updateIssueDueDate(project.path, req.params.id, due_at)) || success;
    }

    if (success) {
      // Status changes can change the open-issue count, so refresh just this project.
      if (status !== undefined) {
        await refreshProjectAfterMutation(project);
      } else {
        // Other edits still change the issue's updated_at, so drop the timestamp.
        invalidateLastUpdatedAt(project.path);
      }
      // Broadcast update
      broadcastUpdate({ type: "issue-updated", project: project.name, issueId: req.params.id });
      res.json({ ok: true });
    } else {
      res.status(404).json({ ok: false, error: "Issue not found or no changes made" });
    }
  } catch (error) {
    console.error("Error updating issue:", error);
    res.status(500).json({ ok: false, error: "Failed to update issue" });
  }
});

// DELETE /api/projects/:name/issues/:id - Soft delete issue
app.delete("/api/projects/:name/issues/:id", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const success = await deleteIssue(project.path, req.params.id);

    if (success) {
      await refreshProjectAfterMutation(project);
      broadcastUpdate({ type: "issue-deleted", project: project.name, issueId: req.params.id });
      res.json({ ok: true });
    } else {
      res.status(404).json({ ok: false, error: "Issue not found" });
    }
  } catch (error) {
    console.error("Error deleting issue:", error);
    res.status(500).json({ ok: false, error: "Failed to delete issue" });
  }
});

// POST /api/refresh - Force refresh projects cache
app.post("/api/refresh", async (_req, res) => {
  try {
    const projects = await refreshProjects();
    broadcastUpdate({ type: "projects-refreshed" });
    res.json({ ok: true, count: projects.length });
  } catch (error) {
    console.error("Error refreshing projects:", error);
    res.status(500).json({ ok: false, error: "Failed to refresh projects" });
  }
});

// ============================================================================
// Extended API Routes (Dependencies, Labels, Events, Stats)
// ============================================================================

// GET /api/projects/:name/labels - Get all labels in a project
app.get("/api/projects/:name/labels", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const labels = await getAllLabels(project.path);
    res.json({ ok: true, labels });
  } catch (error) {
    console.error("Error fetching labels:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch labels" });
  }
});

// GET /api/projects/:name/ready - Get ready issues (no blockers)
app.get("/api/projects/:name/ready", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const issues = await getReadyIssues(project.path);
    const issuesWithProject = issues.map((issue) => ({ ...issue, project: project.name }));
    res.json({ ok: true, issues: issuesWithProject });
  } catch (error) {
    console.error("Error fetching ready issues:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch ready issues" });
  }
});

// GET /api/projects/:name/blocked - Get blocked issues
app.get("/api/projects/:name/blocked", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const issues = await getBlockedIssues(project.path);
    const issuesWithProject = issues.map((issue) => ({ ...issue, project: project.name }));
    res.json({ ok: true, issues: issuesWithProject });
  } catch (error) {
    console.error("Error fetching blocked issues:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch blocked issues" });
  }
});

// GET /api/projects/:name/stats - Get detailed project statistics
app.get("/api/projects/:name/stats", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const stats = await getDetailedProjectStats(project.path);
    res.json({ ok: true, stats });
  } catch (error) {
    console.error("Error fetching stats:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch stats" });
  }
});

interface IProjectStatsSummary {
  total: number;
  open: number;
  ready: number;
}

type ProjectStatsMap = Record<string, IProjectStatsSummary>;

interface IStatusTotals {
  total: number;
  open: number;
  in_progress: number;
  closed: number;
  blocked: number;
  ready: number;
  overdue: number;
}

function summarizeStatusSummary(summary: IStatusSummary): IStatusTotals {
  return {
    total: summary.total_issues ?? 0,
    open: summary.open_issues ?? 0,
    in_progress: summary.in_progress_issues ?? 0,
    closed: summary.closed_issues ?? 0,
    blocked: summary.blocked_issues ?? 0,
    ready: summary.ready_issues ?? 0,
    overdue: summary.overdue_issues ?? 0,
  };
}

// GET /api/stats - Get aggregated stats across all projects
app.get("/api/stats", async (_req, res) => {
  try {
    const aggregated = {
      total: 0,
      open: 0,
      in_progress: 0,
      closed: 0,
      blocked: 0,
      ready: 0,
      overdue: 0,
      byProject: {} as ProjectStatsMap,
    };

    // The status summaries are collected during project loads, so this route
    // normally issues no `bd` calls. Missing entries are fetched in parallel.
    const statusSummaries = await getProjectStatusSummaries(projectsCache.map((project) => project.path));
    const projectsByPath = new Map(projectsCache.map((project) => [project.path, project]));
    for (const { path: projectPath, summary } of statusSummaries) {
      const project = projectsByPath.get(projectPath);
      if (!summary || !project) {
        continue;
      }

      const stats = summarizeStatusSummary(summary);
      aggregated.total += stats.total;
      aggregated.open += stats.open;
      aggregated.in_progress += stats.in_progress;
      aggregated.closed += stats.closed;
      aggregated.blocked += stats.blocked;
      aggregated.ready += stats.ready;
      aggregated.overdue += stats.overdue;
      aggregated.byProject[project.name] = {
        total: stats.total,
        open: stats.open,
        ready: stats.ready,
      };
    }

    res.json({ ok: true, stats: aggregated });
  } catch (error) {
    console.error("Error fetching aggregated stats:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch stats" });
  }
});

// GET /api/ready - Get ready issues across all projects
app.get("/api/ready", async (_req, res) => {
  try {
    // Load every project in parallel; Promise.all keeps the project order, and
    // the priority/updated_at sort below makes the final order deterministic.
    const issuesByProject = await Promise.all(
      projectsCache.map(async (project) => {
        try {
          const issues = await getReadyIssues(project.path);
          return issues.map((issue) => ({ ...issue, project: project.name }));
        } catch {
          return [];
        }
      }),
    );
    const allReady = issuesByProject.flat();

    // Sort by priority then updated_at
    allReady.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
    res.json({ ok: true, issues: allReady });
  } catch (error) {
    console.error("Error fetching ready issues:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch ready issues" });
  }
});

// GET /api/projects/:name/issues/:id/dependencies - Get issue dependencies
app.get("/api/projects/:name/issues/:id/dependencies", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const dependencies = await getIssueDependencies(project.path, req.params.id);
    const blockedBy = await getIssueBlockedBy(project.path, req.params.id);
    res.json({ ok: true, dependencies, blockedBy });
  } catch (error) {
    console.error("Error fetching dependencies:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch dependencies" });
  }
});

// GET /api/projects/:name/issues/:id/events - Get issue events/history
app.get("/api/projects/:name/issues/:id/events", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const events = await getIssueEvents(project.path, req.params.id);
    res.json({ ok: true, events });
  } catch (error) {
    console.error("Error fetching events:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch events" });
  }
});

// GET /api/projects/:name/issues/:id/comments - Get issue comments
app.get("/api/projects/:name/issues/:id/comments", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const comments = await getIssueComments(project.path, req.params.id);
    res.json({ ok: true, comments });
  } catch (error) {
    console.error("Error fetching comments:", error);
    res.status(500).json({ ok: false, error: "Failed to fetch comments" });
  }
});

// POST /api/projects/:name/issues/:id/pin - Toggle pin status
app.post("/api/projects/:name/issues/:id/pin", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const success = await toggleIssuePinned(project.path, req.params.id);
    if (success) {
      invalidateLastUpdatedAt(project.path);
      broadcastUpdate({ type: "issue-updated", project: project.name, issueId: req.params.id });
      res.json({ ok: true });
    } else {
      res.status(404).json({ ok: false, error: "Issue not found" });
    }
  } catch (error) {
    console.error("Error toggling pin:", error);
    res.status(500).json({ ok: false, error: "Failed to toggle pin" });
  }
});

// POST /api/projects/:name/issues/:id/labels - Add label
app.post("/api/projects/:name/issues/:id/labels", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const { label } = req.body;
    if (!label) {
      res.status(400).json({ ok: false, error: "Label is required" });
      return;
    }
    const success = await addIssueLabel(project.path, req.params.id, label);
    if (success) {
      invalidateLastUpdatedAt(project.path);
      broadcastUpdate({ type: "issue-updated", project: project.name, issueId: req.params.id });
      res.json({ ok: true });
    } else {
      res.status(404).json({ ok: false, error: "Issue not found or label not added" });
    }
  } catch (error) {
    console.error("Error adding label:", error);
    res.status(500).json({ ok: false, error: "Failed to add label" });
  }
});

// DELETE /api/projects/:name/issues/:id/labels/:label - Remove label
app.delete("/api/projects/:name/issues/:id/labels/:label", async (req, res) => {
  try {
    const project = projectsCache.find((p) => p.name === req.params.name);
    if (!project) {
      res.status(404).json({ ok: false, error: "Project not found" });
      return;
    }
    const success = await removeIssueLabel(project.path, req.params.id, req.params.label);
    if (success) {
      invalidateLastUpdatedAt(project.path);
      broadcastUpdate({ type: "issue-updated", project: project.name, issueId: req.params.id });
      res.json({ ok: true });
    } else {
      res.status(404).json({ ok: false, error: "Issue not found or label not removed" });
    }
  } catch (error) {
    console.error("Error removing label:", error);
    res.status(500).json({ ok: false, error: "Failed to remove label" });
  }
});

// ============================================================================
// WebSocket Server for real-time updates
// ============================================================================

const wss = new WebSocketServer({ server, path: "/ws" });

const clients = new Set<WebSocket>();

// When each project was last changed, as seen by the latest poll.
const polledLastUpdatedAt = new Map<string, string | undefined>();

// Mutations made here are broadcast directly; polling catches the ones made with `bd` elsewhere.
const changeMonitor = new ProjectChangeMonitor<IProject>({
  intervalMs: resolveLivePollInterval(process.env.LIVE_POLL_INTERVAL_MS),
  reconcileIntervalMs: resolveReconcileInterval(process.env.LIVE_RECONCILE_INTERVAL_MS),
  listProjects: () => projectsCache,
  snapshot: async (projectPath) => {
    const snapshot = await getProjectChangeSnapshot(projectPath);
    polledLastUpdatedAt.set(projectPath, snapshot.lastUpdatedAt);
    return snapshot;
  },
  readJournal: (projectPath, since, limit) => readEventsJournal(projectPath, since, limit),
  onChange: async (project) => {
    await refreshProjectAfterMutation(project);
    const cachedProject = projectsCache.find((entry) => entry.path === project.path);
    if (cachedProject) {
      cachedProject.lastUpdatedAt = polledLastUpdatedAt.get(project.path);
    }
    broadcastUpdate({ type: "project-changed", project: project.name });
  },
});

function removeClient(ws: WebSocket): void {
  clients.delete(ws);
  void changeMonitor.unwatch(ws);
}

wss.on("connection", (ws) => {
  clients.add(ws);
  console.log("WebSocket client connected");

  // Send initial projects list
  ws.send(JSON.stringify({ type: "projects", projects: projectsCache }));

  ws.on("message", (data) => {
    const projectNames = parseWatchMessage(data.toString());
    if (projectNames) {
      void changeMonitor.watch(ws, projectNames);
    }
  });

  ws.on("close", () => {
    removeClient(ws);
    console.log("WebSocket client disconnected");
  });

  ws.on("error", (error) => {
    console.error("WebSocket error:", error);
    removeClient(ws);
  });
});

function broadcastUpdate(message: Record<string, unknown>) {
  const data = JSON.stringify(message);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

function shouldServeDashboardFallback(req: Request): boolean {
  if (req.method !== "GET") {
    return false;
  }

  return !req.path.startsWith("/api") && req.path !== "/ws" && !req.path.startsWith("/ws/");
}

if (existsSync(DASHBOARD_STATIC_PATH)) {
  app.use(express.static(DASHBOARD_STATIC_PATH));
  app.use((req, res, next) => {
    if (!shouldServeDashboardFallback(req)) {
      next();
      return;
    }

    // Pass `root` so `send` checks dotfiles only in "index.html", not in DASHBOARD_STATIC_PATH: with an
    // absolute path, an install under a hidden directory (e.g. ~/.local/share) makes every fallback 404.
    res.sendFile("index.html", { root: DASHBOARD_STATIC_PATH });
  });
}

export async function startServer(): Promise<void> {
  try {
    await refreshProjects();
  } catch (error) {
    console.error("Error initializing projects cache:", error);
  }

  server.listen(PORT, HOST, () => {
    console.log(`Beads Dashboard running on http://${HOST}:${PORT}`);
    console.log(`API available at http://${HOST}:${PORT}/api`);
    console.log(`WebSocket available at ws://${HOST}:${PORT}/ws`);
    if (existsSync(PROJECT_SETTINGS_PATH)) {
      console.log(`Loading configured projects from: ${PROJECT_SETTINGS_PATH}`);
    } else {
      console.log(`Scanning for projects in: ${ROOT_DIR}`);
    }
    console.log(`Found ${projectsCache.length} projects`);
  });
}

// Cleanup on exit
process.on("SIGINT", () => {
  console.log("\nShutting down...");
  closeAllDbs();
  server.close();
  process.exit(0);
});

process.on("SIGTERM", () => {
  closeAllDbs();
  server.close();
  process.exit(0);
});

if (import.meta.main) {
  startServer().catch((error) => {
    console.error("Error starting server:", error);
    process.exit(1);
  });
}
