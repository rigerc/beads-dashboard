import { useCallback, useSyncExternalStore } from "react";

import {
  DEFAULT_PROJECT_SORT_ORDER,
  isProjectSortOrder,
  type ProjectSortOrder,
  type ProjectSortOrderChangeHandler,
} from "../lib/sortProjects";

const STORAGE_KEY = "projectSortOrder";

type SortOrderListener = () => void;
type Unsubscribe = () => void;
type ProjectSortOrderState = [sortOrder: ProjectSortOrder, setSortOrder: ProjectSortOrderChangeHandler];

// One shared value, so the desktop sidebar and the mobile navigation sheet always show the same order.
const listeners = new Set<SortOrderListener>();
let currentSortOrder: ProjectSortOrder = readStoredSortOrder();

function readStoredSortOrder(): ProjectSortOrder {
  try {
    const storedValue = typeof localStorage === "undefined" ? null : localStorage.getItem(STORAGE_KEY);
    return isProjectSortOrder(storedValue) ? storedValue : DEFAULT_PROJECT_SORT_ORDER;
  } catch {
    // Storage can be unavailable (private windows, blocked site data); fall back to the default.
    return DEFAULT_PROJECT_SORT_ORDER;
  }
}

function subscribe(listener: SortOrderListener): Unsubscribe {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): ProjectSortOrder {
  return currentSortOrder;
}

function getServerSnapshot(): ProjectSortOrder {
  return DEFAULT_PROJECT_SORT_ORDER;
}

export function useProjectSortOrder(): ProjectSortOrderState {
  const sortOrder = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setSortOrder = useCallback((order: ProjectSortOrder) => {
    currentSortOrder = order;
    try {
      localStorage.setItem(STORAGE_KEY, order);
    } catch {
      // Keep the in-memory choice for this session when storage is unavailable.
    }
    listeners.forEach((listener) => listener());
  }, []);

  return [sortOrder, setSortOrder];
}
