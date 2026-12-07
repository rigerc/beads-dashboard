import { Copy, UserRound } from "lucide-react";
import type { JSX } from "react";
import type { IEpicProgress, ISsue, ViewMode, IssueStatus } from "../types";
import { copyIssueId } from "@/lib/clipboard";
import { formatIssueAssignee } from "@/lib/formatIssueAssignee";
import { formatTimeAgo } from "@/lib/formatTimeAgo";
import { ISSUE_STATUS_ICONS } from "@/lib/issueStatusIcons";
import { getIssueKey, ISSUE_KEY_ATTRIBUTE } from "@/lib/issueListView";
import { Icon, Pill, PriorityBar, Stack, Text } from "@/components/ui/appPrimitives";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

interface ISsueRowProps {
  issue: ISsue;
  viewMode: ViewMode;
  onClick: () => void;
  isFocused?: boolean;
  epicProgress?: IEpicProgress;
  /** Off inside a single project's list, where every row would repeat the same name. */
  showProject?: boolean;
}

type StatusBadgeState = "statusOpen" | "statusProgress" | "statusClosed" | "statusBlocked" | "statusDeferred";

const STATUS_BADGE_STATES: Record<IssueStatus, StatusBadgeState> = {
  open: "statusOpen",
  in_progress: "statusProgress",
  closed: "statusClosed",
  blocked: "statusBlocked",
  deferred: "statusDeferred",
};

const STATUS_LABELS: Record<IssueStatus, string> = {
  open: "Open",
  in_progress: "In Progress",
  closed: "Closed",
  blocked: "Blocked",
  deferred: "Deferred",
};

function truncateDescription(text: string, maxLength: number = 120): string {
  if (!text) return "";
  const cleaned = text.replace(/\n/g, " ").trim();
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength).trim() + "...";
}

interface IEpicProgressIndicatorProps {
  progress: IEpicProgress;
}

function EpicProgressIndicator({ progress }: IEpicProgressIndicatorProps): JSX.Element {
  const closedPercent = progress.total === 0 ? 0 : Math.round((progress.closed / progress.total) * 100);

  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5"
      title={`${progress.closed} of ${progress.total} child issues closed`}
    >
      <span className="h-1 w-12 overflow-hidden rounded-full bg-subtle">
        <span
          className="block h-full rounded-full bg-[var(--color-status-closed)]"
          style={{ width: `${closedPercent}%` }}
        />
      </span>
      <span className="font-mono text-[10px] text-muted">
        {progress.closed}/{progress.total}
      </span>
    </span>
  );
}

function EpicMarker(): JSX.Element {
  return <Badge state="secondary">Epic</Badge>;
}

interface IAssigneeProps {
  assignee: string | null;
}

/** Nothing for unassigned issues: saying so on every row is noise. */
function Assignee({ assignee }: IAssigneeProps): JSX.Element | null {
  const label = formatIssueAssignee(assignee);
  if (label === "Unassigned") {
    return null;
  }

  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted">
      <Icon icon={UserRound} size="xs" />
      <span className="max-w-40 truncate">{label}</span>
    </span>
  );
}

interface IIssueRowCopyButtonProps {
  issueId: string;
}

function IssueRowCopyButton({ issueId }: IIssueRowCopyButtonProps): JSX.Element {
  return (
    <Button
      onClick={() => void copyIssueId(issueId)}
      variant="toolbar"
      size="icon-xs"
      className="touch-target absolute top-1/2 right-1.5 -translate-y-1/2 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 md:focus-visible:opacity-100"
      aria-label={`Copy ${issueId}`}
      title="Copy issue ID"
    >
      <Icon icon={Copy} size="xs" tone="muted" />
    </Button>
  );
}

export function IssueRow({
  issue,
  viewMode,
  onClick,
  isFocused = false,
  epicProgress,
  showProject = true,
}: ISsueRowProps): JSX.Element {
  const isEpic = issue.issue_type === "epic";
  const project = showProject ? issue.project : undefined;
  const keyAttribute = { [ISSUE_KEY_ATTRIBUTE]: getIssueKey(issue) };
  // The trailing copy control overlays this reserved space instead of covering the row's details.
  const rowClassName = "pr-10";

  const row =
    viewMode === "compact" ? (
      <Button
        onClick={onClick}
        data-testid="IssueRow--button"
        variant="issue"
        size="compact"
        isActive={isFocused}
        className={rowClassName}
        {...keyAttribute}
      >
        <Stack variant="priorityCompact">
          <PriorityBar priority={issue.priority} />
        </Stack>

        <span className="flex" role="img" aria-label={STATUS_LABELS[issue.status]} title={STATUS_LABELS[issue.status]}>
          <Icon icon={ISSUE_STATUS_ICONS[issue.status]} tone={issue.status} />
        </span>

        {/* One line from sm up; on phones the title takes the first line and the details follow below it. */}
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-nowrap">
          <span className="max-w-32 shrink-0 truncate font-mono text-xs text-muted" title={issue.id}>
            {issue.id}
          </span>
          <span className="-order-1 w-full truncate text-sm text-primary sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">
            {issue.title}
          </span>
          {isEpic && <EpicMarker />}
          {isEpic && epicProgress && <EpicProgressIndicator progress={epicProgress} />}
          <Assignee assignee={issue.assignee} />
          {project && <Pill>{project}</Pill>}
          <span className="ml-auto shrink-0 text-right font-mono text-xs text-muted sm:ml-0 sm:w-12">
            {formatTimeAgo(issue.updated_at)}
          </span>
        </span>
      </Button>
    ) : (
      // Comfortable view
      <Button
        onClick={onClick}
        data-testid="IssueRow--button"
        variant="issue"
        size="comfortable"
        isActive={isFocused}
        className={rowClassName}
        {...keyAttribute}
      >
        <Stack variant="priorityFull">
          <PriorityBar priority={issue.priority} fullHeight />
        </Stack>

        <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
          <span className="min-w-0 flex-1">
            <Stack variant="issueRowHeader">
              <Text variant="issueRowId" wrap="truncate" title={issue.id}>
                {issue.id}
              </Text>
              <Badge state={STATUS_BADGE_STATES[issue.status]}>{STATUS_LABELS[issue.status]}</Badge>
              {isEpic && <EpicMarker />}
              {isEpic && epicProgress && <EpicProgressIndicator progress={epicProgress} />}
              {project && <Pill>{project}</Pill>}
            </Stack>
            <Text as="div" variant="issueRowTitleWrapped">
              {issue.title}
            </Text>
            {issue.description && (
              <Text as="div" variant="issueRowDescription" wrap="truncate">
                {truncateDescription(issue.description)}
              </Text>
            )}
          </span>

          <span className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 sm:flex-col sm:items-end">
            <Text variant="monoMuted">{formatTimeAgo(issue.updated_at)}</Text>
            {issue.issue_type && !isEpic && <Text variant="issueType">{issue.issue_type}</Text>}
            <Assignee assignee={issue.assignee} />
          </span>
        </span>
      </Button>
    );

  return (
    <div className="group relative" data-testid="IssueRow">
      {row}
      <IssueRowCopyButton issueId={issue.id} />
    </div>
  );
}
