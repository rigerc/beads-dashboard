import { useState, useMemo, type JSX } from "react";
import {
  List,
  LayoutList,
  Filter,
  Columns3,
  Circle,
  Clock,
  CheckCircle2,
  Ban,
  PauseCircle,
  Menu,
  Tag,
  X,
} from "lucide-react";
import type {
  ICreateChildRequest,
  IEpicProgress,
  ISsue,
  ViewMode,
  StatusFilter,
  IssueStatus,
  IProject,
} from "../types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Icon,
  KanbanColumnPanel,
  KanbanIssueCard,
  Panel,
  Pill,
  PriorityBar,
  SearchInput,
  Stack,
  StatusCount,
  Text,
} from "@/components/ui/appPrimitives";
import { IssueRow } from "./IssueRow";
import { ScrollArea } from "@/components/ui/ScrollArea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  DropdownMenuPositioner,
} from "@/components/ui/DropdownMenu";
import { CreateIssueDialog } from "./CreateIssueDialog";

type KanbanColumn = {
  status: IssueStatus;
  label: string;
  icon: typeof Circle;
  tone: IssueStatus;
};

const KANBAN_COLUMNS: KanbanColumn[] = [
  { status: "open", label: "Open", icon: Circle, tone: "open" },
  {
    status: "in_progress",
    label: "In Progress",
    icon: Clock,
    tone: "in_progress",
  },
  { status: "blocked", label: "Blocked", icon: Ban, tone: "blocked" },
  { status: "deferred", label: "Deferred", icon: PauseCircle, tone: "deferred" },
  { status: "closed", label: "Closed", icon: CheckCircle2, tone: "closed" },
];

const STATUS_FILTERS: StatusFilter[] = ["all", "open", "in_progress", "ready", "blocked", "overdue", "epics", "closed"];

const STATUS_DROPDOWN_FILTERS: StatusFilter[] = ["all", "open", "in_progress", "closed"];

type StatusLabelKey = StatusFilter | IssueStatus;

const STATUS_LABELS: Record<StatusLabelKey, string> = {
  all: "All",
  open: "Open",
  in_progress: "In Progress",
  blocked: "Blocked",
  deferred: "Deferred",
  ready: "Ready",
  overdue: "Overdue",
  epics: "Epics",
  closed: "Closed",
};

type StatusFilterButtonTone = "default" | "accent" | "progress" | "ready" | "overdue" | "blocked";
type SectionLabelVariant =
  | "sectionLabelOpen"
  | "sectionLabelProgress"
  | "sectionLabelBlocked"
  | "sectionLabelDeferred"
  | "sectionLabelClosed";

interface IStatusFilterCountProps {
  status: StatusFilter;
  count: number;
}

interface IIssueSectionProps {
  status: IssueStatus;
  issues: ISsue[];
  viewMode: ViewMode;
  focusedIssueId?: string;
  onSelectIssue: (issue: ISsue) => void;
}

interface IStatusFilterCountProps {
  status: StatusFilter;
  count: number;
}

function getStatusFilterButtonTone(status: StatusFilter): StatusFilterButtonTone {
  if (status === "all" || status === "open" || status === "epics") {
    return "accent";
  }

  if (status === "in_progress") {
    return "progress";
  }

  if (status === "ready" || status === "overdue" || status === "blocked") {
    return status;
  }

  return "default";
}

function StatusFilterCount({ status, count }: IStatusFilterCountProps): JSX.Element {
  if (status === "all" || status === "epics") {
    return <Text variant="monoMuted">{count}</Text>;
  }

  return <StatusCount status={status} count={count} />;
}

function sectionLabelVariant(status: IssueStatus): SectionLabelVariant {
  if (status === "open") {
    return "sectionLabelOpen";
  }

  if (status === "in_progress") {
    return "sectionLabelProgress";
  }

  if (status === "blocked") {
    return "sectionLabelBlocked";
  }

  if (status === "deferred") {
    return "sectionLabelDeferred";
  }

  return "sectionLabelClosed";
}

function IssueSection({
  status,
  issues,
  viewMode,
  focusedIssueId,
  onSelectIssue,
}: IIssueSectionProps): JSX.Element | null {
  if (issues.length === 0) {
    return null;
  }

  return (
    <Stack>
      <Panel variant="issueSectionHeader">
        <Text variant={sectionLabelVariant(status)}>{STATUS_LABELS[status]}</Text>
        <Text variant="monoMuted"> {issues.length}</Text>
      </Panel>
      {issues.map((issue) => (
        <IssueRow
          key={issue.id}
          issue={issue}
          viewMode={viewMode}
          onClick={() => onSelectIssue(issue)}
          isFocused={focusedIssueId === issue.id}
        />
      ))}
    </Stack>
  );
}

