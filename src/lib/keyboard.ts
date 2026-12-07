/** Marks the issue detail panel, whose own shortcuts stay active while it holds focus. */
export const ISSUE_DETAIL_ATTRIBUTE = "data-issue-detail";

const TEXT_ENTRY_SELECTOR = 'input, textarea, select, [contenteditable="true"]';
const LAYER_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const ACTIVATABLE_SELECTOR = 'button, a[href], [role="button"], summary';

function targetElement(event: KeyboardEvent): Element | null {
  return event.target instanceof Element ? event.target : null;
}

export function isTextEntryTarget(event: KeyboardEvent): boolean {
  return Boolean(targetElement(event)?.closest(TEXT_ENTRY_SELECTOR));
}

/** True when Enter already does something on the focused element. */
export function isActivatableTarget(event: KeyboardEvent): boolean {
  return Boolean(targetElement(event)?.closest(ACTIVATABLE_SELECTOR));
}

/**
 * True when a single-key shortcut must leave the event alone: browser and system chords (Ctrl+R, Cmd+P),
 * keys something else already handled, typing, and keys aimed at a dialog or menu other than issue details.
 */
export function isShortcutBlocked(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isTextEntryTarget(event)) {
    return true;
  }

  const layer = targetElement(event)?.closest(LAYER_SELECTOR);
  return Boolean(layer) && !layer?.hasAttribute(ISSUE_DETAIL_ATTRIBUTE);
}

/** True while any dialog or menu is open; shortcuts that act on the page behind it should wait. */
export function hasOpenLayer(): boolean {
  return document.querySelector(LAYER_SELECTOR) !== null;
}
