import { useEffect, useRef } from "react";

import { createWebSocket } from "../lib/api";

const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000];
// One change often produces several messages; they are folded into one refresh.
const COALESCE_MS = 250;

const CHANGE_MESSAGE_TYPES = new Set([
  "projects-refreshed",
  "project-changed",
  "issue-created",
  "issue-updated",
  "issue-deleted",
]);

/** Names of the changed projects, or null when anything may have changed. */
export type ChangedProjects = ReadonlySet<string> | null;
export type LiveChangeHandler = (projects: ChangedProjects) => void;

interface IChangeMessage {
  type: string;
  project?: string;
}

function isChangeMessage(data: unknown): data is IChangeMessage {
  return (
    typeof data === "object" &&
    data !== null &&
    "type" in data &&
    typeof data.type === "string" &&
    CHANGE_MESSAGE_TYPES.has(data.type)
  );
}

/**
 * Listens on the server's WebSocket and reports changes, reconnecting for as long as it is mounted. The
 * server only looks for changes made outside the dashboard in `viewedProjects`.
 */
export function useLiveUpdates(onChange: LiveChangeHandler, viewedProjects: readonly string[]): void {
  const onChangeRef = useRef(onChange);
  const socketRef = useRef<WebSocket | null>(null);
  const watchMessage = JSON.stringify({ type: "watch-projects", projects: [...new Set(viewedProjects)].sort() });
  const watchMessageRef = useRef(watchMessage);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // A socket that is still connecting sends the latest message once it opens.
  useEffect(() => {
    watchMessageRef.current = watchMessage;
    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(watchMessage);
    }
  }, [watchMessage]);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let isDisposed = false;
    let failedAttempts = 0;
    let reconnectTimer: number | undefined;
    let flushTimer: number | undefined;
    let pendingProjects = new Set<string>();
    let isEverythingPending = false;

    function flush(): void {
      flushTimer = undefined;
      const projects = isEverythingPending ? null : pendingProjects;
      pendingProjects = new Set();
      isEverythingPending = false;
      onChangeRef.current(projects);
    }

    function queueChange(project: string | undefined): void {
      if (project) {
        pendingProjects.add(project);
      } else {
        isEverythingPending = true;
      }
      flushTimer ??= window.setTimeout(flush, COALESCE_MS);
    }

    function connect(): void {
      socket = createWebSocket((data) => {
        if (isChangeMessage(data)) {
          queueChange(data.project);
        }
      });
      socketRef.current = socket;
      socket.onopen = () => {
        socket?.send(watchMessageRef.current);
        // Changes made while disconnected were never announced.
        if (failedAttempts > 0) {
          queueChange(undefined);
        }
        failedAttempts = 0;
      };
      socket.onclose = () => {
        if (isDisposed) {
          return;
        }

        const delay = RECONNECT_DELAYS_MS[Math.min(failedAttempts, RECONNECT_DELAYS_MS.length - 1)];
        failedAttempts += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    }

    connect();

    return () => {
      isDisposed = true;
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(flushTimer);
      socket?.close();
    };
  }, []);
}
