import { act, useMemo } from "react";
import { createRoot, type Root } from "react-dom/client";
import { jsx } from "react/jsx-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getIssueKey, ISSUE_KEY_ATTRIBUTE } from "../../lib/issueListView";
import type { ISsue } from "../../types";
import { useIssueListNavigation } from "../useIssueListNavigation";

interface IReactActEnvironment {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
}

(globalThis as IReactActEnvironment).IS_REACT_ACT_ENVIRONMENT = true;

const issues = ["A-1", "A-2"].map((id) => ({ id, project: "alpha" }) as ISsue);
const onOpen = vi.fn();
const onCopy = vi.fn();
let container: HTMLElement;
let root: Root;

function Probe() {
  const { containerRef } = useIssueListNavigation(issues, onOpen, undefined, onCopy);
  return jsx("div", {
    ref: containerRef,
    children: issues.map((issue) =>
      jsx("button", { [ISSUE_KEY_ATTRIBUTE]: getIssueKey(issue), children: issue.id }, issue.id),
    ),
  });
}

function press(key: string, modifiers: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers });
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  return event;
}

beforeEach(() => {
  // jsdom does not implement scrolling.
  Element.prototype.scrollIntoView = vi.fn();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  act(() => root.render(jsx(Probe, {})));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  onOpen.mockReset();
  onCopy.mockReset();
});

describe("useIssueListNavigation", () => {
  it("moves focus through the rows and opens the focused one", () => {
    press("j");
    expect(document.activeElement?.textContent).toBe("A-1");
    press("j");
    press("j");
    expect(document.activeElement?.textContent).toBe("A-2");
    press("k");
    expect(document.activeElement?.textContent).toBe("A-1");
    press("o");
    expect(onOpen).toHaveBeenCalledWith(issues[0]);
  });

  it("copies the focused issue with c", () => {
    press("j");

    const event = press("c");

    expect(onCopy).toHaveBeenCalledWith(issues[0]);
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves c alone without a focused issue and with browser chords", () => {
    expect(press("c").defaultPrevented).toBe(false);

    press("j");
    press("c", { ctrlKey: true });
    press("c", { metaKey: true });
    press("c", { altKey: true });

    expect(onCopy).not.toHaveBeenCalled();
  });

  it("leaves browser chords alone", () => {
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(press("j", modifiers).defaultPrevented).toBe(false);
    }
    expect(document.activeElement).toBe(document.body);
  });
});

const epic = { id: "E-1", project: "alpha" } as ISsue;
const child = { id: "E-2", project: "alpha", parent: "E-1" } as ISsue;
const onToggle = vi.fn();
let expanded = false;

function EpicProbe() {
  const toggling = useMemo(
    () => ({
      canToggle: (issue: ISsue) => issue.id === "E-1",
      isExpanded: () => expanded,
      onToggle,
    }),
    [],
  );
  const { containerRef } = useIssueListNavigation([epic, child], onOpen, toggling);
  return jsx("div", {
    ref: containerRef,
    children: [epic, child].map((issue) =>
      jsx("button", { [ISSUE_KEY_ATTRIBUTE]: getIssueKey(issue), children: issue.id }, issue.id),
    ),
  });
}

describe("useIssueListNavigation and epics", () => {
  beforeEach(() => {
    act(() => root.unmount());
    container.remove();
    expanded = false;
    onToggle.mockReset();
    container = document.body.appendChild(document.createElement("div"));
    root = createRoot(container);
    act(() => root.render(jsx(EpicProbe, {})));
  });

  it("expands with → and collapses a child's epic with ←", () => {
    press("j");
    expect(document.activeElement?.textContent).toBe("E-1");

    press("ArrowRight");
    expect(onToggle).toHaveBeenCalledWith(epic);

    expanded = true;
    press("j");
    expect(document.activeElement?.textContent).toBe("E-2");

    press("ArrowLeft");
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(onToggle).toHaveBeenLastCalledWith(epic);
    expect(document.activeElement?.textContent).toBe("E-1");
  });

  it("leaves → and ← alone when there is no epic to toggle", () => {
    expect(press("ArrowRight").defaultPrevented).toBe(false);
    expect(press("ArrowLeft").defaultPrevented).toBe(false);
    expect(onToggle).not.toHaveBeenCalled();
    expect(press("ArrowLeft", { ctrlKey: true }).defaultPrevented).toBe(false);
  });
});
