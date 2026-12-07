import type { JSX } from "react";
import { useState, useEffect, useCallback, useRef } from "react";
import type {
  IProject,
  ISsue,
  IssueGitDiff,
  IssueStatus,
  IIssueListFilters,
  IIssueRef,
  ICreateChildRequest,
  StatusFilter,
  ViewMode,
} from "./types";
import {
  fetchProjects,
  fetchIssues,
  fetchIssue,
  updateIssue,
  deleteIssue,
  toggleIssuePin,
  addIssueLabel,
  removeIssueLabel,
  fetchIssueGitDiff,
} from "./lib/api";
import { useAppLocation } from "./hooks/useAppLocation";
import { useLiveUpdates, type ChangedProjects } from "./hooks/useLiveUpdates";
import { useStoredValue } from "./hooks/useStoredValue";
import { parseViewMode, type IAppLocation } from "./lib/appUrl";
import { copyIssueId } from "./lib/clipboard";
import { DEFAULT_ISSUE_FILTERS } from "./lib/issueListView";
import { hasOpenLayer, isShortcutBlocked, isTextEntryTarget } from "./lib/keyboard";
import { notifyError, notifyUndoable } from "./lib/toasts";
import { Dashboard } from "./components/Dashboard";
import { ProjectSidebar } from "./components/ProjectSidebar";
import { IssueList } from "./components/IssueList";
import { IssueDetail } from "./components/IssueDetail";
import { ShortcutHelpDialog } from "./components/ShortcutHelpDialog";
import { Sheet, SheetContent } from "./components/ui/Sheet";
import { Toaster } from "./components/ui/Toaster";
import "./index.css";

type EditableField = "title" | "description" | "notes";

const VIEW_MODE_KEY = "issueViewMode";

const STATUS_SHORTCUTS: Record<string, IssueStatus | undefined> = {
  "1": "open",
  "2": "in_progress",
  "3": "closed",
  "4": "blocked",
  "5": "deferred",
};

const STATUS_NAMES: Record<IssueStatus, string> = {
  open: "open",
  in_progress: "in progress",
  closed: "closed",
  blocked: "blocked",
  deferred: "deferred",
};

interface ILoadOptions {
  /** Keep what is on screen: no loading state while the new data arrives. */
  silent?: boolean;
}

interface ILoadProjectsOptions extends ILoadOptions {
  /** Ask the server to bypass its project-list cache. */
  refresh?: boolean;
}

type IssueAction = () => Promise<void>;
type IssueSaver = (ref: IIssueRef) => Promise<void>;
type IssuePatcher = (issue: ISsue) => Partial<ISsue>;

function parseStoredViewMode(stored: string | null): ViewMode {
  return parseViewMode(stored) ?? "compact";
}

function isSameIssue(issue: ISsue | null, ref: IIssueRef): boolean {
  return issue?.id === ref.id && issue.project === ref.project;
}

function showIssueList(current: IAppLocation, project: string | null, status?: StatusFilter): IAppLocation {
  // Arriving from the dashboard starts with clean filters. Moving between lists keeps them, apart from
  // labels, which mostly belong to a single project.
  const filters =
    current.view === "dashboard" || status
      ? { ...DEFAULT_ISSUE_FILTERS, status: status ?? "all" }
      : { ...current.filters, labels: current.project === project ? current.filters.labels : [] };

  return { ...current, view: "issues", project, filters };
}

