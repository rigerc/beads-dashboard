import { useCallback, useMemo, useState, type JSX } from "react";
import { List, LayoutList, Columns3, Menu, Shapes, Tag, X } from "lucide-react";
import type {
  ICreateChildRequest,
  IEpicProgress,
  IIssueListFilters,
  ISsue,
  ViewMode,
  StatusFilter,
  IssueStatus,
  IProject,
} from "../types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon, Panel, SearchInput, Stack, StatusCount, Text } from "@/components/ui/appPrimitives";
import { ScrollArea } from "@/components/ui/ScrollArea";
import { useIssueListNavigation } from "@/hooks/useIssueListNavigation";
import { useStoredValue } from "@/hooks/useStoredValue";
import { matchesStatusFilter } from "@/lib/issueFilters";
import {
  buildIssueListModel,
  DEFAULT_ISSUE_FILTERS,
  getIssueKey,
  KANBAN_STATUSES,
  STATUS_FILTERS,
  type IEpicGroup,
} from "@/lib/issueListView";
import { IssueRow } from "./IssueRow";
import { IssueFilterMenu } from "./IssueFilterMenu";
import { IssueSortMenu } from "./IssueSortMenu";
import { KanbanBoard, type MoveIssueHandler } from "./KanbanBoard";
import { CreateIssueDialog } from "./CreateIssueDialog";

const COLLAPSED_COLUMNS_KEY = "kanbanCollapsedColumns";

