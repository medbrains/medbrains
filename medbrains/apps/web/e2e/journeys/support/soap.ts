/**
 * The note writer's sections, as a clinician finds them (SoapWriter.tsx).
 * Each section is headed by its full name, "Plan (treatment, advice,
 * follow-up)", and on a screen 1200px or wider, which every E2E project
 * uses, the sections sit in tabs: only the front tab's editor can be clicked.
 */
import type { Locator, Page } from "@playwright/test";

/** Escapes a section title for use inside a regular expression. */
function literal(title: string): string {
  return title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A section's editor, under its title with or without the hint in brackets. */
export function noteSection(scope: Page | Locator, title: string): Locator {
  return scope.getByRole("textbox", { name: new RegExp(`^${literal(title)}( \\(.*\\))?$`) });
}

/** The "includes accepted AI text" mark beside a section's heading. */
export function aiMark(scope: Page | Locator, title: string): Locator {
  return scope.getByLabel(new RegExp(`^${literal(title)}( \\(.*\\))? includes accepted AI text$`));
}

/** Brings a section's tab to the front; its tab reads "Plan Written" or "Plan Empty". */
export async function openNoteSection(scope: Page | Locator, title: string): Promise<void> {
  await scope
    .getByRole("tab", { name: new RegExp(`^${literal(title)} (Written|Empty)$`) })
    .last()
    .click();
}

/** Types into a section of the note being written, its tab brought forward first. */
export async function writeNoteSection(
  scope: Page | Locator,
  title: string,
  text: string,
): Promise<void> {
  await openNoteSection(scope, title);
  await noteSection(scope, title).last().click();
  const page = "keyboard" in scope ? scope : scope.page();
  await page.keyboard.type(text);
}
