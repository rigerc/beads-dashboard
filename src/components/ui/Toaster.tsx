import type { JSX } from "react";
import { Toast } from "@base-ui/react/toast";
import { X } from "lucide-react";

import { toastManager } from "@/lib/toasts";

function ToastList(): JSX.Element {
  const { toasts } = Toast.useToastManager();

  return (
    <>
      {toasts.map((toast) => (
        <Toast.Root
          key={toast.id}
          toast={toast}
          swipeDirection={["right", "down"]}
          className="pointer-events-auto rounded-lg border border-border bg-popover shadow-lg transition-opacity data-[ending-style]:opacity-0 data-[limited]:hidden data-[starting-style]:opacity-0 data-[type=error]:border-destructive/50"
        >
          <Toast.Content className="flex items-start gap-3 p-3">
            <div className="min-w-0 flex-1">
              <Toast.Title className="text-sm font-medium text-primary" />
              <Toast.Description className="text-xs break-words text-secondary" />
            </div>
            <Toast.Action className="shrink-0 rounded px-2 py-1 text-xs font-medium text-accent hover:bg-surface" />
            <Toast.Close
              aria-label="Dismiss notification"
              className="shrink-0 rounded p-1 text-muted hover:bg-surface hover:text-primary"
            >
              <X className="size-3.5" />
            </Toast.Close>
          </Toast.Content>
        </Toast.Root>
      ))}
    </>
  );
}

/** Bottom-corner notifications raised through `lib/toasts`. */
export function Toaster(): JSX.Element {
  return (
    <div data-testid="Toaster">
      <Toast.Provider toastManager={toastManager}>
        <Toast.Portal>
          <Toast.Viewport
            data-toast-viewport=""
            className="pointer-events-none fixed right-4 bottom-4 left-4 z-[60] flex flex-col gap-2 sm:left-auto sm:w-96"
          >
            <ToastList />
          </Toast.Viewport>
        </Toast.Portal>
      </Toast.Provider>
    </div>
  );
}
