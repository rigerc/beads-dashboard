import { useCallback, useMemo, useState, type JSX } from "react";
import { List, LayoutList, Columns3, Menu, Shapes, Tag, X, ChevronDown, ChevronRight } from "lucide-react";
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
import { copyIssueId } from "@/lib/clipboard";
import { useIssueListNavigation, type IEpicToggleOptions } from "@/hooks/useIssueListNavigation";
import { useStoredValue } from "@/hooks/useStoredValue";
import {
  COLLAPSED_EPICS_KEY,
  EXPANDED_EPICS_KEY,
  getEpicChildrenId,
  isEpicExpanded,
  parseEpicKeys,
  toggleEpicKey,
  type IEpicExpansion,
} from "@/lib/epicExpansion";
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

interface IEpicDisclosure {
  expanded: boolean;
  label: string;
  controls: string;
  onToggle: () => void;
}

function EpicDisclosure({ expanded, label, controls, onToggle }: IEpicDisclosure): JSX.Element {
  return (
    <Button
      onClick={onToggle}
      variant="toolbar"
      size="icon-xs"
      className="absolute top-1 left-0 size-11 md:static md:size-6"
      aria-expanded={expanded}
      aria-controls={controls}
      aria-label={label}
      title={label}
    >
      <Icon icon={expanded ? ChevronDown : ChevronRight} size="sm" tone="muted" />
    </Button>
  );
}

interface IIssueRowsProps {
  issues: ISsue[];
  viewMode: ViewMode;
  focusedKey: string | null;
  showProject: boolean;
  epicProgressById: Map<string, IEpicProgress>;
  onSelectIssue: SelectListIssueHandler;
  /** Reserve a gutter for epic chevrons; grouped views always do so rows line up. */
  gutter?: boolean;
  /** Set when the rows are a single epic that can show its children. */
  disclosure?: IEpicDisclosure;
}

interface IIssueRowItemProps {
  issue: ISsue;
  disclosure?: IEpicDisclosure;
  viewMode: ViewMode;
  focusedKey: string | null;
  showProject: boolean;
  epicProgressById: Map<string, IEpicProgress>;
  onSelectIssue: SelectListIssueHandler;
}

function IssueRowItem({
  issue,
  disclosure,
  viewMode,
  focusedKey,
  showProject,
  epicProgressById,
  onSelectIssue,
}: IIssueRowItemProps): JSX.Element {
  return (
    <div className="flex w-full items-stretch">
      {/* On phones the chevron's 44px touch target overlaps the row's left padding instead of widening the gutter. */}
      <span className="relative flex w-6 shrink-0 items-start justify-center pt-1.5">
        {disclosure && <EpicDisclosure {...disclosure} />}
      </span>
      <div className="min-w-0 flex-1">
        <IssueRow
          issue={issue}
          viewMode={viewMode}
          showProject={showProject}
          onClick={() => onSelectIssue(issue)}
          isFocused={focusedKey === getIssueKey(issue)}
          epicProgress={epicProgressById.get(getIssueKey(issue))}
        />
      </div>
    </div>
  );
}

function IssueRows({
  issues,
  gutter = false,
  disclosure,
  viewMode,
  focusedKey,
  showProject,
  epicProgressById,
  onSelectIssue,
}: IIssueRowsProps): JSX.Element {
  return (
    <>
      {issues.map((issue) =>
        gutter ? (
          <IssueRowItem
            key={getIssueKey(issue)}
            issue={issue}
            disclosure={disclosure}
            viewMode={viewMode}
            focusedKey={focusedKey}
            showProject={showProject}
            epicProgressById={epicProgressById}
            onSelectIssue={onSelectIssue}
          />
        ) : (
          <IssueRow
            key={getIssueKey(issue)}
            issue={issue}
            viewMode={viewMode}
            showProject={showProject}
            onClick={() => onSelectIssue(issue)}
            isFocused={focusedKey === getIssueKey(issue)}
            epicProgress={epicProgressById.get(getIssueKey(issue))}
          />
        ),
      )}
    </>
  );
}

interface IEpicGroupRowsProps extends Omit<IIssueRowsProps, "issues" | "disclosure" | "gutter"> {
  group: IEpicGroup;
  expanded: boolean;
  onToggleEpic: (issue: ISsue) => void;
}

