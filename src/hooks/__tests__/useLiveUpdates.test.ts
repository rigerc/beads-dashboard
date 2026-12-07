import { act } from "react";
import { createRoot } from "react-dom/client";
import { jsx } from "react/jsx-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useLiveUpdates, type LiveChangeHandler } from "../useLiveUpdates";

interface IReactActEnvironment {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
}

(globalThis as IReactActEnvironment).IS_REACT_ACT_ENVIRONMENT = true;

type SocketListener = () => void;
type SocketMessageListener = (event: MessageEvent<string>) => void;

class FakeSocket {
  static readonly OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  send = vi.fn();
  onopen: SocketListener | null = null;
  onclose: SocketListener | null = null;
  onerror: SocketListener | null = null;
  onmessage: SocketMessageListener | null = null;
  close = vi.fn(() => this.onclose?.());

  constructor() {
    FakeSocket.instances.push(this);
  }

  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  receive(message: object): void {
    this.onmessage?.(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
}

interface IProbeProps {
  onChange: LiveChangeHandler;
  viewed?: string[];
}

function watchMessage(...projects: string[]): string {
  return JSON.stringify({ type: "watch-projects", projects });
}

function Probe({ onChange, viewed = [] }: IProbeProps) {
  useLiveUpdates(onChange, viewed);
  return jsx("span", {});
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
  FakeSocket.instances = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useLiveUpdates", () => {
  it("folds a burst of changes into one report and ignores other messages", () => {
    const onChange = vi.fn();
    const root = createRoot(document.createElement("div"));
    act(() => root.render(jsx(Probe, { onChange })));
    const [socket] = FakeSocket.instances;

    socket.receive({ type: "projects", projects: [] });
    socket.receive({ type: "issue-updated", project: "alpha" });
    socket.receive({ type: "project-changed", project: "beta" });
    vi.advanceTimersByTime(300);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual(new Set(["alpha", "beta"]));
    act(() => root.unmount());
  });

  it("tells the server which projects are viewed, on opening and whenever they change", () => {
    const onChange = vi.fn();
    const root = createRoot(document.createElement("div"));
    act(() => root.render(jsx(Probe, { onChange, viewed: ["alpha"] })));
    const [socket] = FakeSocket.instances;
    expect(socket.send).not.toHaveBeenCalled();

    socket.open();
    expect(socket.send).toHaveBeenLastCalledWith(watchMessage("alpha"));

    act(() => root.render(jsx(Probe, { onChange, viewed: ["beta", "alpha", "beta"] })));
    expect(socket.send).toHaveBeenLastCalledWith(watchMessage("alpha", "beta"));

    act(() => root.render(jsx(Probe, { onChange, viewed: ["alpha", "beta"] })));
    expect(socket.send).toHaveBeenCalledTimes(2);

    // A new connection hears the current list.
    socket.onclose?.();
    vi.advanceTimersByTime(1_000);
    FakeSocket.instances[1].open();
    expect(FakeSocket.instances[1].send).toHaveBeenLastCalledWith(watchMessage("alpha", "beta"));
    act(() => root.unmount());
  });

  it("reconnects, then reports that anything may have changed; unmounting stops it", () => {
    const onChange = vi.fn();
    const root = createRoot(document.createElement("div"));
    act(() => root.render(jsx(Probe, { onChange })));

    FakeSocket.instances[0].onclose?.();
    vi.advanceTimersByTime(1_000);
    expect(FakeSocket.instances).toHaveLength(2);
    FakeSocket.instances[1].open();
    vi.advanceTimersByTime(300);
    expect(onChange).toHaveBeenCalledWith(null);

    act(() => root.unmount());
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(2);
  });
});
