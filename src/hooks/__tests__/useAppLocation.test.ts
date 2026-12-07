import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { jsx } from "react/jsx-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAppLocation, type IAppNavigation } from "../useAppLocation";

interface IReactActEnvironment {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
}

(globalThis as IReactActEnvironment).IS_REACT_ACT_ENVIRONMENT = true;

let navigation: IAppNavigation;
let root: Root;

function Probe() {
  navigation = useAppLocation();
  return jsx("span", {});
}

type Action = () => void;

async function goBackAndWait(action: Action): Promise<void> {
  await act(async () => {
    const popped = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
    action();
    await popped;
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  root = createRoot(document.createElement("div"));
  act(() => root.render(jsx(Probe, {})));
});

afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
});

describe("useAppLocation", () => {
  it("closes a panel opened here by going back past every linked issue", async () => {
    act(() => navigation.openIssue({ project: "alpha", id: "A-1" }));
    act(() => navigation.openIssue({ project: "alpha", id: "A-2" }));
    expect(navigation.location.issue?.id).toBe("A-2");

    const go = vi.spyOn(window.history, "go");
    await goBackAndWait(() => {
      navigation.closeIssue();
      // A second close before the first lands must not go back again.
      navigation.closeIssue();
    });

    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(-2);
    expect(navigation.location.issue).toBeNull();
  });

  it("closes a followed link in place instead of leaving the app", () => {
    act(() => {
      window.history.replaceState(null, "", "/?issue=A-1&issueProject=alpha");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    const go = vi.spyOn(window.history, "go");

    act(() => navigation.closeIssue());

    expect(go).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });
});
