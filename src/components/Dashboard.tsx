import type { JSX } from "react";
import { useMemo } from "react";
import { AlertTriangle, Ban, CheckCircle2, Circle, Clock, History, Menu, type LucideIcon } from "lucide-react";

import type { DashboardCountFilter, IProject, ISsue, StatusFilter } from "../types";
import { getProjectIconUrl } from "@/lib/api";
import { formatTimeAgo } from "@/lib/formatTimeAgo";
import { isOverdueIssue } from "@/lib/issueFilters";
import { ISSUE_STATUS_ICONS } from "@/lib/issueStatusIcons";
import { summarizeDashboard, type IDashboardIssueList, type IDashboardProject } from "@/lib/summarizeDashboard";
import { Icon, PriorityBar, Stack, Text } from "@/components/ui/appPrimitives";
import { Button } from "@/components/ui/Button";
import { ScrollArea } from "@/components/ui/ScrollArea";
import { ProjectIcon } from "./ProjectIcon";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";

type CountTileTone = DashboardCountFilter;

interface ICountTile {
  filter: DashboardCountFilter;
  label: string;
  icon: LucideIcon;
  tone: CountTileTone;
}

const COUNT_TILES: ICountTile[] = [
  { filter: "open", label: "Open", icon: Circle, tone: "open" },
  { filter: "in_progress", label: "In Progress", icon: Clock, tone: "in_progress" },
  { filter: "ready", label: "Ready", icon: CheckCircle2, tone: "ready" },
  { filter: "blocked", label: "Blocked", icon: Ban, tone: "blocked" },
  { filter: "overdue", label: "Overdue", icon: AlertTriangle, tone: "overdue" },
];

type SelectIssueHandler = (issue: ISsue) => void;
type SelectProjectHandler = (project: string) => void;
type ShowIssuesHandler = (filter: StatusFilter) => void;

interface IDashboardIssueRowProps {
  issue: ISsue;
  onSelectIssue: SelectIssueHandler;
}

function DashboardIssueRow({ issue, onSelectIssue }: IDashboardIssueRowProps): JSX.Element {
  return (
    <Button onClick={() => onSelectIssue(issue)} variant="issue" size="compact">
      <Stack variant="priorityCompact">
        <PriorityBar priority={issue.priority} />
      </Stack>
      <Icon icon={ISSUE_STATUS_ICONS[issue.status]} tone={issue.status} />
      <div className="min-w-0 flex-1">
        <Text as="div" variant="bodyPrimary" wrap="truncate" title={issue.title}>
          {issue.title}
        </Text>
        <Text as="div" variant="monoMuted" wrap="truncate">
          {issue.project ? `${issue.project} · ${issue.id}` : issue.id}
        </Text>
      </div>
      {isOverdueIssue(issue) && <Text variant="danger">Overdue</Text>}
      <Text variant="issueRowTime">{formatTimeAgo(issue.updated_at)}</Text>
    </Button>
  );
}

interface IDashboardIssueSectionProps {
  title: string;
  icon: LucideIcon;
  list: IDashboardIssueList;
  emptyMessage: string;
  onSelectIssue: SelectIssueHandler;
  /** Opens the full list behind this section, when one issue list filter matches it. */
  onViewAll?: () => void;
}

function DashboardIssueSection({
  title,
  icon,
  list,
  emptyMessage,
  onSelectIssue,
  onViewAll,
}: IDashboardIssueSectionProps): JSX.Element {
  const isTruncated = list.total > list.issues.length;

  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <div className="flex h-7 items-center gap-2">
        <Icon icon={icon} size="sm" tone="muted" />
        <h2 className="text-xs font-medium text-muted uppercase tracking-wider">{title}</h2>
        <Text variant="monoMuted">{isTruncated ? `${list.issues.length} of ${list.total}` : list.total}</Text>
        {onViewAll && (
          <div className="ml-auto">
            <Button onClick={onViewAll} variant="inline" size="xs" aria-label={`View all: ${title}`}>
              View all
            </Button>
          </div>
        )}
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-deep/50 [&>*:last-child]:border-b-0">
        {list.issues.length === 0 ? (
          <div className="px-4 py-6">
            <Text as="div" variant="muted" align="center">
              {emptyMessage}
            </Text>
          </div>
        ) : (
          list.issues.map((issue) => (
            <DashboardIssueRow key={`${issue.project}:${issue.id}`} issue={issue} onSelectIssue={onSelectIssue} />
          ))
        )}
      </div>
    </section>
  );
}

interface IDashboardProjectSectionProps {
  projects: IDashboardProject[];
  onSelectProject: SelectProjectHandler;
}

