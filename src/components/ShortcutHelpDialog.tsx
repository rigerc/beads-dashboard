import type { JSX } from "react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/Dialog";

interface IShortcut {
  keys: string[];
  description: string;
}

interface IShortcutGroup {
  title: string;
  shortcuts: IShortcut[];
}

const SHORTCUT_GROUPS: IShortcutGroup[] = [
  {
    title: "Everywhere",
    shortcuts: [
      { keys: ["?"], description: "Show this list" },
      { keys: ["r"], description: "Refresh" },
      { keys: ["Esc"], description: "Close, cancel or clear focus" },
    ],
  },
  {
    title: "Issue list",
    shortcuts: [
      { keys: ["/"], description: "Search" },
      { keys: ["j", "↓"], description: "Next issue" },
      { keys: ["k", "↑"], description: "Previous issue" },
      { keys: ["Enter", "o"], description: "Open the focused issue" },
      { keys: ["c"], description: "Copy the focused issue ID" },
      { keys: ["→"], description: "Expand the focused epic" },
      { keys: ["←"], description: "Collapse the focused epic" },
    ],
  },
  {
    title: "Issue details",
    shortcuts: [
      { keys: ["1"], description: "Open" },
      { keys: ["2"], description: "In progress" },
      { keys: ["3"], description: "Closed" },
      { keys: ["4"], description: "Blocked" },
      { keys: ["5"], description: "Deferred" },
      { keys: ["p"], description: "Pin or unpin" },
      { keys: ["c"], description: "Copy this issue ID" },
      { keys: ["d"], description: "Delete (asks first)" },
    ],
  },
];

export type ShortcutHelpOpenHandler = (open: boolean) => void;

interface IShortcutHelpDialogProps {
  open: boolean;
  onOpenChange: ShortcutHelpOpenHandler;
}

export function ShortcutHelpDialog({ open, onOpenChange }: IShortcutHelpDialogProps): JSX.Element {
  return (
    <div data-testid="ShortcutHelpDialog">
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="form" surface="deep">
          <DialogHeader>
            <DialogTitle tone="primary">Keyboard shortcuts</DialogTitle>
          </DialogHeader>
          <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
            {SHORTCUT_GROUPS.map((group) => (
              <section key={group.title} className="flex flex-col gap-1.5">
                <h3 className="text-xs font-medium tracking-wider text-muted uppercase">{group.title}</h3>
                <dl className="flex flex-col gap-1">
                  {group.shortcuts.map((shortcut) => (
                    <div key={shortcut.description} className="flex items-center justify-between gap-4 text-sm">
                      <dt className="text-secondary">{shortcut.description}</dt>
                      <dd className="flex shrink-0 gap-1">
                        {shortcut.keys.map((key) => (
                          <kbd
                            key={key}
                            className="min-w-6 rounded border border-border bg-surface px-1.5 py-0.5 text-center font-mono text-xs text-primary"
                          >
                            {key}
                          </kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