interface IEpicGroupProps {
  epic: ISsue;
  childIssues: ISsue[];
  viewMode: ViewMode;
  focusedIssueId?: string;
  progress?: IEpicProgress;
  onSelectIssue: (issue: ISsue) => void;
}

function EpicGroup({
  epic,
  childIssues,
  viewMode,
  focusedIssueId,
  progress,
  onSelectIssue,
}: IEpicGroupProps): JSX.Element {
  return (
    <Stack>
      <IssueRow
        issue={epic}
        viewMode={viewMode}
        onClick={() => onSelectIssue(epic)}
        isFocused={focusedIssueId === epic.id}
        epicProgress={progress}
      />
      {childIssues.length > 0 && (
        <div className="ml-3 border-l border-border/60">
          {childIssues.map((child) => (
            <IssueRow
              key={child.id}
              issue={child}
              viewMode={viewMode}
              onClick={() => onSelectIssue(child)}
              isFocused={focusedIssueId === child.id}
            />
          ))}
        </div>
      )}
    </Stack>
  );
}

interface ISsueListProps {
  issues: ISsue[];
  selectedProject: string | null;
  onSelectIssue: (issue: ISsue) => void;
  onMoveIssue?: (issue: ISsue, newStatus: IssueStatus) => void;
  isLoading?: boolean;
  focusedIndex?: number;
  projects?: IProject[];
  onIssueCreated?: () => void;
  createChildRequest?: ICreateChildRequest | null;
  onCreateChildHandled?: () => void;
  /** Opens the project navigation sheet; its button only shows below the md breakpoint. */
  onOpenNavigation?: () => void;
}