function DashboardProjectSection({ projects, onSelectProject }: IDashboardProjectSectionProps): JSX.Element {
  return (
    <section aria-label="Projects" className="flex flex-col gap-2">
      <h2 className="text-xs font-medium text-muted uppercase tracking-wider">Projects</h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3">
        {projects.map(({ project, inProgressCount }) => (
          <Button key={project.path} onClick={() => onSelectProject(project.name)} variant="card" size="card">
            <ProjectIcon name={project.name} iconUrl={getProjectIconUrl(project)} />
            <div className="min-w-0 flex-1">
              <Text as="div" variant="navTitleStrong" wrap="truncate">
                {project.name}
              </Text>
              <Text as="div" variant="monoMuted" wrap="truncate">
                {project.issueCount ?? 0} open · {inProgressCount} in progress
              </Text>
            </div>
            {project.lastUpdatedAt && (
              <Text variant="issueRowTime" title="Last change">
                {formatTimeAgo(project.lastUpdatedAt)}
              </Text>
            )}
          </Button>
        ))}
      </div>
    </section>
  );
}

interface IDashboardMessageProps {
  title: string;
  description?: string;
}

function DashboardMessage({ title, description }: IDashboardMessageProps): JSX.Element {
  return (
    <Stack variant="emptyState">
      <Text as="div" variant="body">
        {title}
      </Text>
      {description && (
        <Text as="div" variant="muted">
          {description}
        </Text>
      )}
    </Stack>
  );
}

interface IDashboardProps {
  projects: IProject[];
  /** Issues from every project. */
  issues: ISsue[];
  isLoading?: boolean;
  /** The all-project issue load failed, so there is nothing trustworthy to summarize. */
  hasLoadError?: boolean;
  onSelectIssue: SelectIssueHandler;
  onSelectProject: SelectProjectHandler;
  /** Opens the all-projects issue list with a status filter applied. */
  onShowIssues: ShowIssuesHandler;
  onProjectsChanged: () => Promise<void>;
  /** Opens the project navigation sheet; its button only shows below the md breakpoint. */
  onOpenNavigation?: () => void;
}

export function Dashboard({
  projects,
  issues,
  isLoading = false,
  hasLoadError = false,
  onSelectIssue,
  onSelectProject,
  onShowIssues,
  onProjectsChanged,
  onOpenNavigation,
}: IDashboardProps): JSX.Element {
  const summary = useMemo(() => summarizeDashboard(projects, issues), [projects, issues]);

  function renderBody(): JSX.Element {
    if (isLoading) {
      return <DashboardMessage title="Loading dashboard..." />;
    }

    if (projects.length === 0) {
      return (
        <DashboardMessage
          title="No projects yet"
          description="Add a local Beads project with the Manage projects button above."
        />
      );
    }

    if (hasLoadError) {
      return <DashboardMessage title="Couldn't load issues" description="Press r to try again." />;
    }

    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-3">
          {COUNT_TILES.map((tile) => (
            <Button
              key={tile.filter}
              onClick={() => onShowIssues(tile.filter)}
              variant="card"
              size="card"
              aria-label={`${tile.label}: ${summary.counts[tile.filter]}`}
            >
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1.5">
                  <Icon icon={tile.icon} size="xs" tone={tile.tone} />
                  <Text variant="statLabel">{tile.label}</Text>
                </div>
                <span className="font-mono text-2xl font-bold text-primary">{summary.counts[tile.filter]}</span>
              </div>
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] items-start gap-4">
          <DashboardIssueSection
            title="In progress"
            icon={Clock}
            list={summary.inProgress}
            emptyMessage="Nothing is in progress."
            onSelectIssue={onSelectIssue}
            onViewAll={() => onShowIssues("in_progress")}
          />
          <DashboardIssueSection
            title="Needs attention"
            icon={AlertTriangle}
            list={summary.needsAttention}
            emptyMessage="Nothing is blocked or overdue."
            onSelectIssue={onSelectIssue}
          />
          <DashboardIssueSection
            title="Ready to pick up"
            icon={CheckCircle2}
            list={summary.ready}
            emptyMessage="No issues are ready."
            onSelectIssue={onSelectIssue}
            onViewAll={() => onShowIssues("ready")}
          />
          <DashboardIssueSection
            title="Recently updated"
            icon={History}
            list={summary.recentlyUpdated}
            emptyMessage="No issues yet."
            onSelectIssue={onSelectIssue}
            onViewAll={() => onShowIssues("all")}
          />
        </div>

        <DashboardProjectSection projects={summary.projects} onSelectProject={onSelectProject} />
      </div>
    );
  }

  return (
    <Stack variant="page" testId="Dashboard">
      <Stack as="header" variant="issueListHeader">
        <Stack variant="issueListHeaderContent">
          <Stack variant="rowWide">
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
                  Dashboard
                </Text>
                <Text as="p" variant="monoMuted">
                  {projects.length} {projects.length === 1 ? "project" : "projects"}
                </Text>
              </Stack>
            </Stack>
            {/*
              The sidebar already has this button from md up, so there it only shows while there are no projects.
              Hiding rather than unmounting it keeps the dialog open when the first project is added.
            */}
            <div className={projects.length > 0 ? "md:hidden" : undefined}>
              <ProjectSettingsDialog onProjectsChanged={onProjectsChanged} />
            </div>
          </Stack>
        </Stack>
      </Stack>
      <ScrollArea layout="fill" axis="vertical">
        {renderBody()}
      </ScrollArea>
    </Stack>
  );
}
