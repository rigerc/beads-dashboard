import { act } from "react";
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
let container: HTMLElement;
let root: Root;

function Probe() {
  const { containerRef } = useIssueListNavigation(issues, onOpen);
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

  it("leaves browser chords alone", () => {
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(press("j", modifiers).defaultPrevented).toBe(false);
    }
    expect(document.activeElement).toBe(document.body);
  });
});
