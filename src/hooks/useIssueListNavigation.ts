import { useEffect, useRef, useState, type RefObject } from "react";

import { getIssueKey, ISSUE_KEY_ATTRIBUTE } from "../lib/issueListView";
import { hasOpenLayer, isActivatableTarget, isShortcutBlocked } from "../lib/keyboard";
import type { ISsue } from "../types";

export type OpenIssueHandler = (issue: ISsue) => void;
export type CopyIssueHandler = (issue: ISsue) => void;

export interface IEpicToggleOptions {
  /** True when the issue is an epic whose children are on screen. */
  canToggle: (issue: ISsue) => boolean;
  isExpanded: (issue: ISsue) => boolean;
  onToggle: (issue: ISsue) => void;
}

export interface IIssueListNavigation {
  focusedKey: string | null;
  containerRef: RefObject<HTMLDivElement | null>;
}

function findRow(container: HTMLElement | null, key: string): HTMLElement | null {
  const rows = container?.querySelectorAll<HTMLElement>(`[${ISSUE_KEY_ATTRIBUTE}]`) ?? [];
  return Array.from(rows).find((row) => row.getAttribute(ISSUE_KEY_ATTRIBUTE) === key) ?? null;
}

/**
 * j/k and the arrow keys walk `orderedIssues`, which must be in on-screen order; Enter or o opens.
 * With `epicToggling`, → expands the focused epic and ← collapses it, or collapses the epic that
 * owns the focused child.
 */
export function useIssueListNavigation(
  orderedIssues: ISsue[],
  onOpen: OpenIssueHandler,
  epicToggling?: IEpicToggleOptions,
  onCopy?: CopyIssueHandler,
): IIssueListNavigation {
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function focusRow(key: string): void {
      setFocusedKey(key);
      const row = findRow(containerRef.current, key);
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }

    function activeIssue(): ISsue | undefined {
      // A row reached with Tab takes over from the last one reached with j/k.
      const activeKey = document.activeElement?.getAttribute(ISSUE_KEY_ATTRIBUTE) ?? focusedKey;
      return activeKey === null ? undefined : orderedIssues.find((issue) => getIssueKey(issue) === activeKey);
    }

    function moveFocus(step: number): void {
      const keys = orderedIssues.map(getIssueKey);
      const activeKey = document.activeElement?.getAttribute(ISSUE_KEY_ATTRIBUTE) ?? focusedKey;
      const index = activeKey === null ? -1 : keys.indexOf(activeKey);
      const nextKey = keys[index < 0 ? 0 : Math.max(0, Math.min(index + step, keys.length - 1))];
      if (nextKey !== undefined) {
        focusRow(nextKey);
      }
    }

    /** The focused epic, or the epic that owns the focused child. */
    function toggleTarget(issue: ISsue): ISsue | undefined {
      if (!epicToggling) {
        return undefined;
      }
      if (epicToggling.canToggle(issue)) {
        return issue;
      }
      if (!issue.parent) {
        return undefined;
      }

      const parentKey = getIssueKey({ ...issue, id: issue.parent });
      return orderedIssues.find((candidate) => getIssueKey(candidate) === parentKey);
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (isShortcutBlocked(event) || hasOpenLayer()) {
        return;
      }

      const issue = activeIssue();
      if (issue && event.key === "c") {
        event.preventDefault();
        onCopy?.(issue);
        return;
      }

      if (issue && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
        const target = toggleTarget(issue);
        const isExpanded = target ? epicToggling?.isExpanded(target) === true : false;
        if (target && event.key === "ArrowRight" && !isExpanded) {
          event.preventDefault();
          epicToggling?.onToggle(target);
          return;
        }
        if (target && event.key === "ArrowLeft" && isExpanded) {
          event.preventDefault();
          epicToggling?.onToggle(target);
          // The child row is about to disappear, so put focus on the epic instead.
          if (target !== issue) {
            focusRow(getIssueKey(target));
          }
          return;
        }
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
        const focusedIssue = activeIssue();
        if (focusedIssue) {
          event.preventDefault();
          onOpen(focusedIssue);
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [epicToggling, focusedKey, onCopy, onOpen, orderedIssues]);

  return { focusedKey, containerRef };
}
