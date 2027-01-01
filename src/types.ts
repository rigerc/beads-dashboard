export interface IProject {
  name: string;
  path: string;
  issueCount?: number;
  /** ISO timestamp of the project's most recently updated issue. */
  lastUpdatedAt?: string;
  /** Present when the server found an icon for the project; changes with the icon file. */
  iconVersion?: string;
}

export interface IConfiguredProjectSetting {
  path: string;
  resolvedPath: string;
  name: string | null;
  issueCount?: number;
  isValid: boolean;
  error: string | null;
}

export interface IProjectSettings {
  exists: boolean;
  projects: IConfiguredProjectSetting[];
}

export interface IEpicChild {
  id: string;
  title: string;
  status: IssueStatus;
  priority: number;
  issue_type: string;
  closed_at?: string | null;
}

export interface IEpicProgress {
  closed: number;
  total: number;
}

export interface ISsue {
  id: string;
  title: string;
  description: string;
  status: IssueStatus;
  priority: number;
  issue_type: string;
  assignee: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  project?: string;
  /** ID of the parent issue when this issue belongs to an epic or other hierarchy. */
  parent?: string | null;
  /** Direct children, populated for hydrated epic details. */
  children?: IEpicChild[];
  // Extended fields
  design?: string;
  acceptance_criteria?: string;
  notes?: string;
  estimated_minutes?: number | null;
  due_at?: string | null;
  defer_until?: string | null;
  close_reason?: string;
  pinned?: number;
  external_ref?: string | null;
  // Related data
  labels?: string[];
  dependencies?: IDependency[];
  blockedBy?: IDependency[];
  events?: ISsueEvent[];
  comments?: IComment[];
  isReady?: boolean;
  blockedByCount?: number;
}

export type IssueStatus = "open" | "in_progress" | "closed" | "blocked" | "deferred";

export interface IDependency {
  issue_id: string;
  depends_on_id: string;
  type: DependencyType;
  created_at: string;
  created_by: string;
  // Joined issue info
  title?: string;
  status?: string;
  priority?: number;
  issue_type?: string;
  closed_at?: string | null;
}

export type DependencyType =
  | "blocks"
  | "related"
  | "parent-child"
  | "discovered-from"
  | "tracks"
  | "until"
  | "caused-by"
  | "validates"
  | "relates-to"
  | "supersedes";

export interface ISsueEvent {
  id: number;
  issue_id: string;
  event_type: string;
  actor: string;
  old_value: string | null;
  new_value: string | null;
  comment: string | null;
  created_at: string;
}

export type CommentId = number | string;

export interface IComment {
  id: CommentId;
  issue_id: string;
  author: string;
  text: string;
  created_at: string;
}

export interface IProjectStats {
  total: number;
  open: number;
  in_progress: number;
  closed: number;
  blocked: number;
  ready: number;
  overdue: number;
  byPriority: Record<number, number>;
  byType: Record<string, number>;
}

export interface ILabelCount {
  label: string;
  count: number;
}

export type ViewMode = "compact" | "comfortable" | "kanban";
export type StatusFilter =
  | "all"
  | "open"
  | "in_progress"
  | "closed"
  | "ready"
  | "blocked"
  | "deferred"
  | "overdue"
  | "epics";
export type IssueSort = "default" | "updated" | "newest" | "oldest" | "due";
/** Everything that narrows or orders the issue list. */
export interface IIssueListFilters {
  status: StatusFilter;
  search: string;
  /** An issue must carry every one of these. */
  labels: string[];
  /** An issue must have one of these types. */
  types: string[];
  sort: IssueSort;
}
/** Identifies one issue; IDs are only unique within a project. */
export interface IIssueRef {
  project: string;
  id: string;
}
/** The status filters the dashboard counts and links to. */
export type DashboardCountFilter = Extract<StatusFilter, "open" | "in_progress" | "ready" | "blocked" | "overdue">;
/** Which page fills the main area. */
export type AppView = "dashboard" | "issues";

export type IssueUpdate = Partial<Pick<ISsue, "status" | "priority" | "title" | "description" | "notes" | "due_at">>;

export interface IFetchIssuesParams {
  project?: string;
  status?: string;
  limit?: number;
  label?: string;
}

export interface ICreateIssueData {
  id: string;
  title: string;
  description?: string;
  priority?: number;
  issue_type?: string;
  assignee?: string;
  parent?: string;
}

export interface ICreateChildRequest {
  parentId: string;
  project: string;
}

export interface IDependenciesResponse {
  dependencies: IDependency[];
  blockedBy: IDependency[];
}

export type IssueGitDiff = IIssueGitDiffFound | IIssueGitDiffNotFound | IIssueGitDiffUnavailable;

export interface IIssueGitDiffFound {
  kind: "found";
  branchName: string;
  baseBranch: string;
  worktreePath: string | null;
  branchDiff: string;
  worktreeDiff: string;
  status: string;
}

export interface IIssueGitDiffNotFound {
  kind: "not_found";
  message: string;
}

export interface IIssueGitDiffUnavailable {
  kind: "unavailable";
  message: string;
}
