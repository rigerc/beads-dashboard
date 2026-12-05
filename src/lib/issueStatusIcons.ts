import { Ban, CheckCircle2, Circle, Clock, PauseCircle, type LucideIcon } from "lucide-react";
import type { IssueStatus } from "../types";

export const ISSUE_STATUS_ICONS: Record<IssueStatus, LucideIcon> = {
  open: Circle,
  in_progress: Clock,
  closed: CheckCircle2,
  blocked: Ban,
  deferred: PauseCircle,
};