export function IssueList({
  issues,
  selectedProject,
  onSelectIssue,
  onMoveIssue,
  isLoading,
  focusedIndex = -1,
  projects = [],
  onIssueCreated,
  createChildRequest,
  onCreateChildHandled,
  onOpenNavigation,
}: ISsueListProps): JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>("comfortable");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [labelFilters, setLabelFilters] = useState<string[]>([]);
  const [draggedIssue, setDraggedIssue] = useState<ISsue | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<IssueStatus | null>(null);

  // Extract unique labels from all issues
  const allLabels = useMemo(() => {
    const labelSet = new Set<string>();
    issues.forEach((issue) => {
      if (issue.labels) {
        issue.labels.forEach((label) => labelSet.add(label));
      }
    });
    return Array.from(labelSet).sort();
  }, [issues]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, ISsue[]>();
    issues.forEach((issue) => {
      const parentId = issue.parent;
      if (!parentId) {
        return;
      }

      const siblings = map.get(parentId) ?? [];
      siblings.push(issue);
      map.set(parentId, siblings);
    });
    return map;
  }, [issues]);

  const epicProgressById = useMemo(() => {
    const map = new Map<string, IEpicProgress>();
    issues.forEach((issue) => {
      if (issue.issue_type !== "epic") {
        return;
      }

      const epicChildren = childrenByParent.get(issue.id) ?? [];
      if (epicChildren.length === 0) {
        return;
      }

      map.set(issue.id, {
        closed: epicChildren.filter((child) => child.status === "closed").length,
        total: epicChildren.length,
      });
    });
    return map;
  }, [childrenByParent, issues]);

  const toggleLabelFilter = (label: string) => {
    setLabelFilters((prev) => (prev.includes(label) ? prev.filter((l) => l !== label) : [...prev, label]));
  };

  const clearLabelFilters = () => setLabelFilters([]);

  // Helper to check if issue is overdue
  const isOverdue = (issue: ISsue) => {
    if (!issue.due_at || issue.status === "closed") return false;
    return new Date(issue.due_at) < new Date();
  };

  const matchesIssueFilters = (issue: ISsue, applyStatusFilter: boolean): boolean => {
    if (applyStatusFilter) {
      if (statusFilter === "epics") {
        if (issue.issue_type !== "epic") return false;
      } else if (statusFilter === "ready") {
        // Epics are containers, not actionable work.
        if (issue.issue_type === "epic" || !issue.isReady) return false;
      } else if (statusFilter === "overdue") {
        if (!isOverdue(issue)) return false;
      } else if (statusFilter === "blocked") {
        if (issue.issue_type === "epic" || issue.status !== "blocked") return false;
      } else if (statusFilter !== "all" && issue.status !== statusFilter) {
        return false;
      }
    }

    // Label filter - issue must have ALL selected labels
    if (labelFilters.length > 0) {
      if (!issue.labels) return false;
      const issueLabels = new Set(issue.labels);
      if (!labelFilters.every((label) => issueLabels.has(label))) return false;
    }

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      return (
        issue.title.toLowerCase().includes(query) ||
        issue.id.toLowerCase().includes(query) ||
        issue.description?.toLowerCase().includes(query)
      );
    }
    return true;
  };

  const filteredIssues = issues.filter((issue) => matchesIssueFilters(issue, true));

  const epicGroups = filteredIssues
    .filter((issue) => issue.issue_type === "epic")
    .map((epic) => ({
      epic,
      children: (childrenByParent.get(epic.id) ?? []).filter((child) => matchesIssueFilters(child, false)),
    }));

  // Children are shown under their epic; keep them out of the standalone status sections.
  const displayedEpicIds = new Set(epicGroups.map((group) => group.epic.id));
  const standaloneIssues = filteredIssues.filter(
    (issue) => issue.issue_type !== "epic" && (!issue.parent || !displayedEpicIds.has(issue.parent)),
  );

  // Group by status
  const openIssues = standaloneIssues.filter((i) => i.status === "open");
  const inProgressIssues = standaloneIssues.filter((i) => i.status === "in_progress");
  const blockedIssues = standaloneIssues.filter((i) => i.status === "blocked");
  const deferredIssues = standaloneIssues.filter((i) => i.status === "deferred");
  const closedIssues = standaloneIssues.filter((i) => i.status === "closed");

  const statusCounts: Record<StatusFilter, number> = {
    all: issues.length,
    open: issues.filter((i) => i.status === "open").length,
    in_progress: issues.filter((i) => i.status === "in_progress").length,
    blocked: issues.filter((i) => i.status === "blocked" && i.issue_type !== "epic").length,
    ready: issues.filter((i) => i.isReady && i.issue_type !== "epic").length,
    overdue: issues.filter((i) => isOverdue(i)).length,
    epics: issues.filter((i) => i.issue_type === "epic").length,
    closed: issues.filter((i) => i.status === "closed").length,
  };

  const focusedIssueId = focusedIndex >= 0 ? issues[focusedIndex]?.id : undefined;

  // Get issues for a kanban column
  const getColumnIssues = (status: IssueStatus) => {
    return filteredIssues.filter((i) => i.status === status);
  };

  return (
    <Stack variant="page" testId="IssueList">
      {/* Header */}
      <Stack as="header" variant="issueListHeader">
        <Stack variant="issueListHeaderContent">
          <Stack variant="rowWide">
            {/* Title */}
            <Stack variant="issueListTitle">
              {onOpenNavigation && (
                <Stack variant="mobileOnly">
                  <Button onClick={onOpenNavigation} variant="toolbar" size="toolbar" aria-label="Open projects">
                    <Icon icon={Menu} tone="secondary" />
                  </Button>
                </Stack>
              )}
              <Stack variant="navTextBlock">
                <Text as="h1" variant="title" wrap="truncate">
                  {selectedProject || "All Projects"}
                </Text>
                <Text as="p" variant="monoMuted">
                  {filteredIssues.length} issues
                </Text>
              </Stack>
            </Stack>

            {/* Actions (wrap below the title on phones, search on its own line) */}
            <Stack variant="issueListActions">
              {/* Search */}
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search issues..."
                shortcutHint="/"
              />

              {/* Filter Dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger variant="outline" size="default" tone="accent">
                  <Icon icon={Filter} dataIcon="inline-start" />
                  {STATUS_LABELS[statusFilter]}
                </DropdownMenuTrigger>
                <DropdownMenuPositioner align="end">
                  <DropdownMenuContent width="narrow">
                    {STATUS_DROPDOWN_FILTERS.map((status) => (
                      <DropdownMenuItem
                        key={status}
                        selected={statusFilter === status}
                        onClick={() => setStatusFilter(status)}
                      >
                        {STATUS_LABELS[status]}
                        <DropdownMenuShortcut>{statusCounts[status]}</DropdownMenuShortcut>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenuPositioner>
              </DropdownMenu>

              {/* View Toggle */}
              <Stack variant="viewToggle">
                <Button
                  onClick={() => setViewMode("compact")}
                  variant="segment"
                  size="sm"
                  isActive={viewMode === "compact"}
                  title="Compact view"
                >
                  <Icon icon={List} dataIcon="inline-start" />
                </Button>
                <Button
                  onClick={() => setViewMode("comfortable")}
                  variant="segment"
                  size="sm"
                  isActive={viewMode === "comfortable"}
                  title="Comfortable view"
                >
                  <Icon icon={LayoutList} dataIcon="inline-start" />
                </Button>
                <Button
                  onClick={() => setViewMode("kanban")}
                  variant="segment"
                  size="sm"
                  isActive={viewMode === "kanban"}
                  title="Kanban view"
                >
                  <Icon icon={Columns3} dataIcon="inline-start" />
                </Button>
              </Stack>

              {/* Create Issue */}
              {projects.length > 0 && onIssueCreated && (
                <CreateIssueDialog
                  key={selectedProject ?? "__ALL__"}
                  project={selectedProject}
                  projects={projects}
                  onCreated={onIssueCreated}
                  parentIssueId={createChildRequest?.parentId}
                  parentProject={createChildRequest?.project}
                  defaultOpen={Boolean(createChildRequest)}
                  onClosed={onCreateChildHandled}
                />
              )}
            </Stack>
          </Stack>
        </Stack>

        {/* Status Tabs */}
        <Stack variant="statusTabs">
          {STATUS_FILTERS.map((status) => (
            <Button
              key={status}
              onClick={() => setStatusFilter(status)}
              variant="tab"
              size="tab"
              tone={getStatusFilterButtonTone(status)}
              isActive={statusFilter === status}
            >
              {STATUS_LABELS[status]}
              <StatusFilterCount status={status} count={statusCounts[status]} />
            </Button>
          ))}
        </Stack>

        {/* Label Filters */}
        {allLabels.length > 0 && (
          <Stack variant="labelFilterBar">
            <Icon icon={Tag} size="xs" tone="muted" />
            <Stack variant="labelFilterItems">
              {allLabels.map((label) => (
                <Badge
                  key={label}
                  isAction
                  state={labelFilters.includes(label) ? "filterActive" : "filter"}
                  aria-pressed={labelFilters.includes(label)}
                  onClick={() => toggleLabelFilter(label)}
                >
                  {label}
                </Badge>
              ))}
            </Stack>
            {labelFilters.length > 0 && (
              <Button onClick={clearLabelFilters} variant="inline" size="xs">
                <Icon icon={X} size="xs" dataIcon="inline-start" />
                Clear
              </Button>
            )}
          </Stack>
        )}
      </Stack>

      {/* Issue List / Kanban */}
      {viewMode === "kanban" ? (
        <Stack variant="kanbanViewport">
          <Stack variant="kanbanBoard">
            {KANBAN_COLUMNS.map((column) => {
              const columnIssues = getColumnIssues(column.status);
              const ColumnIcon = column.icon;
              const isDropTarget = dragOverColumn === column.status && draggedIssue?.status !== column.status;
              return (
                <KanbanColumnPanel
                  key={column.status}
                  isDropTarget={isDropTarget}
                  onDragOver={(e) => {
                    if (onMoveIssue) {
                      e.preventDefault();
                      setDragOverColumn(column.status);
                    }
                  }}
                  onDragLeave={() => setDragOverColumn(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverColumn(null);
                    if (draggedIssue && onMoveIssue && draggedIssue.status !== column.status) {
                      onMoveIssue(draggedIssue, column.status);
                    }
                    setDraggedIssue(null);
                  }}
                >
                  {/* Column Header */}
                  <Stack variant="kanbanColumnHeader">
                    <Icon icon={ColumnIcon} tone={column.tone} />
                    <Text variant="navTitleStrong">{column.label}</Text>
                    <Text variant="kanbanCount">{columnIssues.length}</Text>
                  </Stack>
                  {/* Column Content */}
                  <ScrollArea layout="fill">
                    <Stack variant="kanbanColumnContent">
                      {columnIssues.map((issue) => (
                        <KanbanIssueCard
                          key={issue.id}
                          draggable={!!onMoveIssue}
                          isMovable={!!onMoveIssue}
                          isDragging={draggedIssue?.id === issue.id}
                          onDragStart={() => {
                            setDraggedIssue(issue);
                          }}
                          onDragEnd={() => {
                            setDraggedIssue(null);
                            setDragOverColumn(null);
                          }}
                          onClick={() => onSelectIssue(issue)}
                        >
                          <Stack variant="kanbanCardContent">
                            <Stack variant="priorityFull">
                              <PriorityBar priority={issue.priority} fullHeight />
                            </Stack>
                            <Stack variant="kanbanCardBody">
                              <Text as="div" variant="monoMuted" wrap="truncate" title={issue.id}>
                                {issue.id}
                              </Text>
                              <Text as="div" variant="kanbanTitle">
                                {issue.title}
                              </Text>
                              {issue.issue_type === "epic" && (
                                <Stack variant="kanbanProject">
                                  <Pill variant="compact">Epic</Pill>
                                </Stack>
                              )}
                              {issue.project && (
                                <Stack variant="kanbanProject">
                                  <Pill variant="compact">{issue.project}</Pill>
                                </Stack>
                              )}
                            </Stack>
                          </Stack>
                        </KanbanIssueCard>
                      ))}
                      {columnIssues.length === 0 && (
                        <Text as="div" variant={isDropTarget ? "kanbanDropHint" : "kanbanEmpty"}>
                          {isDropTarget ? "Drop here" : "No issues"}
                        </Text>
                      )}
                    </Stack>
                  </ScrollArea>
                </KanbanColumnPanel>
              );
            })}
          </Stack>
        </Stack>
      ) : (
        <ScrollArea layout="fill" axis="vertical">
          {isLoading ? (
            <Stack variant="loadingState">
              <Text variant="muted">Loading issues...</Text>
            </Stack>
          ) : filteredIssues.length === 0 ? (
            <Stack variant="emptyState">
              <Panel variant="emptyIcon">
                <Icon icon={List} size="xl" tone="muted" />
              </Panel>
              <Text as="div" variant="body">
                No issues found
              </Text>
              <Text as="div" variant="muted">
                {searchQuery ? "Try a different search term" : "Create your first issue to get started"}
              </Text>
            </Stack>
          ) : statusFilter === "all" || statusFilter === "epics" ? (
            <Stack>
              {epicGroups.length > 0 && (
                <Stack>
                  <Panel variant="issueSectionHeader">
                    <Text variant="sectionLabel">Epics</Text>
                    <Text variant="monoMuted"> {epicGroups.length}</Text>
                  </Panel>
                  {epicGroups.map((group) => (
                    <EpicGroup
                      key={group.epic.id}
                      epic={group.epic}
                      childIssues={group.children}
                      viewMode={viewMode}
                      focusedIssueId={focusedIssueId}
                      progress={epicProgressById.get(group.epic.id)}
                      onSelectIssue={onSelectIssue}
                    />
                  ))}
                </Stack>
              )}
              {statusFilter === "all" && (
                <>
                  <IssueSection
                    status="in_progress"
                    issues={inProgressIssues}
                    viewMode={viewMode}
                    focusedIssueId={focusedIssueId}
                    onSelectIssue={onSelectIssue}
                  />
                  <IssueSection
                    status="blocked"
                    issues={blockedIssues}
                    viewMode={viewMode}
                    focusedIssueId={focusedIssueId}
                    onSelectIssue={onSelectIssue}
                  />
                  <IssueSection
                    status="open"
                    issues={openIssues}
                    viewMode={viewMode}
                    focusedIssueId={focusedIssueId}
                    onSelectIssue={onSelectIssue}
                  />
                  <IssueSection
                    status="deferred"
                    issues={deferredIssues}
                    viewMode={viewMode}
                    focusedIssueId={focusedIssueId}
                    onSelectIssue={onSelectIssue}
                  />
                  <IssueSection
                    status="closed"
                    issues={closedIssues}
                    viewMode={viewMode}
                    focusedIssueId={focusedIssueId}
                    onSelectIssue={onSelectIssue}
                  />
                </>
              )}
            </Stack>
          ) : (
            <Stack>
              {filteredIssues.map((issue) => (
                <IssueRow
                  key={issue.id}
                  issue={issue}
                  viewMode={viewMode}
                  onClick={() => onSelectIssue(issue)}
                  isFocused={focusedIssueId === issue.id}
                  epicProgress={epicProgressById.get(issue.id)}
                />
              ))}
            </Stack>
          )}
        </ScrollArea>
      )}
    </Stack>
  );
}
