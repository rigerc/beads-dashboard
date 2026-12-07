import { useState, type JSX } from "react";
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsLeftRight,
  ChevronsRightLeft,
  Circle,
  Clock,
  Copy,
  MoreHorizontal,
  PauseCircle,
} from "lucide-react";

import { Button } from "@/components/ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPositioner,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { ScrollArea } from "@/components/ui/ScrollArea";
import {
  Icon,
  KanbanColumnPanel,
  KanbanIssueCard,
  Pill,
  PriorityBar,
  Stack,
  Text,
} from "@/components/ui/appPrimitives";
import { copyIssueId } from "@/lib/clipboard";
import { getEpicChildrenId, isEpicExpanded, type IEpicExpansion } from "@/lib/epicExpansion";
import { ISSUE_STATUS_ICONS } from "@/lib/issueStatusIcons";
import {
  getIssueKey,
  ISSUE_KEY_ATTRIBUTE,
  KANBAN_STATUSES,
  type IKanbanCard,
  type IKanbanColumn,
} from "@/lib/issueListView";
import { cn } from "@/lib/utils";
import type { ISsue, IssueStatus } from "../types";

const COLUMN_CONFIG: Record<IssueStatus, IColumnConfig> = {
  open: { label: "Open", icon: Circle },
  in_progress: { label: "In Progress", icon: Clock },
  blocked: { label: "Blocked", icon: Ban },
  deferred: { label: "Deferred", icon: PauseCircle },
  closed: { label: "Closed", icon: CheckCircle2 },
};

interface IColumnConfig {
  label: string;
  icon: typeof Circle;
}

export type MoveIssueHandler = (issue: ISsue, status: IssueStatus) => void;
export type SelectBoardIssueHandler = (issue: ISsue) => void;
export type ToggleColumnHandler = (status: IssueStatus) => void;
export type ToggleEpicHandler = (issue: ISsue) => void;

interface IIssueMenuProps {
  issue: ISsue;
  onMoveIssue?: MoveIssueHandler;
}

