import { useEffect, useRef, useState, type RefObject } from "react";

import { getIssueKey, ISSUE_KEY_ATTRIBUTE } from "../lib/issueListView";
import { hasOpenLayer, isActivatableTarget, isShortcutBlocked } from "../lib/keyboard";
import type { ISsue } from "../types";

export type OpenIssueHandler = (issue: ISsue) => void;

export interface IIssueListNavigation {
  focusedKey: string | null;
  containerRef: RefObject<HTMLDivElement | null>;
}

function findRow(container: HTMLElement | null, key: string): HTMLElement | null {
  const rows = container?.querySelectorAll<HTMLElement>(`[${ISSUE_KEY_ATTRIBUTE}]`) ?? [];
  return Array.from(rows).find((row) => row.getAttribute(ISSUE_KEY_ATTRIBUTE) === key) ?? null;
}

/** j/k and the arrow keys walk `orderedIssues`, which must be in on-screen order; Enter or o opens. */
export function useIssueListNavigation(orderedIssues: ISsue[], onOpen: OpenIssueHandler): IIssueListNavigation {
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function moveFocus(step: number): void {
      const keys = orderedIssues.map(getIssueKey);
      // A row reached with Tab takes over from the last one reached with j/k.
      const activeKey = document.activeElement?.getAttribute(ISSUE_KEY_ATTRIBUTE) ?? focusedKey;
      const index = activeKey === null ? -1 : keys.indexOf(activeKey);
      const nextKey = keys[index < 0 ? 0 : Math.max(0, Math.min(index + step, keys.length - 1))];
      if (nextKey === undefined) {
        return;
      }

      setFocusedKey(nextKey);
      const row = findRow(containerRef.current, nextKey);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (isShortcutBlocked(event) || hasOpenLayer()) {
        return;
      }

      if (event.key === "j" || event.key === "ArrowDown") {
        event.preventDefault();
        moveFocus(1);
        return;
      }

      if (event.key === "k" || event.key === "ArrowUp") {
        event.preventDefault();
        moveFocus(-1);
        return;
      }

      if (event.key === "Escape") {
        setFocusedKey(null);
        return;
      }

      // Enter on a focused button or link, the focused row included, already activates it.
      if (event.key === "o" || (event.key === "Enter" && !isActivatableTarget(event))) {
        const issue = orderedIssues.find((candidate) => getIssueKey(candidate) === focusedKey);
        if (issue) {
          event.preventDefault();
          onOpen(issue);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [focusedKey, onOpen, orderedIssues]);

  return { focusedKey, containerRef };
}
