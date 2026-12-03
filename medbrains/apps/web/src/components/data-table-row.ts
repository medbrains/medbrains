import type { KeyboardEvent, MouseEvent } from "react";

/** Controls inside a row keep their own click and key; only the row's own surface opens it. */
const ROW_CONTROLS =
  "a, button, input, select, textarea, [role='button'], [role='checkbox'], [role='menuitem']";

/**
 * The props that make a clickable row open by mouse and by keyboard: it takes
 * focus, and Enter or Space opens it (WCAG 2.1.1). A click or key on a control
 * inside the row, such as a row action button, does not also open the row.
 */
export function rowActivation(open: (() => void) | undefined) {
  if (!open) return {};
  /** True when the event landed on the row itself, not on a control inside it. */
  const fromRow = (event: { target: EventTarget; currentTarget: EventTarget }) => {
    const control = (event.target as HTMLElement).closest(ROW_CONTROLS);
    return !control || control === event.currentTarget;
  };
  return {
    "data-clickable": "true",
    tabIndex: 0,
    onClick: (event: MouseEvent) => {
      if (fromRow(event)) open();
    },
    onKeyDown: (event: KeyboardEvent) => {
      if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) {
        event.preventDefault();
        open();
      }
    },
  };
}
