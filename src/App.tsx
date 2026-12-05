import type { JSX } from "react";
import { useState, useEffect, useCallback, useRef } from "react";
import type {
  AppView,
  IProject,
  ISsue,
  IssueGitDiff,
  IssueStatus,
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
import { Dashboard } from "./components/Dashboard";
import { ProjectSidebar } from "./components/ProjectSidebar";
import { IssueList } from "./components/IssueList";
import { IssueDetail } from "./components/IssueDetail";
import { Sheet, SheetContent } from "./components/ui/Sheet";
import "./index.css";

type EditableField = "title" | "description" | "notes";

interface ILoadProjectsOptions {
  /** Ask the server to bypass its project-list cache. */
  refresh?: boolean;
}

export function App(): JSX.Element {
  const [view, setView] = useState<AppView>("dashboard");
  const [issuesStatusFilter, setIssuesStatusFilter] = useState<StatusFilter>("all");
  const [issuesViewMode, setIssuesViewMode] = useState<ViewMode>("comfortable");
  const [projects, setProjects] = useState<IProject[]>([]);
  const [selectedProject, setSelectedProject] = useState<string | null>(null);
  const [issues, setIssues] = useState<ISsue[]>([]);
  /** Which project `issues` belongs to: null for all projects, undefined before the first load succeeds. */
  const [loadedIssuesProject, setLoadedIssuesProject] = useState<string | null | undefined>(undefined);
  const [selectedIssue, setSelectedIssue] = useState<ISsue | null>(null);
  const [isDeleteConfirmationOpen, setIsDeleteConfirmationOpen] = useState(false);
  const [focusedIssueIndex, setFocusedIssueIndex] = useState<number>(-1);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [isLoadingIssues, setIsLoadingIssues] = useState(true);
  const [issueGitDiff, setIssueGitDiff] = useState<IssueGitDiff | null>(null);
  const [isLoadingIssueGitDiff, setIsLoadingIssueGitDiff] = useState(false);
  const [issueGitDiffError, setIssueGitDiffError] = useState<string | null>(null);
  const [isNavigationOpen, setIsNavigationOpen] = useState(false);
  const [createChildRequest, setCreateChildRequest] = useState<ICreateChildRequest | null>(null);
  // Read by loads started from older closures, so they fetch what is on screen now.
  const selectedProjectRef = useRef(selectedProject);
  const latestIssuesRequestRef = useRef(0);

  // Load projects
  const loadProjects = useCallback(async (options: ILoadProjectsOptions = {}): Promise<IProject[]> => {
    setIsLoadingProjects(true);
    try {
      const data = await fetchProjects(options.refresh);
      setProjects(data);
      setSelectedProject((currentSelectedProject) => {
        if (!currentSelectedProject) {
          return currentSelectedProject;
        }

        return data.some((project) => project.name === currentSelectedProject) ? currentSelectedProject : null;
      });
      setSelectedIssue((currentSelectedIssue) => {
        if (!currentSelectedIssue?.project) {
          return currentSelectedIssue;
        }

        return data.some((project) => project.name === currentSelectedIssue.project) ? currentSelectedIssue : null;
      });
      return data;
    } catch (error) {
      console.error("Failed to load projects:", error);
      return [];
    } finally {
      setIsLoadingProjects(false);
    }
  }, []);

  // Load issues. Only the newest request is applied: a slower, older one may belong to another project.
  const loadIssues = useCallback(async (projectName: string | null = selectedProjectRef.current): Promise<void> => {
    const requestId = ++latestIssuesRequestRef.current;
    setIsLoadingIssues(true);
    try {
      const data = await fetchIssues({
        project: projectName || "__ALL__",
      });
      if (requestId === latestIssuesRequestRef.current) {
        setIssues(data);
        setLoadedIssuesProject(projectName);
      }
    } catch (error) {
      console.error("Failed to load issues:", error);
    } finally {
      if (requestId === latestIssuesRequestRef.current) {
        setIsLoadingIssues(false);
      }
    }
  }, []);

  // The sidebar's refresh button bypasses the server's 30 s project-list cache.
  // The dashboard summarizes issues too, so it reloads those with it.
  const handleRefreshProjects = useCallback((): void => {
    void loadProjects({ refresh: true }).then(() => (view === "dashboard" ? loadIssues() : undefined));
  }, [loadIssues, loadProjects, view]);

  const handleSelectProject = useCallback((project: string | null): void => {
    // Re-selecting the current project starts no load, so it must not enter the loading state.
    if (project !== selectedProjectRef.current) {
      selectedProjectRef.current = project;
      setIsLoadingIssues(true);
      setSelectedProject(project);
    }
  }, []);

  const showIssues = useCallback(
    (project: string | null, statusFilter: StatusFilter = "all"): void => {
      setIssuesStatusFilter(statusFilter);
      setFocusedIssueIndex(-1);
      setView("issues");
      handleSelectProject(project);
    },
    [handleSelectProject],
  );

  const handleShowDashboard = useCallback((): void => {
    setFocusedIssueIndex(-1);
    setView("dashboard");
    handleSelectProject(null);
  }, [handleSelectProject]);

  const handleShowAllIssues = useCallback(
    (statusFilter: StatusFilter): void => {
      showIssues(null, statusFilter);
    },
    [showIssues],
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

  // Initial load
  useEffect(() => {
    let isCancelled = false;

    async function loadInitialProjects(): Promise<void> {
      setIsLoadingProjects(true);

      try {
        const data = await fetchProjects();

        if (isCancelled) {
          return;
        }

        setProjects(data);
        setSelectedProject((currentSelectedProject) => {
          if (!currentSelectedProject) {
            return currentSelectedProject;
          }

          return data.some((project) => project.name === currentSelectedProject) ? currentSelectedProject : null;
        });
        setSelectedIssue((currentSelectedIssue) => {
          if (!currentSelectedIssue?.project) {
            return currentSelectedIssue;
          }

          return data.some((project) => project.name === currentSelectedIssue.project) ? currentSelectedIssue : null;
        });
      } catch (error) {
        if (!isCancelled) {
          console.error("Failed to load projects:", error);
        }
      } finally {
        if (!isCancelled) {
          setIsLoadingProjects(false);
        }
      }
    }

    void loadInitialProjects();

    return () => {
      isCancelled = true;
    };
  }, []);

  // Load issues when project changes
  useEffect(() => {
    selectedProjectRef.current = selectedProject;
    void loadIssues(selectedProject);
  }, [selectedProject, loadIssues]);

  const handleProjectsChanged = useCallback(async (): Promise<void> => {
    const nextProjects = await loadProjects();
    const nextSelectedProject =
      selectedProject && nextProjects.some((project) => project.name === selectedProject) ? selectedProject : null;

    await loadIssues(nextSelectedProject);
  }, [loadIssues, loadProjects, selectedProject]);

  // Handle issue selection
  const handleSelectIssue = useCallback(async (issue: ISsue) => {
    // Fetch full issue details with related data
    try {
      const fullIssue = await fetchIssue(issue.project!, issue.id, { includeRelated: true });
      setSelectedIssue({ ...fullIssue, project: issue.project });
    } catch (error) {
      console.error("Failed to load issue:", error);
      setSelectedIssue(issue);
    }
  }, []);

  const handleIssueCreated = useCallback(async () => {
    await Promise.all([loadIssues(), loadProjects()]);

    // A newly created child changes the open epic's progress and child list.
    if (!selectedIssue?.project) {
      return;
    }

    try {
      const fullIssue = await fetchIssue(selectedIssue.project, selectedIssue.id, { includeRelated: true });
      setSelectedIssue({ ...fullIssue, project: selectedIssue.project });
    } catch (error) {
      console.error("Failed to refresh issue after create:", error);
    }
  }, [loadIssues, loadProjects, selectedIssue]);

  // Handle selecting a linked issue (from dependencies)
  const handleSelectLinkedIssue = async (issueId: string) => {
    // Find the project for this issue
    const issueInList = issues.find((i) => i.id === issueId);
    const project = issueInList?.project || selectedProject;
    if (!project) return;

    try {
      const fullIssue = await fetchIssue(project, issueId, { includeRelated: true });
      setSelectedIssue({ ...fullIssue, project });
    } catch (error) {
      console.error("Failed to load linked issue:", error);
    }
  };

  // Handle status update
  const handleUpdateStatus = useCallback(
    async (status: IssueStatus) => {
      if (!selectedIssue?.project) return;
      try {
        await updateIssue(selectedIssue.project, selectedIssue.id, { status });
        setSelectedIssue((prev) => (prev ? { ...prev, status } : null));
        loadIssues();
        loadProjects();
      } catch (error) {
        console.error("Failed to update status:", error);
      }
    },
    [selectedIssue, loadIssues, loadProjects],
  );

  // Handle priority update
  const handleUpdatePriority = async (priority: number) => {
    if (!selectedIssue?.project) return;
    try {
      await updateIssue(selectedIssue.project, selectedIssue.id, { priority });
      setSelectedIssue((prev) => (prev ? { ...prev, priority } : null));
      loadIssues();
    } catch (error) {
      console.error("Failed to update priority:", error);
    }
  };

  // Handle field update (title, description, notes)
  const handleUpdateField = async (field: EditableField, value: string) => {
    if (!selectedIssue?.project) return;
    try {
      await updateIssue(selectedIssue.project, selectedIssue.id, { [field]: value });
      setSelectedIssue((prev) => (prev ? { ...prev, [field]: value } : null));
      if (field === "title") {
        loadIssues();
      }
    } catch (error) {
      console.error(`Failed to update ${field}:`, error);
    }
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
    try {
      await deleteIssue(selectedIssue.project, selectedIssue.id);
      setIsDeleteConfirmationOpen(false);
      setSelectedIssue(null);
      await Promise.all([loadIssues(), loadProjects()]);
    } catch (error) {
      console.error("Failed to delete issue:", error);
    }
  }, [selectedIssue, loadIssues, loadProjects]);

  // Handle pin toggle
  const handleTogglePin = useCallback(async () => {
    if (!selectedIssue?.project) return;
    try {
      await toggleIssuePin(selectedIssue.project, selectedIssue.id);
      setSelectedIssue((prev) => (prev ? { ...prev, pinned: prev.pinned ? 0 : 1 } : null));
      loadIssues();
    } catch (error) {
      console.error("Failed to toggle pin:", error);
    }
  }, [selectedIssue, loadIssues]);

  // Handle adding label
  const handleAddLabel = async (label: string) => {
    if (!selectedIssue?.project) return;
    try {
      await addIssueLabel(selectedIssue.project, selectedIssue.id, label);
      setSelectedIssue((prev) => (prev ? { ...prev, labels: [...(prev.labels || []), label] } : null));
      loadIssues();
    } catch (error) {
      console.error("Failed to add label:", error);
    }
  };

  // Handle removing label
  const handleRemoveLabel = async (label: string) => {
    if (!selectedIssue?.project) return;
    try {
      await removeIssueLabel(selectedIssue.project, selectedIssue.id, label);
      setSelectedIssue((prev) => (prev ? { ...prev, labels: (prev.labels || []).filter((l) => l !== label) } : null));
      loadIssues();
    } catch (error) {
      console.error("Failed to remove label:", error);
    }
  };

  // Handle due date update
  const handleUpdateDueDate = async (dueDate: string | null) => {
    if (!selectedIssue?.project) return;
    try {
      await updateIssue(selectedIssue.project, selectedIssue.id, { due_at: dueDate });
      setSelectedIssue((prev) => (prev ? { ...prev, due_at: dueDate } : null));
      loadIssues();
    } catch (error) {
      console.error("Failed to update due date:", error);
    }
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

  // Handle moving issue (Kanban drag and drop)
  const handleMoveIssue = async (issue: ISsue, newStatus: IssueStatus) => {
    if (!issue.project) return;
    try {
      await updateIssue(issue.project, issue.id, { status: newStatus });
      loadIssues();
      loadProjects();
    } catch (error) {
      console.error("Failed to move issue:", error);
    }
  };

  useEffect(() => {
    setIsDeleteConfirmationOpen(false);
    setIssueGitDiff(null);
    setIssueGitDiffError(null);
    setIsLoadingIssueGitDiff(false);
  }, [selectedIssue?.id, selectedIssue?.project]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip if typing in an input
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
        // Allow Escape to blur inputs
        if (e.key === "Escape") {
          target.blur();
        }
        return;
      }

      // Focus search on /
      if (e.key === "/" && !e.ctrlKey && !e.metaKey) {
        const searchInput = document.querySelector('input[placeholder="Search issues..."]') as HTMLInputElement;
        if (searchInput) {
          e.preventDefault();
          searchInput.focus();
        }
        return;
      }

      // Close delete confirmation/detail on Escape
      if (e.key === "Escape") {
        if (isDeleteConfirmationOpen) {
          setIsDeleteConfirmationOpen(false);
        } else if (selectedIssue) {
          setSelectedIssue(null);
        } else if (focusedIssueIndex >= 0) {
          setFocusedIssueIndex(-1);
        }
        return;
      }

      // The list shortcuts act on rows the dashboard does not show; arrows keep scrolling there.
      const hasIssueList = view === "issues";

      // Navigation: j = down, k = up
      if (hasIssueList && (e.key === "j" || e.key === "ArrowDown")) {
        e.preventDefault();
        setFocusedIssueIndex((prev) => Math.min(prev + 1, issues.length - 1));
        return;
      }

      if (hasIssueList && (e.key === "k" || e.key === "ArrowUp")) {
        e.preventDefault();
        setFocusedIssueIndex((prev) => Math.max(prev - 1, 0));
        return;
      }

      // Open issue with Enter or o
      if (hasIssueList && (e.key === "Enter" || e.key === "o") && focusedIssueIndex >= 0 && !selectedIssue) {
        e.preventDefault();
        const issue = issues[focusedIssueIndex];
        if (issue) {
          handleSelectIssue(issue);
        }
        return;
      }

      // Quick status changes when detail panel is open
      if (selectedIssue) {
        // 1 = open, 2 = in_progress, 3 = closed, 4 = blocked, 5 = deferred
        if (e.key === "1") {
          handleUpdateStatus("open");
          return;
        }
        if (e.key === "2") {
          handleUpdateStatus("in_progress");
          return;
        }
        if (e.key === "3") {
          handleUpdateStatus("closed");
          return;
        }
        if (e.key === "4") {
          handleUpdateStatus("blocked");
          return;
        }
        if (e.key === "5") {
          handleUpdateStatus("deferred");
          return;
        }

        // p = toggle pin
        if (e.key === "p") {
          handleTogglePin();
          return;
        }

        // d = request delete confirmation
        if (e.key === "d") {
          e.preventDefault();
          handleRequestDelete();
          return;
        }
      }

      // r = refresh
      if (e.key === "r") {
        e.preventDefault();
        loadIssues();
        loadProjects();
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    issues,
    focusedIssueIndex,
    selectedIssue,
    handleSelectIssue,
    handleUpdateStatus,
    handleTogglePin,
    handleRequestDelete,
    isDeleteConfirmationOpen,
    loadIssues,
    loadProjects,
    view,
  ]);

  // A project list refresh keeps the current numbers on screen; only a missing all-project load blanks them.
  const hasAllIssues = loadedIssuesProject === null;
  const isDashboardLoading =
    (isLoadingProjects && projects.length === 0) || (isLoadingIssues && !hasAllIssues);

  return (
    <div className="flex h-dvh overflow-hidden bg-void" data-testid="App">
      <ProjectSidebar
        projects={projects}
        selectedProject={selectedProject}
        onSelectProject={showIssues}
        isDashboardActive={view === "dashboard"}
        onShowDashboard={handleShowDashboard}
        onRefresh={handleRefreshProjects}
        onProjectsChanged={handleProjectsChanged}
        isLoading={isLoadingProjects}
      />
      {/* Below the md breakpoint the sidebar is hidden; projects open in this sheet instead. */}
      <Sheet open={isNavigationOpen} onOpenChange={setIsNavigationOpen}>
        <SheetContent side="left" surface="deep" aria-label="Projects">
          <ProjectSidebar
            layout="sheet"
            projects={projects}
            selectedProject={selectedProject}
            onSelectProject={handleSelectProjectFromSheet}
            isDashboardActive={view === "dashboard"}
            onShowDashboard={handleShowDashboardFromSheet}
            onRefresh={handleRefreshProjects}
            onProjectsChanged={handleProjectsChanged}
            isLoading={isLoadingProjects}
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
          issues={issues}
          selectedProject={selectedProject}
          onSelectIssue={handleSelectIssue}
          onMoveIssue={handleMoveIssue}
          isLoading={isLoadingIssues}
          onOpenNavigation={() => setIsNavigationOpen(true)}
          focusedIndex={focusedIssueIndex}
          projects={projects}
          createChildRequest={createChildRequest}
          onCreateChildHandled={handleCreateChildHandled}
          initialStatusFilter={issuesStatusFilter}
          initialViewMode={issuesViewMode}
          onViewModeChange={setIssuesViewMode}
          onIssueCreated={() => {
            void handleIssueCreated();
          }}
        />
      )}
      <IssueDetail
        issue={selectedIssue}
        open={!!selectedIssue}
        onClose={() => setSelectedIssue(null)}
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
      />
    </div>
  );
}

// export default App;
