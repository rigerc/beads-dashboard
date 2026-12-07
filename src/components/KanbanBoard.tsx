import { useState, type JSX } from "react";
import {
  Ban,
  CheckCircle2,
  ChevronsLeftRight,
  ChevronsRightLeft,
  Circle,
  Clock,
  MoreHorizontal,
  PauseCircle,
} from "lucide-react";

import { Button } from "@/components/ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPositioner,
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
import { getIssueKey, ISSUE_KEY_ATTRIBUTE, KANBAN_STATUSES, type IStatusGroup } from "@/lib/issueListView";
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

interface IKanbanCardProps {
  issue: ISsue;
  isFocused: boolean;
  isDragging: boolean;
  showProject: boolean;
  onSelectIssue: SelectBoardIssueHandler;
  onMoveIssue?: MoveIssueHandler;
  onDragStart: () => void;
  onDragEnd: () => void;
}

function KanbanCard({
  issue,
  isFocused,
  isDragging,
  showProject,
  onSelectIssue,
  onMoveIssue,
  onDragStart,
  onDragEnd,
}: IKanbanCardProps): JSX.Element {
  const keyAttribute = { [ISSUE_KEY_ATTRIBUTE]: getIssueKey(issue) };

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
            <div className="truncate pr-6 font-mono text-xs text-muted" title={issue.id}>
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
      {onMoveIssue && (
        <div className="absolute top-1.5 right-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger variant="toolbar" size="icon-xs" aria-label={`Move ${issue.id}`}>
              <Icon icon={MoreHorizontal} size="sm" tone="muted" />
            </DropdownMenuTrigger>
            <DropdownMenuPositioner align="end">
              <DropdownMenuContent width="narrow">
                {KANBAN_STATUSES.filter((status) => status !== issue.status).map((status) => (
                  <DropdownMenuItem key={status} onClick={() => onMoveIssue(issue, status)}>
                    <Icon icon={COLUMN_CONFIG[status].icon} tone={status} />
                    Move to {COLUMN_CONFIG[status].label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenuPositioner>
          </DropdownMenu>
        </div>
      )}
    </KanbanIssueCard>
  );
}

interface IKanbanBoardProps {
  columns: IStatusGroup[];
  collapsedColumns: readonly IssueStatus[];
  onToggleColumn: ToggleColumnHandler;
  focusedKey: string | null;
  showProject: boolean;
  onSelectIssue: SelectBoardIssueHandler;
  /** Without it the board is read-only: no dragging and no "Move to" menu. */
  onMoveIssue?: MoveIssueHandler;
}

export function KanbanBoard({
  columns,
  collapsedColumns,
  onToggleColumn,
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
                  <Text variant="monoMuted">{column.issues.length}</Text>
                  <span className="text-xs font-medium text-secondary [writing-mode:vertical-rl]">{label}</span>
                </Stack>
              ) : (
                <>
                  <Stack variant="kanbanColumnHeader">
                    <Icon icon={icon} tone={column.status} />
                    <Text variant="navTitleStrong" wrap="truncate">
                      {label}
                    </Text>
                    <Text variant="kanbanCount">{column.issues.length}</Text>
                    {toggle}
                  </Stack>
                  <ScrollArea layout="fill">
                    <Stack variant="kanbanColumnContent">
                      {column.issues.map((issue) => (
                        <KanbanCard
                          key={getIssueKey(issue)}
                          issue={issue}
                          isFocused={focusedKey === getIssueKey(issue)}
                          isDragging={draggedIssue?.id === issue.id}
                          showProject={showProject}
                          onSelectIssue={onSelectIssue}
                          onMoveIssue={onMoveIssue}
                          onDragStart={() => setDraggedIssue(issue)}
                          onDragEnd={endDrag}
                        />
                      ))}
                      {column.issues.length === 0 && (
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