/** Trailing actions for a card: copy for everyone, moves only on an editable board. */
function IssueMenu({ issue, onMoveIssue }: IIssueMenuProps): JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger variant="toolbar" size="icon-xs" className="size-9" aria-label={`Actions for ${issue.id}`}>
        <Icon icon={MoreHorizontal} size="sm" tone="muted" />
      </DropdownMenuTrigger>
      <DropdownMenuPositioner align="end">
        <DropdownMenuContent width="narrow">
          <DropdownMenuItem onClick={() => void copyIssueId(issue.id)}>
            <Icon icon={Copy} size="sm" tone="muted" />
            Copy ID
          </DropdownMenuItem>
          {onMoveIssue && (
            <>
              <DropdownMenuSeparator />
              {KANBAN_STATUSES.filter((status) => status !== issue.status).map((status) => (
                <DropdownMenuItem key={status} onClick={() => onMoveIssue(issue, status)}>
                  <Icon icon={COLUMN_CONFIG[status].icon} tone={status} />
                  Move to {COLUMN_CONFIG[status].label}
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenuPositioner>
    </DropdownMenu>
  );
}

interface IKanbanChildRowProps {
  issue: ISsue;
  isFocused: boolean;
  showProject: boolean;
  onSelectIssue: SelectBoardIssueHandler;
  onMoveIssue?: MoveIssueHandler;
}

function KanbanChildRow({
  issue,
  isFocused,
  showProject,
  onSelectIssue,
  onMoveIssue,
}: IKanbanChildRowProps): JSX.Element {
  return (
    <div className="flex items-center">
      <button
        type="button"
        {...{ [ISSUE_KEY_ATTRIBUTE]: getIssueKey(issue) }}
        onClick={() => onSelectIssue(issue)}
        className={cn(
          "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 px-2 py-2 text-left outline-none hover:bg-surface/60 focus-visible:ring-2 focus-visible:ring-accent md:min-h-9 md:py-1.5",
          isFocused && "bg-accent/10",
        )}
      >
        <Icon icon={ISSUE_STATUS_ICONS[issue.status]} tone={issue.status} size="xs" />
        {/* Two lines: the id would take half the row and leave the title unreadable beside it. */}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-mono text-[10px] text-muted" title={issue.id}>
            {issue.id}
          </span>
          <span className="truncate text-xs text-primary">{issue.title}</span>
        </span>
        {showProject && issue.project && <Pill variant="compact">{issue.project}</Pill>}
      </button>
      <span className="pr-1">
        <IssueMenu issue={issue} onMoveIssue={onMoveIssue} />
      </span>
    </div>
  );
}

interface IKanbanCardProps {
  card: IKanbanCard;
  expanded: boolean;
  isFocused: boolean;
  isDragging: boolean;
  showProject: boolean;
  focusedKey: string | null;
  onSelectIssue: SelectBoardIssueHandler;
  onMoveIssue?: MoveIssueHandler;
  onToggleEpic: ToggleEpicHandler;
  onDragStart: () => void;
  onDragEnd: () => void;
}

function KanbanCard({
  card,
  expanded,
  isFocused,
  isDragging,
  showProject,
  focusedKey,
  onSelectIssue,
  onMoveIssue,
  onToggleEpic,
  onDragStart,
  onDragEnd,
}: IKanbanCardProps): JSX.Element {
  const { issue, children } = card;
  const keyAttribute = { [ISSUE_KEY_ATTRIBUTE]: getIssueKey(issue) };
  const hasChildren = children.length > 0;
  const childrenId = getEpicChildrenId(getIssueKey(issue));
  const toggleLabel = `${expanded ? "Collapse" : "Expand"} ${issue.id}`;

  return (
    <KanbanIssueCard
      draggable={Boolean(onMoveIssue)}
      isMovable={Boolean(onMoveIssue)}
      isDragging={isDragging}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <button
        type="button"
        {...keyAttribute}
        onClick={() => onSelectIssue(issue)}
        className={cn(
          "block w-full cursor-pointer rounded-lg p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent",
          isFocused && "bg-accent/10",
        )}
      >
        <Stack variant="kanbanCardContent">
          <Stack variant="priorityFull">
            <PriorityBar priority={issue.priority} fullHeight />
          </Stack>
          <Stack variant="kanbanCardBody">
            <div className="truncate pr-8 font-mono text-xs text-muted" title={issue.id}>
              {issue.id}
            </div>
            <Text as="div" variant="kanbanTitle">
              {issue.title}
            </Text>
            {(issue.issue_type === "epic" || (showProject && issue.project)) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {issue.issue_type === "epic" && <Pill variant="compact">Epic</Pill>}
                {showProject && issue.project && <Pill variant="compact">{issue.project}</Pill>}
              </div>
            )}
          </Stack>
        </Stack>
      </button>
      {hasChildren && (
        <div className="border-t border-border/60">
          <button
            type="button"
            onClick={() => onToggleEpic(issue)}
            aria-expanded={expanded}
            aria-controls={childrenId}
            aria-label={toggleLabel}
            title={toggleLabel}
            className="flex min-h-11 w-full cursor-pointer items-center gap-1 px-2 text-left outline-none hover:bg-surface/60 focus-visible:ring-2 focus-visible:ring-accent md:min-h-0 md:py-1"
          >
            <Icon icon={expanded ? ChevronDown : ChevronRight} size="sm" tone="muted" />
            <Text variant="monoMuted">
              {children.length} {children.length === 1 ? "child" : "children"}
            </Text>
          </button>
          {expanded && (
            <div id={childrenId} className="flex flex-col border-t border-border/40">
              {children.map((child) => (
                <KanbanChildRow
                  key={getIssueKey(child)}
                  issue={child}
                  isFocused={focusedKey === getIssueKey(child)}
                  showProject={showProject}
                  onSelectIssue={onSelectIssue}
                  onMoveIssue={onMoveIssue}
                />
              ))}
            </div>
          )}
        </div>
      )}
      <div className="absolute top-1.5 right-1.5">
        <IssueMenu issue={issue} onMoveIssue={onMoveIssue} />
      </div>
    </KanbanIssueCard>
  );
}

interface IKanbanBoardProps {
  columns: IKanbanColumn[];
  collapsedColumns: readonly IssueStatus[];
  onToggleColumn: ToggleColumnHandler;
  /** Which epics show their children; filtered tabs start open, All and Epics collapsed. */
  epicExpansion: IEpicExpansion;
  onToggleEpic: ToggleEpicHandler;
  focusedKey: string | null;
  showProject: boolean;
  onSelectIssue: SelectBoardIssueHandler;
  /** Without it the board is read-only: no dragging and no "Move to" items, but copying stays. */
  onMoveIssue?: MoveIssueHandler;
}

export function KanbanBoard({
  columns,
  collapsedColumns,
  onToggleColumn,
  epicExpansion,
  onToggleEpic,
  focusedKey,
  showProject,
  onSelectIssue,
  onMoveIssue,
}: IKanbanBoardProps): JSX.Element {
  const [draggedIssue, setDraggedIssue] = useState<ISsue | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<IssueStatus | null>(null);

  const endDrag = () => {
    setDraggedIssue(null);
    setDragOverColumn(null);
  };

  return (
    <div
      data-testid="KanbanBoard"
      className="min-h-0 flex-1 snap-x snap-mandatory scroll-px-4 overflow-x-auto md:snap-none"
    >
      <Stack variant="kanbanBoard">
        {columns.map((column) => {
          const { label, icon } = COLUMN_CONFIG[column.status];
          const isCollapsed = collapsedColumns.includes(column.status);
          const isDropTarget = dragOverColumn === column.status && draggedIssue?.status !== column.status;
          const toggleLabel = `${isCollapsed ? "Expand" : "Collapse"} ${label} column`;
          const toggle = (
            <Button
              onClick={() => onToggleColumn(column.status)}
              variant="toolbar"
              size="icon-xs"
              className="touch-target"
              aria-label={toggleLabel}
              aria-expanded={!isCollapsed}
              title={toggleLabel}
            >
              <Icon icon={isCollapsed ? ChevronsLeftRight : ChevronsRightLeft} size="sm" tone="muted" />
            </Button>
          );

          return (
            <KanbanColumnPanel
              key={column.status}
              isDropTarget={isDropTarget}
              isCollapsed={isCollapsed}
              onDragOver={(event) => {
                if (onMoveIssue) {
                  event.preventDefault();
                  setDragOverColumn(column.status);
                }
              }}
              onDragLeave={() => setDragOverColumn(null)}
              onDrop={(event) => {
                event.preventDefault();
                if (draggedIssue && onMoveIssue && draggedIssue.status !== column.status) {
                  onMoveIssue(draggedIssue, column.status);
                }
                endDrag();
              }}
            >
              {isCollapsed ? (
                <Stack variant="kanbanColumnRail">
                  {toggle}
                  <Icon icon={icon} tone={column.status} />
                  <Text variant="monoMuted">{column.cards.length}</Text>
                  <span className="text-xs font-medium text-secondary [writing-mode:vertical-rl]">{label}</span>
                </Stack>
              ) : (
                <>
                  <Stack variant="kanbanColumnHeader">
                    <Icon icon={icon} tone={column.status} />
                    <Text variant="navTitleStrong" wrap="truncate">
                      {label}
                    </Text>
                    <Text variant="kanbanCount">{column.cards.length}</Text>
                    {toggle}
                  </Stack>
                  <ScrollArea layout="fill" axis="vertical">
                    <Stack variant="kanbanColumnContent">
                      {column.cards.map((card) => (
                        <KanbanCard
                          key={getIssueKey(card.issue)}
                          card={card}
                          expanded={isEpicExpanded(epicExpansion, getIssueKey(card.issue))}
                          isFocused={focusedKey === getIssueKey(card.issue)}
                          isDragging={draggedIssue?.id === card.issue.id}
                          showProject={showProject}
                          focusedKey={focusedKey}
                          onSelectIssue={onSelectIssue}
                          onMoveIssue={onMoveIssue}
                          onToggleEpic={onToggleEpic}
                          onDragStart={() => setDraggedIssue(card.issue)}
                          onDragEnd={endDrag}
                        />
                      ))}
                      {column.cards.length === 0 && (
                        <Text as="div" variant={isDropTarget ? "kanbanDropHint" : "kanbanEmpty"}>
                          {isDropTarget ? "Drop here" : "No issues"}
                        </Text>
                      )}
                    </Stack>
                  </ScrollArea>
                </>
              )}
            </KanbanColumnPanel>
          );
        })}
      </Stack>
    </div>
  );
}
