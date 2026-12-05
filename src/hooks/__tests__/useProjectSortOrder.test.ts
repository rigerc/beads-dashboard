import { act } from "react";
import { createRoot } from "react-dom/client";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ProjectSortOrderChangeHandler } from "../../lib/sortProjects";
import { useProjectSortOrder } from "../useProjectSortOrder";

interface IReactActEnvironment {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
}

// Lets React's act() flush updates without Testing Library. (Hook tests live in .ts files here, so elements are
// built with the JSX runtime functions that JSX syntax compiles to.)
(globalThis as IReactActEnvironment).IS_REACT_ACT_ENVIRONMENT = true;

interface IProbeProps {
  id: string;
  onSetter?: (setSortOrder: ProjectSortOrderChangeHandler) => void;
}

function Probe({ id, onSetter }: IProbeProps) {
  const [sortOrder, setSortOrder] = useProjectSortOrder();
  onSetter?.(setSortOrder);
  return jsx("span", { "data-probe": id, children: sortOrder });
}

const storedValues = new Map<string, string>();
const containers: HTMLElement[] = [];

beforeEach(() => {
  // This jsdom setup has no localStorage; give the hook an in-memory one.
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storedValues.get(key) ?? null,
    setItem: (key: string, value: string) => storedValues.set(key, value),
  });
});

afterEach(() => {
  containers.splice(0).forEach((container) => container.remove());
  storedValues.clear();
  vi.unstubAllGlobals();
});

describe("useProjectSortOrder", () => {
  it("shares one order between consumers and persists it", () => {
    const container = document.createElement("div");
    containers.push(container);
    document.body.append(container);

    let setSortOrder: ProjectSortOrderChangeHandler = () => {};
    const root = createRoot(container);
    act(() => {
      root.render(
        jsxs(Fragment, {
          children: [
            jsx(Probe, { id: "a", onSetter: (setter) => (setSortOrder = setter) }, "a"),
            jsx(Probe, { id: "b" }, "b"),
          ],
        }),
      );
    });

    expect(container.querySelector('[data-probe="a"]')?.textContent).toBe("name-asc");

    act(() => setSortOrder("issues-desc"));

    expect(container.querySelector('[data-probe="a"]')?.textContent).toBe("issues-desc");
    expect(container.querySelector('[data-probe="b"]')?.textContent).toBe("issues-desc");
    expect(storedValues.get("projectSortOrder")).toBe("issues-desc");

    act(() => root.unmount());
  });
});
