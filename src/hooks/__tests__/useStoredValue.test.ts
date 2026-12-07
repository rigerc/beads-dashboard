import { act } from "react";
import { createRoot } from "react-dom/client";
import { jsx } from "react/jsx-runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useStoredValue, type StoredValueSetter } from "../useStoredValue";

interface IReactActEnvironment {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
}

(globalThis as IReactActEnvironment).IS_REACT_ACT_ENVIRONMENT = true;

const storedValues = new Map<string, string>();
let setValue: StoredValueSetter<string>;

function parse(stored: string | null): string {
  return stored ?? "fallback";
}

function Probe() {
  const [value, set] = useStoredValue("probe", parse);
  setValue = set;
  return jsx("span", { children: value });
}

beforeEach(() => {
  storedValues.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storedValues.get(key) ?? null,
    setItem: (key: string, value: string) => storedValues.set(key, value),
  });
});

describe("useStoredValue", () => {
  it("starts from the parsed stored value and stores changes", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(jsx(Probe, {})));
    expect(container.textContent).toBe("fallback");

    act(() => setValue("chosen"));

    expect(container.textContent).toBe("chosen");
    expect(storedValues.get("probe")).toBe("chosen");
    act(() => root.unmount());
  });
});
