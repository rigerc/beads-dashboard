import { notifyCopied, notifyError } from "@/lib/toasts";

/**
 * Copies text with the Clipboard API when it is available, falling back to a hidden textarea.
 * The fallback keeps copy working on plain-HTTP LAN addresses, which are not secure contexts and
 * therefore do not expose `navigator.clipboard`.
 */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or an unavailable clipboard: try the fallback below.
    }
  }

  return copyWithTextarea(text);
}

function copyWithTextarea(text: string): boolean {
  if (typeof document.execCommand !== "function") {
    return false;
  }

  const activeElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.focus();
  textarea.select();

  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  } finally {
    textarea.remove();
    activeElement?.focus();
  }

  return copied;
}

/** Copies an issue ID and reports the outcome, so every surface gives the same feedback. */
export async function copyIssueId(id: string): Promise<void> {
  if (await copyText(id)) {
    notifyCopied(id);
    return;
  }

  notifyError(`Couldn't copy ${id}`, new Error("Clipboard access is unavailable"));
}