function EpicGroupRows({ group, expanded, onToggleEpic, ...rowProps }: IEpicGroupRowsProps): JSX.Element {
  const childrenId = getEpicChildrenId(getIssueKey(group.epic));
  const hasChildren = group.children.length > 0;
  const disclosure: IEpicDisclosure | undefined = hasChildren
    ? {
        expanded,
        controls: childrenId,
        label: `${expanded ? "Collapse" : "Expand"} ${group.epic.id}`,
        onToggle: () => onToggleEpic(group.epic),
      }
    : undefined;

  return (
    <Stack>
      <IssueRows {...rowProps} gutter issues={[group.epic]} disclosure={disclosure} />
      {hasChildren && (
        <div
          id={childrenId}
          hidden={!expanded}
          className="ml-4 border-l border-border/60 [&_[data-testid=AppPrimitivesPriorityBar]]:opacity-50"
        >
          <IssueRows {...rowProps} gutter issues={group.children} />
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
  const [expandedEpics, setExpandedEpics] = useStoredValue(EXPANDED_EPICS_KEY, parseEpicKeys);
  const [collapsedEpics, setCollapsedEpics] = useStoredValue(COLLAPSED_EPICS_KEY, parseEpicKeys);
  const filters = controlledFilters ?? ownFilters;
  const viewMode = controlledViewMode ?? ownViewMode;
  // All and Epics hide children until asked; every filtered tab starts open so its work is visible.
  const expandEpicsByDefault = filters.status !== "all" && filters.status !== "epics";
  const epicExpansion = useMemo<IEpicExpansion>(
    () => ({ expanded: expandedEpics, collapsed: collapsedEpics, expandByDefault: expandEpicsByDefault }),
    [expandedEpics, collapsedEpics, expandEpicsByDefault],
  );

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
    () => buildIssueListModel({ issues, filters, viewMode, collapsedColumns, epicExpansion }),
    [issues, filters, viewMode, collapsedColumns, epicExpansion],
  );
  const statusCounts = useMemo(
    () =>
      new Map(
        STATUS_FILTERS.map((status) => [status, issues.filter((issue) => matchesStatusFilter(issue, status)).length]),
      ),
    [issues],
  );

  const toggleEpic = useCallback(
    (issue: ISsue) => {
      const key = getIssueKey(issue);
      if (expandEpicsByDefault) {
        setCollapsedEpics(toggleEpicKey(collapsedEpics, key));
      } else {
        setExpandedEpics(toggleEpicKey(expandedEpics, key));
      }
    },
    [collapsedEpics, expandEpicsByDefault, expandedEpics, setCollapsedEpics, setExpandedEpics],
  );
  const expandableEpicKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const group of model.epicGroups) {
      if (group.children.length > 0) keys.add(getIssueKey(group.epic));
    }
    for (const column of model.columns) {
      for (const card of column.cards) {
        if (card.children.length > 0) keys.add(getIssueKey(card.issue));
      }
    }
    return keys;
  }, [model]);
  const epicToggling = useMemo<IEpicToggleOptions>(
    () => ({
      canToggle: (issue) => expandableEpicKeys.has(getIssueKey(issue)),
      isExpanded: (issue) => isEpicExpanded(epicExpansion, getIssueKey(issue)),
      onToggle: toggleEpic,
    }),
    [epicExpansion, expandableEpicKeys, toggleEpic],
  );

  const orderedIssues = useMemo(() => (isLoading ? [] : model.ordered), [isLoading, model]);
  const openIssue = useCallback((issue: ISsue) => onSelectIssue(issue), [onSelectIssue]);
  const copyIssue = useCallback((issue: ISsue) => {
    void copyIssueId(issue.id);
  }, []);
  const { focusedKey, containerRef } = useIssueListNavigation(orderedIssues, openIssue, epicToggling, copyIssue);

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

    const showEpicSectionHeader = filters.status === "all" || filters.status === "epics";

    return (
      <Stack>
        {model.epicGroups.length > 0 && (
          <Stack>
            {showEpicSectionHeader && (
              <Panel variant="issueSectionHeader">
                <Text variant="sectionLabel">Epics</Text>
                <Text variant="monoMuted"> {model.epicGroups.length}</Text>
              </Panel>
            )}
            {model.epicGroups.map((group) => (
              <EpicGroupRows
                key={getIssueKey(group.epic)}
                {...rowProps}
                group={group}
                expanded={isEpicExpanded(epicExpansion, getIssueKey(group.epic))}
                onToggleEpic={toggleEpic}
              />
            ))}
          </Stack>
        )}
        {model.rows.length > 0 && <IssueRows {...rowProps} gutter={model.epicGroups.length > 0} issues={model.rows} />}
        {model.sections.map((section) => (
          <Stack key={section.status}>
            <Panel variant="issueSectionHeader">
              <Text variant={SECTION_LABEL_VARIANTS[section.status]}>{STATUS_LABELS[section.status]}</Text>
              <Text variant="monoMuted"> {section.issues.length}</Text>
            </Panel>
            <IssueRows {...rowProps} gutter issues={section.issues} />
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
          epicExpansion={epicExpansion}
          onToggleEpic={toggleEpic}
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
                <Button
                  onClick={onOpenNavigation}
                  variant="toolbar"
                  size="toolbar"
                  className="touch-target"
                  aria-label="Open projects"
                >
                  <Icon icon={Menu} tone="secondary" />
                </Button>
              </Stack>
            )}
            <Stack variant="navTextBlock">
              <Text as="h1" variant="title" wrap="truncate">
                {selectedProject || "All Projects"}
              </Text>
              <Text as="p" variant="monoMuted">
                {model.filtered.length} {model.filtered.length === 1 ? "issue" : "issues"}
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
                className="h-full"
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
              className="h-11 md:h-auto"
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