export function App(): JSX.Element {
  const { location, navigate, openIssue, closeIssue } = useAppLocation();
  const { view, project: selectedProject, issue: issueRef } = location;
  const [storedViewMode, storeViewMode] = useStoredValue(VIEW_MODE_KEY, parseStoredViewMode);
  const viewMode = location.layout ?? storedViewMode;
  const [projects, setProjects] = useState<IProject[]>([]);
  const [issues, setIssues] = useState<ISsue[]>([]);
  /** Which project `issues` belongs to: null for all projects, undefined before the first load succeeds. */
  const [loadedIssuesProject, setLoadedIssuesProject] = useState<string | null | undefined>(undefined);
  /** The project of the last finished load, successful or not. */
  const [settledIssuesProject, setSettledIssuesProject] = useState<string | null | undefined>(undefined);
  const [loadedIssue, setLoadedIssue] = useState<ISsue | null>(null);
  const [isDeleteConfirmationOpen, setIsDeleteConfirmationOpen] = useState(false);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [isLoadingIssues, setIsLoadingIssues] = useState(true);
  const [issueGitDiff, setIssueGitDiff] = useState<IssueGitDiff | null>(null);
  const [isLoadingIssueGitDiff, setIsLoadingIssueGitDiff] = useState(false);
  const [issueGitDiffError, setIssueGitDiffError] = useState<string | null>(null);
  const [isNavigationOpen, setIsNavigationOpen] = useState(false);
  const [isShortcutHelpOpen, setIsShortcutHelpOpen] = useState(false);
  const [createChildRequest, setCreateChildRequest] = useState<ICreateChildRequest | null>(null);
  const selectedIssue = issueRef ? loadedIssue : null;
  // Read by loads started from older closures, so they act on what is on screen now.
  const selectedProjectRef = useRef(selectedProject);
  const issueRefRef = useRef(issueRef);
  const issuesRef = useRef(issues);
  const latestIssuesRequestRef = useRef(0);

  useEffect(() => {
    selectedProjectRef.current = selectedProject;
    issueRefRef.current = issueRef;
    issuesRef.current = issues;
  });

  // A bookmarked or open project can disappear from the settings.
  const dropMissingProjects = useCallback(
    (available: IProject[]): void => {
      const names = new Set(available.map((project) => project.name));
      navigate(
        (current) => ({
          ...current,
          project: current.project && names.has(current.project) ? current.project : null,
          issue: current.issue && names.has(current.issue.project) ? current.issue : null,
        }),
        { replace: true },
      );
    },
    [navigate],
  );

  const loadProjects = useCallback(
    async ({ refresh, silent }: ILoadProjectsOptions = {}): Promise<void> => {
      if (!silent) {
        setIsLoadingProjects(true);
      }
      try {
        const data = await fetchProjects(refresh);
        setProjects(data);
        dropMissingProjects(data);
      } catch (error) {
        notifyError("Couldn't load projects", error, { id: "load-projects" });
      } finally {
        setIsLoadingProjects(false);
      }
    },
    [dropMissingProjects],
  );

  // Load issues. Only the newest request is applied: a slower, older one may belong to another project.
  const loadIssues = useCallback(async ({ silent }: ILoadOptions = {}): Promise<void> => {
    const projectName = selectedProjectRef.current;
    const requestId = ++latestIssuesRequestRef.current;
    if (!silent) {
      setIsLoadingIssues(true);
    }
    try {
      const data = await fetchIssues({
        project: projectName || "__ALL__",
      });
      if (requestId === latestIssuesRequestRef.current) {
        setIssues(data);
        setLoadedIssuesProject(projectName);
      }
    } catch (error) {
      if (requestId === latestIssuesRequestRef.current) {
        notifyError("Couldn't load issues", error, { id: "load-issues" });
      }
    } finally {
      if (requestId === latestIssuesRequestRef.current) {
        setSettledIssuesProject(projectName);
        setIsLoadingIssues(false);
      }
    }
  }, []);

  /** Re-reads the issue in the detail panel after something changed it. */
  const reloadOpenIssue = useCallback(async (): Promise<void> => {
    const ref = issueRefRef.current;
    if (!ref) return;

    try {
      const fullIssue = await fetchIssue(ref.project, ref.id, { includeRelated: true });
      setLoadedIssue((current) => (isSameIssue(current, ref) ? { ...fullIssue, project: ref.project } : current));
    } catch (error) {
      if (error instanceof Error && error.message === "Issue not found" && issueRefRef.current?.id === ref.id) {
        notifyError(`${ref.id} is no longer available`, error);
        closeIssue();
        return;
      }

      console.error("Failed to refresh issue:", error);
    }
  }, [closeIssue]);

  const refreshAll = useCallback(
    async (options: ILoadProjectsOptions = {}): Promise<void> => {
      await Promise.all([loadProjects(options), loadIssues(options), reloadOpenIssue()]);
    },
    [loadIssues, loadProjects, reloadOpenIssue],
  );

  const handleLiveChange = useCallback(
    (changed: ChangedProjects): void => {
      const affects = (project: string | null | undefined) => !changed || !project || changed.has(project);
      void loadProjects({ silent: true });
      if (affects(selectedProjectRef.current)) {
        void loadIssues({ silent: true });
      }
      if (affects(issueRefRef.current?.project)) {
        void reloadOpenIssue();
      }
    },
    [loadIssues, loadProjects, reloadOpenIssue],
  );

  // A project is being viewed when its issue list is open or one of its issues is in the detail panel.
  const viewedProjects = [selectedProject, issueRef?.project].flatMap((name) => (name ? [name] : []));
  useLiveUpdates(handleLiveChange, viewedProjects);

  // The sidebar's refresh button bypasses the server's 30 s project-list cache.
  // The dashboard summarizes issues too, so it reloads those with it.
  const handleRefreshProjects = useCallback((): void => {
    void loadProjects({ refresh: true }).then(() => (view === "dashboard" ? loadIssues() : undefined));
  }, [loadIssues, loadProjects, view]);

  const showIssues = useCallback(
    (project: string | null): void => {
      navigate((current) => showIssueList(current, project));
    },
    [navigate],
  );

  const handleShowDashboard = useCallback((): void => {
    navigate((current) => ({ ...current, view: "dashboard", project: null }));
  }, [navigate]);

  const handleShowAllIssues = useCallback(
    (status: StatusFilter): void => {
      navigate((current) => showIssueList(current, null, status));
    },
    [navigate],
  );

  // Navigating from the mobile navigation sheet also closes it.
  const handleSelectProjectFromSheet = useCallback(
    (project: string | null): void => {
      showIssues(project);
      setIsNavigationOpen(false);
    },
    [showIssues],
  );

  const handleShowDashboardFromSheet = useCallback((): void => {
    handleShowDashboard();
    setIsNavigationOpen(false);
  }, [handleShowDashboard]);

  const handleFiltersChange = useCallback(
    (filters: IIssueListFilters): void => {
      navigate((current) => ({ ...current, filters }), { replace: true });
    },
    [navigate],
  );

  const handleViewModeChange = useCallback(
    (nextViewMode: ViewMode): void => {
      storeViewMode(nextViewMode);
      navigate((current) => ({ ...current, layout: nextViewMode }), { replace: true });
    },
    [navigate, storeViewMode],
  );

  // Initial load
  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  // Load issues when project changes
  useEffect(() => {
    selectedProjectRef.current = selectedProject;
    void loadIssues();
  }, [selectedProject, loadIssues]);

  // The address names the open issue; fetch its details, related records included.
  const issueRefId = issueRef?.id;
  const issueRefProject = issueRef?.project;
  useEffect(() => {
    if (!issueRefId || !issueRefProject) {
      setLoadedIssue(null);
      return;
    }

    const ref: IIssueRef = { id: issueRefId, project: issueRefProject };
    let isCancelled = false;

    async function loadOpenedIssue(): Promise<void> {
      try {
        const fullIssue = await fetchIssue(ref.project, ref.id, { includeRelated: true });
        if (!isCancelled) {
          setLoadedIssue({ ...fullIssue, project: ref.project });
        }
      } catch (error) {
        if (isCancelled) return;

        const listed = issuesRef.current.find((candidate) => isSameIssue(candidate, ref));
        notifyError(`Couldn't load details for ${ref.id}`, error);
        if (listed) {
          setLoadedIssue(listed);
        } else {
          closeIssue();
        }
      }
    }

    void loadOpenedIssue();

    return () => {
      isCancelled = true;
    };
  }, [closeIssue, issueRefId, issueRefProject]);

  const handleProjectsChanged = useCallback(async (): Promise<void> => {
    await loadProjects();
    await loadIssues();
  }, [loadIssues, loadProjects]);

  // Handle issue selection
  const handleSelectIssue = useCallback(
    (issue: ISsue): void => {
      openIssue({ id: issue.id, project: issue.project! });
    },
    [openIssue],
  );

  const handleIssueCreated = useCallback(async () => {
    // A newly created child changes the open epic's progress and child list.
    await refreshAll();
  }, [refreshAll]);

  // Handle selecting a linked issue (from dependencies)
  const handleSelectLinkedIssue = (issueId: string) => {
    const project = selectedIssue?.project ?? selectedProject;
    if (!project) return;

    openIssue({ id: issueId, project });
  };

  const patchLoadedIssue = useCallback((ref: IIssueRef, patch: IssuePatcher): void => {
    setLoadedIssue((current) => (current && isSameIssue(current, ref) ? { ...current, ...patch(current) } : current));
  }, []);

  /** Runs a change and reports a failure; with `canRetry`, the report offers to run it again. */
  const runChange = useCallback(async function run(
    failureTitle: string,
    change: IssueAction,
    canRetry = false,
  ): Promise<void> {
    try {
      await change();
    } catch (error) {
      notifyError(failureTitle, error, { onRetry: canRetry ? () => void run(failureTitle, change, true) : undefined });
    }
  }, []);

  const changeStatus = useCallback(
    (ref: IIssueRef, status: IssueStatus, previousStatus?: IssueStatus): Promise<void> =>
      runChange(`Couldn't change the status of ${ref.id}`, async () => {
        await updateIssue(ref.project, ref.id, { status });
        patchLoadedIssue(ref, () => ({ status }));
        void loadIssues({ silent: true });
        void loadProjects({ silent: true });
        if (previousStatus) {
          notifyUndoable(`${ref.id} marked ${STATUS_NAMES[status]}`, () => void changeStatus(ref, previousStatus));
        }
      }),
    [loadIssues, loadProjects, patchLoadedIssue, runChange],
  );

  /** Applies a change to the issue in the detail panel. */
  const changeSelectedIssue = useCallback(
    (description: string, save: IssueSaver, patch: IssuePatcher, canRetry = false): void => {
      if (!selectedIssue?.project) return;
      const ref: IIssueRef = { id: selectedIssue.id, project: selectedIssue.project };
      void runChange(
        `Couldn't ${description} ${ref.id}`,
        async () => {
          await save(ref);
          patchLoadedIssue(ref, patch);
          void loadIssues({ silent: true });
        },
        canRetry,
      );
    },
    [loadIssues, patchLoadedIssue, runChange, selectedIssue],
  );

  const handleUpdateStatus = useCallback(
    (status: IssueStatus): void => {
      if (!selectedIssue?.project || selectedIssue.status === status) return;
      void changeStatus({ id: selectedIssue.id, project: selectedIssue.project }, status);
    },
    [changeStatus, selectedIssue],
  );

  const handleUpdatePriority = (priority: number) => {
    changeSelectedIssue(
      "change the priority of",
      (ref) => updateIssue(ref.project, ref.id, { priority }),
      () => ({ priority }),
    );
  };

  // Handle field update (title, description, notes). Retry keeps the typed text from being lost.
  const handleUpdateField = (field: EditableField, value: string) => {
    changeSelectedIssue(
      `save the ${field} of`,
      (ref) => updateIssue(ref.project, ref.id, { [field]: value }),
      () => ({ [field]: value }),
      true,
    );
  };

  const handleRequestDelete = useCallback(() => {
    if (!selectedIssue) return;
    setIsDeleteConfirmationOpen(true);
  }, [selectedIssue]);

  const handleAddChild = useCallback(() => {
    if (!selectedIssue?.project) return;
    // The create dialog belongs to the issue list, so leave the dashboard for the parent's project.
    if (view === "dashboard") {
      showIssues(selectedIssue.project);
    }
    setCreateChildRequest({ parentId: selectedIssue.id, project: selectedIssue.project });
  }, [selectedIssue, showIssues, view]);

  const handleCreateChildHandled = useCallback(() => {
    setCreateChildRequest(null);
  }, []);

  const handleCancelDelete = useCallback(() => {
    setIsDeleteConfirmationOpen(false);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!selectedIssue?.project) return;
    const { id, project } = selectedIssue;
    await runChange(`Couldn't delete ${id}`, async () => {
      await deleteIssue(project, id);
      setIsDeleteConfirmationOpen(false);
      closeIssue();
      await Promise.all([loadIssues(), loadProjects()]);
    });
  }, [selectedIssue, closeIssue, loadIssues, loadProjects, runChange]);

  // Handle pin toggle
  const handleTogglePin = useCallback(() => {
    changeSelectedIssue(
      "pin or unpin",
      (ref) => toggleIssuePin(ref.project, ref.id),
      (issue) => ({ pinned: issue.pinned ? 0 : 1 }),
    );
  }, [changeSelectedIssue]);

  const handleAddLabel = (label: string) => {
    changeSelectedIssue(
      `add the label "${label}" to`,
      (ref) => addIssueLabel(ref.project, ref.id, label),
      (issue) => ({ labels: [...(issue.labels || []), label] }),
      true,
    );
  };

  const handleRemoveLabel = (label: string) => {
    changeSelectedIssue(
      `remove the label "${label}" from`,
      (ref) => removeIssueLabel(ref.project, ref.id, label),
      (issue) => ({ labels: (issue.labels || []).filter((candidate) => candidate !== label) }),
    );
  };

  const handleUpdateDueDate = (dueDate: string | null) => {
    changeSelectedIssue(
      "change the due date of",
      (ref) => updateIssue(ref.project, ref.id, { due_at: dueDate }),
      () => ({ due_at: dueDate }),
    );
  };

  const handleLoadIssueGitDiff = useCallback(async (): Promise<void> => {
    if (!selectedIssue?.project) return;

    setIsLoadingIssueGitDiff(true);
    setIssueGitDiffError(null);

    try {
      const diff = await fetchIssueGitDiff(selectedIssue.project, selectedIssue.id);
      setIssueGitDiff(diff);
    } catch (error) {
      setIssueGitDiff(null);
      setIssueGitDiffError(error instanceof Error ? error.message : "Failed to fetch issue git diff");
    } finally {
      setIsLoadingIssueGitDiff(false);
    }
  }, [selectedIssue]);

  // Handle moving issue (board drag and drop, or a card's "Move to" menu)
  const handleMoveIssue = (issue: ISsue, status: IssueStatus) => {
    if (!issue.project) return;
    void changeStatus({ id: issue.id, project: issue.project }, status);
  };

  useEffect(() => {
    setIsDeleteConfirmationOpen(false);
    setIssueGitDiff(null);
    setIssueGitDiffError(null);
    setIsLoadingIssueGitDiff(false);
  }, [selectedIssue?.id, selectedIssue?.project]);

  // Keyboard shortcuts. The issue list handles its own navigation keys, and open dialogs handle Escape.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTextEntryTarget(event)) {
        // Allow Escape to blur inputs
        if (event.key === "Escape" && event.target instanceof HTMLElement) {
          event.target.blur();
        }
        return;
      }

      if (isShortcutBlocked(event)) {
        return;
      }

      if (event.key === "?" && !hasOpenLayer()) {
        event.preventDefault();
        setIsShortcutHelpOpen(true);
        return;
      }

      if (event.key === "/" && !hasOpenLayer()) {
        const searchInput = document.querySelector<HTMLInputElement>("[data-search-input]");
        if (searchInput) {
          event.preventDefault();
          searchInput.focus();
        }
        return;
      }

      if (selectedIssue) {
        // c = copy the open issue ID
        if (event.key === "c") {
          event.preventDefault();
          void copyIssueId(selectedIssue.id);
          return;
        }

        const status = STATUS_SHORTCUTS[event.key];
        if (status) {
          if (selectedIssue.project && selectedIssue.status !== status) {
            // A single key press is easy to make by accident, so these can be undone.
            void changeStatus({ id: selectedIssue.id, project: selectedIssue.project }, status, selectedIssue.status);
          }
          return;
        }

        // p = toggle pin
        if (event.key === "p") {
          handleTogglePin();
          return;
        }

        // d = request delete confirmation
        if (event.key === "d") {
          event.preventDefault();
          handleRequestDelete();
          return;
        }
      }

      // r = refresh
      if (event.key === "r") {
        event.preventDefault();
        void refreshAll();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedIssue, changeStatus, handleTogglePin, handleRequestDelete, refreshAll]);

  // A project list refresh keeps the current numbers on screen; only a missing all-project load blanks them.
  const hasAllIssues = loadedIssuesProject === null;
  const isDashboardLoading = (isLoadingProjects && projects.length === 0) || (isLoadingIssues && !hasAllIssues);
  // Never show one project's issues under another's name while the new ones are on their way.
  const isListLoading = isLoadingIssues || settledIssuesProject !== selectedProject;
  const listIssues = loadedIssuesProject === selectedProject ? issues : [];
  const parentTitle = selectedIssue?.parent
    ? issues.find((issue) => issue.id === selectedIssue.parent && issue.project === selectedIssue.project)?.title
    : undefined;

  const sidebarProps = {
    projects,
    selectedProject,
    isDashboardActive: view === "dashboard",
    onRefresh: handleRefreshProjects,
    onProjectsChanged: handleProjectsChanged,
    isLoading: isLoadingProjects,
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-void" data-testid="App">
      <ProjectSidebar
        {...sidebarProps}
        onSelectProject={showIssues}
        onShowDashboard={handleShowDashboard}
        onShowShortcuts={() => setIsShortcutHelpOpen(true)}
      />
      {/* Below the md breakpoint the sidebar is hidden; projects open in this sheet instead. */}
      <Sheet open={isNavigationOpen} onOpenChange={setIsNavigationOpen}>
        <SheetContent side="left" surface="deep" aria-label="Projects">
          <ProjectSidebar
            {...sidebarProps}
            layout="sheet"
            onSelectProject={handleSelectProjectFromSheet}
            onShowDashboard={handleShowDashboardFromSheet}
          />
        </SheetContent>
      </Sheet>
      {view === "dashboard" ? (
        <Dashboard
          projects={projects}
          issues={hasAllIssues ? issues : []}
          isLoading={isDashboardLoading}
          hasLoadError={!isDashboardLoading && !hasAllIssues}
          onSelectIssue={handleSelectIssue}
          onSelectProject={showIssues}
          onShowIssues={handleShowAllIssues}
          onProjectsChanged={handleProjectsChanged}
          onOpenNavigation={() => setIsNavigationOpen(true)}
        />
      ) : (
        <IssueList
          issues={listIssues}
          selectedProject={selectedProject}
          onSelectIssue={handleSelectIssue}
          onMoveIssue={handleMoveIssue}
          isLoading={isListLoading}
          onOpenNavigation={() => setIsNavigationOpen(true)}
          projects={projects}
          createChildRequest={createChildRequest}
          onCreateChildHandled={handleCreateChildHandled}
          filters={location.filters}
          onFiltersChange={handleFiltersChange}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          onIssueCreated={() => {
            void handleIssueCreated();
          }}
        />
      )}
      <IssueDetail
        issue={selectedIssue}
        open={!!selectedIssue}
        onClose={closeIssue}
        onUpdateStatus={handleUpdateStatus}
        onUpdatePriority={handleUpdatePriority}
        onUpdateField={handleUpdateField}
        onAddLabel={handleAddLabel}
        onRemoveLabel={handleRemoveLabel}
        onUpdateDueDate={handleUpdateDueDate}
        isDeleteConfirmationOpen={isDeleteConfirmationOpen}
        onRequestDelete={handleRequestDelete}
        onCancelDelete={handleCancelDelete}
        onConfirmDelete={handleConfirmDelete}
        onTogglePin={handleTogglePin}
        onSelectIssue={handleSelectLinkedIssue}
        onAddChild={handleAddChild}
        gitDiff={issueGitDiff}
        isLoadingGitDiff={isLoadingIssueGitDiff}
        gitDiffError={issueGitDiffError}
        onLoadGitDiff={handleLoadIssueGitDiff}
        parentTitle={parentTitle}
      />
      <ShortcutHelpDialog open={isShortcutHelpOpen} onOpenChange={setIsShortcutHelpOpen} />
      <Toaster />
    </div>
  );
}