const STATUS_LABELS: Record<StatusFilter, string> = {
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

const VIEW_MODE_OPTIONS: IViewModeOption[] = [
  { mode: "compact", label: "Compact view", icon: List },
  { mode: "comfortable", label: "Comfortable view", icon: LayoutList },
  { mode: "kanban", label: "Kanban view", icon: Columns3 },
];

interface IViewModeOption {
  mode: ViewMode;
  label: string;
  icon: typeof List;
}

type StatusFilterButtonTone = "default" | "accent" | "progress" | "ready" | "overdue" | "blocked";
type SectionLabelVariant =
  | "sectionLabelOpen"
  | "sectionLabelProgress"
  | "sectionLabelBlocked"
  | "sectionLabelDeferred"
  | "sectionLabelClosed";

const SECTION_LABEL_VARIANTS: Record<IssueStatus, SectionLabelVariant> = {
  open: "sectionLabelOpen",
  in_progress: "sectionLabelProgress",
  blocked: "sectionLabelBlocked",
  deferred: "sectionLabelDeferred",
  closed: "sectionLabelClosed",
};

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

function parseCollapsedColumns(stored: string | null): IssueStatus[] {
  try {
    const parsed: unknown = JSON.parse(stored ?? "[]");
    return Array.isArray(parsed) ? KANBAN_STATUSES.filter((status) => parsed.includes(status)) : [];
  } catch {
    return [];
  }
}

type SelectListIssueHandler = (issue: ISsue) => void;

interface IIssueRowsProps {
  issues: ISsue[];
  viewMode: ViewMode;
  focusedKey: string | null;
  showProject: boolean;
  epicProgressById: Map<string, IEpicProgress>;
  onSelectIssue: SelectListIssueHandler;
}

function IssueRows({
  issues,
  viewMode,
  focusedKey,
  showProject,
  epicProgressById,
  onSelectIssue,
}: IIssueRowsProps): JSX.Element {
  return (
    <>
      {issues.map((issue) => (
        <IssueRow
          key={getIssueKey(issue)}
          issue={issue}
          viewMode={viewMode}
          showProject={showProject}
          onClick={() => onSelectIssue(issue)}
          isFocused={focusedKey === getIssueKey(issue)}
          epicProgress={epicProgressById.get(getIssueKey(issue))}
        />
      ))}
    </>
  );
}

interface IEpicGroupRowsProps extends Omit<IIssueRowsProps, "issues"> {
  group: IEpicGroup;
}

function EpicGroupRows({ group, ...rowProps }: IEpicGroupRowsProps): JSX.Element {
  return (
    <Stack>
      <IssueRows {...rowProps} issues={[group.epic]} />
      {group.children.length > 0 && (
        <div className="ml-3 border-l border-border/60">
          <IssueRows {...rowProps} issues={group.children} />
        </div>
      )}
    </Stack>
  );
}

export type IssueFiltersChangeHandler = (filters: IIssueListFilters) => void;
export type ViewModeChangeHandler = (viewMode: ViewMode) => void;

interface ISsueListProps {
  issues: ISsue[];
  selectedProject: string | null;
  onSelectIssue: SelectListIssueHandler;
  onMoveIssue?: MoveIssueHandler;
  isLoading?: boolean;
  projects?: IProject[];
  onIssueCreated?: () => void;
  createChildRequest?: ICreateChildRequest | null;
  onCreateChildHandled?: () => void;
  /** Opens the project navigation sheet; its button only shows below the md breakpoint. */
  onOpenNavigation?: () => void;
  /** Controlled filters; the list keeps its own when omitted. */
  filters?: IIssueListFilters;
  onFiltersChange?: IssueFiltersChangeHandler;
  /** Controlled layout; the list keeps its own, starting compact, when omitted. */
  viewMode?: ViewMode;
  onViewModeChange?: ViewModeChangeHandler;
}

export function IssueList({
  issues,
  selectedProject,
  onSelectIssue,
  onMoveIssue,
  isLoading,
  projects = [],
  onIssueCreated,
  createChildRequest,
  onCreateChildHandled,
  onOpenNavigation,
  filters: controlledFilters,
  onFiltersChange,
  viewMode: controlledViewMode,
  onViewModeChange,
}: ISsueListProps): JSX.Element {
  const [ownFilters, setOwnFilters] = useState(DEFAULT_ISSUE_FILTERS);
  const [ownViewMode, setOwnViewMode] = useState<ViewMode>("compact");
  const [collapsedColumns, setCollapsedColumns] = useStoredValue(COLLAPSED_COLUMNS_KEY, parseCollapsedColumns);
  const filters = controlledFilters ?? ownFilters;
  const viewMode = controlledViewMode ?? ownViewMode;

  const updateFilters = (patch: Partial<IIssueListFilters>) => {
    const nextFilters = { ...filters, ...patch };
    setOwnFilters(nextFilters);
    onFiltersChange?.(nextFilters);
  };

  const selectViewMode = (nextViewMode: ViewMode) => {
    setOwnViewMode(nextViewMode);
    onViewModeChange?.(nextViewMode);
  };

  const toggleColumn = (status: IssueStatus) => {
    setCollapsedColumns(
      collapsedColumns.includes(status)
        ? collapsedColumns.filter((candidate) => candidate !== status)
        : [...collapsedColumns, status],
    );
  };

  const allLabels = useMemo(() => Array.from(new Set(issues.flatMap((issue) => issue.labels ?? []))), [issues]);
  const allTypes = useMemo(() => Array.from(new Set(issues.map((issue) => issue.issue_type))), [issues]);
  const model = useMemo(
    () => buildIssueListModel({ issues, filters, viewMode, collapsedColumns }),
    [issues, filters, viewMode, collapsedColumns],
  );
  const statusCounts = useMemo(
    () =>
      new Map(
        STATUS_FILTERS.map((status) => [status, issues.filter((issue) => matchesStatusFilter(issue, status)).length]),
      ),
    [issues],
  );

  const orderedIssues = useMemo(() => (isLoading ? [] : model.ordered), [isLoading, model]);
  const openIssue = useCallback((issue: ISsue) => onSelectIssue(issue), [onSelectIssue]);
  const { focusedKey, containerRef } = useIssueListNavigation(orderedIssues, openIssue);

  const showProject = selectedProject === null;
  const rowProps = {
    viewMode,
    focusedKey,
    showProject,
    epicProgressById: model.epicProgressById,
    onSelectIssue,
  };
  const activeSelections = filters.labels.length + filters.types.length;
  const isNarrowed = activeSelections > 0 || filters.search !== "" || filters.status !== "all";

  function renderListBody(): JSX.Element {
    if (model.filtered.length === 0) {
      return (
        <Stack variant="emptyState">
          <Panel variant="emptyIcon">
            <Icon icon={List} size="xl" tone="muted" />
          </Panel>
          <Text as="div" variant="body">
            No issues found
          </Text>
          <Text as="div" variant="muted">
            {isNarrowed ? "Nothing matches the current filters" : "Create your first issue to get started"}
          </Text>
          {isNarrowed && (
            <Button
              onClick={() => updateFilters({ status: "all", search: "", labels: [], types: [] })}
              variant="inline"
              size="xs"
            >
              Clear filters
            </Button>
          )}
        </Stack>
      );
    }

    if (filters.status !== "all" && filters.status !== "epics") {
      return <IssueRows {...rowProps} issues={model.rows} />;
    }

    return (
      <Stack>
        {model.epicGroups.length > 0 && (
          <Stack>
            <Panel variant="issueSectionHeader">
              <Text variant="sectionLabel">Epics</Text>
              <Text variant="monoMuted"> {model.epicGroups.length}</Text>
            </Panel>
            {model.epicGroups.map((group) => (
              <EpicGroupRows key={getIssueKey(group.epic)} {...rowProps} group={group} />
            ))}
          </Stack>
        )}
        {model.sections.map((section) => (
          <Stack key={section.status}>
            <Panel variant="issueSectionHeader">
              <Text variant={SECTION_LABEL_VARIANTS[section.status]}>{STATUS_LABELS[section.status]}</Text>
              <Text variant="monoMuted"> {section.issues.length}</Text>
            </Panel>
            <IssueRows {...rowProps} issues={section.issues} />
          </Stack>
        ))}
      </Stack>
    );
  }

  function renderContent(): JSX.Element {
    if (isLoading) {
      return (
        <Stack variant="loadingState">
          <Text variant="muted">Loading issues...</Text>
        </Stack>
      );
    }

    if (viewMode === "kanban") {
      return (
        <KanbanBoard
          columns={model.columns}
          collapsedColumns={collapsedColumns}
          onToggleColumn={toggleColumn}
          focusedKey={focusedKey}
          showProject={showProject}
          onSelectIssue={onSelectIssue}
          onMoveIssue={onMoveIssue}
        />
      );
    }

    return (
      <ScrollArea layout="fill" axis="vertical">
        {renderListBody()}
      </ScrollArea>
    );
  }

  return (
    <Stack variant="page" testId="IssueList">
      <Stack as="header" variant="issueListHeader">
        <Stack variant="issueListToolbar">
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
                {model.filtered.length} issues
              </Text>
            </Stack>
          </Stack>

          <Stack variant="issueListRefine">
            <Stack variant="issueListSearch">
              <SearchInput
                value={filters.search}
                onChange={(search) => updateFilters({ search })}
                placeholder="Search issues..."
                shortcutHint="/"
              />
            </Stack>
            <IssueFilterMenu
              label="Type"
              icon={Shapes}
              options={allTypes}
              selected={filters.types}
              onChange={(types) => updateFilters({ types })}
            />
            <IssueFilterMenu
              label="Labels"
              icon={Tag}
              options={allLabels}
              selected={filters.labels}
              onChange={(labels) => updateFilters({ labels })}
            />
            <IssueSortMenu sort={filters.sort} onSortChange={(sort) => updateFilters({ sort })} />
          </Stack>

          <Stack variant="viewToggle">
            {VIEW_MODE_OPTIONS.map((option) => (
              <Button
                key={option.mode}
                onClick={() => selectViewMode(option.mode)}
                variant="segment"
                size="sm"
                isActive={viewMode === option.mode}
                aria-pressed={viewMode === option.mode}
                title={option.label}
              >
                <Icon icon={option.icon} dataIcon="inline-start" />
              </Button>
            ))}
          </Stack>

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

        <Stack variant="statusTabs">
          {STATUS_FILTERS.map((status) => (
            <Button
              key={status}
              onClick={() => updateFilters({ status })}
              variant="tab"
              size="tab"
              tone={getStatusFilterButtonTone(status)}
              isActive={filters.status === status}
              aria-pressed={filters.status === status}
            >
              {STATUS_LABELS[status]}
              <StatusFilterCount status={status} count={statusCounts.get(status) ?? 0} />
            </Button>
          ))}
        </Stack>

        {activeSelections > 0 && (
          <Stack variant="activeFilterBar">
            {filters.types.map((type) => (
              <Badge
                key={`type:${type}`}
                isAction
                state="filterActive"
                aria-label={`Remove type filter ${type}`}
                onClick={() => updateFilters({ types: filters.types.filter((candidate) => candidate !== type) })}
              >
                {type}
                <X />
              </Badge>
            ))}
            {filters.labels.map((label) => (
              <Badge
                key={`label:${label}`}
                isAction
                state="filterActive"
                aria-label={`Remove label filter ${label}`}
                onClick={() => updateFilters({ labels: filters.labels.filter((candidate) => candidate !== label) })}
              >
                {label}
                <X />
              </Badge>
            ))}
            <Button onClick={() => updateFilters({ labels: [], types: [] })} variant="inline" size="xs">
              Clear
            </Button>
          </Stack>
        )}
      </Stack>

      <div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
        {renderContent()}
      </div>
    </Stack>
  );
}
