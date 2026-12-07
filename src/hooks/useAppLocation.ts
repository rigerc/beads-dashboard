import { useCallback, useMemo, useSyncExternalStore } from "react";

import { formatAppLocation, parseAppLocation, type IAppLocation } from "../lib/appUrl";
import type { IIssueRef } from "../types";

const LOCATION_CHANGE_EVENT = "beads:locationchange";

export type AppLocationUpdate = (current: IAppLocation) => IAppLocation;

export interface INavigateOptions {
  /** Rewrite the current history entry, for changes Back should not step through. */
  replace?: boolean;
}

export interface IAppNavigation {
  location: IAppLocation;
  navigate: (update: AppLocationUpdate, options?: INavigateOptions) => void;
  openIssue: (issue: IIssueRef) => void;
  closeIssue: () => void;
}

interface IHistoryState {
  /** How many history entries back the panel was closed; 0 when there is no such entry (a followed link). */
  issueDepth: number;
}

type LocationListener = () => void;
type Unsubscribe = () => void;

// history.go() is asynchronous, so a second close before it lands must not go back again.
let isClosingIssue = false;

function subscribe(listener: LocationListener): Unsubscribe {
  const handlePopState = () => {
    isClosingIssue = false;
    listener();
  };
  window.addEventListener("popstate", handlePopState);
  window.addEventListener(LOCATION_CHANGE_EVENT, listener);
  return () => {
    window.removeEventListener("popstate", handlePopState);
    window.removeEventListener(LOCATION_CHANGE_EVENT, listener);
  };
}

function getSearch(): string {
  return window.location.search;
}

function readIssueDepth(): number {
  const state: unknown = window.history.state;
  if (typeof state !== "object" || state === null || !("issueDepth" in state)) {
    return 0;
  }

  return typeof state.issueDepth === "number" ? state.issueDepth : 0;
}

function writeLocation(next: IAppLocation, state: IHistoryState, replace: boolean): void {
  const search = formatAppLocation(next, window.location.search);
  if (search === window.location.search && !replace) {
    return;
  }

  const url = `${window.location.pathname}${search}${window.location.hash}`;
  if (replace) {
    window.history.replaceState(state, "", url);
  } else {
    window.history.pushState(state, "", url);
  }
  window.dispatchEvent(new Event(LOCATION_CHANGE_EVENT));
}

function navigate(update: AppLocationUpdate, options: INavigateOptions = {}): void {
  const next = update(parseAppLocation(window.location.search));
  // A new page entry has no earlier "panel closed" entry of its own to return to.
  const issueDepth = options.replace ? readIssueDepth() : 0;
  writeLocation(next, { issueDepth }, options.replace === true);
}

function openIssue(issue: IIssueRef): void {
  const current = parseAppLocation(window.location.search);
  if (current.issue?.id === issue.id && current.issue.project === issue.project) {
    return;
  }

  const depth = readIssueDepth();
  const issueDepth = current.issue ? (depth > 0 ? depth + 1 : 0) : 1;
  writeLocation({ ...current, issue }, { issueDepth }, false);
}

function closeIssue(): void {
  const current = parseAppLocation(window.location.search);
  if (!current.issue || isClosingIssue) {
    return;
  }

  const depth = readIssueDepth();
  if (depth > 0) {
    isClosingIssue = true;
    window.history.go(-depth);
    return;
  }

  writeLocation({ ...current, issue: null }, { issueDepth: 0 }, true);
}

/** The app's state as kept in the address bar, so reload, Back and bookmarks work. */
export function useAppLocation(): IAppNavigation {
  const search = useSyncExternalStore(subscribe, getSearch, getSearch);
  const location = useMemo(() => parseAppLocation(search), [search]);

  return {
    location,
    navigate: useCallback(navigate, []),
    openIssue: useCallback(openIssue, []),
    closeIssue: useCallback(closeIssue, []),
  };
}
