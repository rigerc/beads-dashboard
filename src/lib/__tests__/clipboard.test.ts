import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { copyIssueId, copyText } from "../clipboard";
import { toastManager } from "../toasts";

const originalExecCommand = document.execCommand;

function setClipboard(value: unknown): void {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value });
}

function setExecCommand(value: unknown): void {
  Object.defineProperty(document, "execCommand", { configurable: true, value });
}

beforeEach(() => {
  setClipboard(undefined);
  setExecCommand(vi.fn(() => true));
});

afterEach(() => {
  setClipboard(undefined);
  setExecCommand(originalExecCommand);
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("copyText", () => {
  it("uses the Clipboard API when it is available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });

    await expect(copyText("ALPHA-101")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("ALPHA-101");
  });

  it("falls back to the textarea when the Clipboard API rejects", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    const execCommand = vi.fn(() => true);
    setClipboard({ writeText });
    setExecCommand(execCommand);

    await expect(copyText("ALPHA-101")).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("removes the fallback textarea and restores focus", async () => {
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();

    await copyText("ALPHA-101");

    expect(document.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("returns false when neither path can copy", async () => {
    setExecCommand(vi.fn(() => false));

    await expect(copyText("ALPHA-101")).resolves.toBe(false);
  });
});

describe("copyIssueId", () => {
  it("confirms a successful copy", async () => {
    const addToast = vi.spyOn(toastManager, "add");
    setClipboard({ writeText: vi.fn().mockResolvedValue(undefined) });

    await copyIssueId("ALPHA-101");

    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Copied ALPHA-101" }));
  });

  it("reports a copy that could not be completed", async () => {
    const addToast = vi.spyOn(toastManager, "add");
    vi.spyOn(console, "error").mockImplementation(() => {});
    setExecCommand(vi.fn(() => false));

    await copyIssueId("ALPHA-101");

    expect(addToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't copy ALPHA-101", type: "error" }));
  });
});
