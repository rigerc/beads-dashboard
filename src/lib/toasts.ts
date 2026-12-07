import { Toast } from "@base-ui/react/toast";

const ERROR_TIMEOUT_MS = 8_000;
const UNDO_TIMEOUT_MS = 8_000;
const COPIED_TIMEOUT_MS = 2_500;

export type ToastActionHandler = () => void;

export interface IErrorToastOptions {
  /** Reusing an ID updates that toast instead of stacking another, for failures that can repeat. */
  id?: string;
  onRetry?: ToastActionHandler;
}

/** Shared by the rendered `Toaster` and code that reports outcomes. */
export const toastManager = Toast.createToastManager();

type ToastOptions = Parameters<typeof toastManager.add>[0];

function addActionToast(options: ToastOptions, label: string, onAction: ToastActionHandler): void {
  const id: string = toastManager.add({
    ...options,
    actionProps: {
      children: label,
      onClick: () => {
        toastManager.close(id);
        onAction();
      },
    },
  });
}

export function notifyError(title: string, error: unknown, { id, onRetry }: IErrorToastOptions = {}): void {
  console.error(`${title}:`, error);
  const options = {
    id,
    title,
    description: error instanceof Error ? error.message : String(error),
    type: "error",
    priority: "high" as const,
    timeout: ERROR_TIMEOUT_MS,
  };

  if (onRetry) {
    addActionToast(options, "Retry", onRetry);
    return;
  }

  toastManager.add(options);
}

export function notifyUndoable(title: string, onUndo: ToastActionHandler): void {
  addActionToast({ title, timeout: UNDO_TIMEOUT_MS }, "Undo", onUndo);
}

/** One toast ID so repeated copies replace the previous confirmation instead of stacking. */
export function notifyCopied(id: string): void {
  toastManager.add({
    id: "copied-issue-id",
    title: `Copied ${id}`,
    timeout: COPIED_TIMEOUT_MS,
  });
}
