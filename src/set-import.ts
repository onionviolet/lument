// One validator for every route that turns rows into a study set: pasted text in the
// set editor, JSON from an agent request, and a lesson's `## Terms` section.
// Validation is all or nothing: one bad row refuses the whole import.
import { newCard, newSet, type Card, type SetData } from "./model";
import { glossaryRows, lessonTitle } from "./lesson-terms";

export const MAX_IMPORT_CARDS = 20000;
const MAX_FIELD = 20000;
const MAX_TITLE = 200;
const MAX_DESCRIPTION = 5000;

export function checkedCard(
  row: number,
  term: unknown,
  definition: unknown,
  alternatives: unknown = [],
): Card {
  if (typeof term !== "string" || typeof definition !== "string" || !term.trim() || !definition.trim())
    throw new Error(`Row ${row} needs a term and definition.`);
  if (term.length > MAX_FIELD || definition.length > MAX_FIELD)
    throw new Error(`Row ${row} is longer than ${MAX_FIELD.toLocaleString()} characters.`);
  if (!Array.isArray(alternatives) || alternatives.some((a) => typeof a !== "string"))
    throw new Error(`Row ${row} has alternatives that are not a list of text.`);
  return {
    ...newCard(),
    term: term.trim(),
    definition: definition.trim(),
    alternatives: alternatives.map((a: string) => a.trim()).filter(Boolean),
  };
}

export function checkedCount(count: number) {
  if (!count) throw new Error("No cards found.");
  if (count > MAX_IMPORT_CARDS) throw new Error("Import at most 20,000 cards at a time.");
}

function checkedText(value: unknown, label: string, max: number, required: boolean) {
  if (value === undefined && !required) return "";
  if (typeof value !== "string" || (required && !value.trim()))
    throw new Error(`The set needs a ${label}.`);
  if (value.length > max) throw new Error(`The ${label} is longer than ${max} characters.`);
  return value.trim();
}

const plain = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function extraKeys(value: Record<string, unknown>, allowed: string[]) {
  return Object.keys(value).filter((key) => !allowed.includes(key));
}

// `{ title, description?, cards: [{ term, definition, alternatives? }] }` from an agent.
export function setFromRequest(input: unknown): SetData {
  if (!plain(input)) throw new Error("Send a set as an object with a title and cards.");
  const extra = extraKeys(input, ["title", "description", "cards"]);
  if (extra.length) throw new Error(`Unknown set fields: ${extra.join(", ")}.`);
  const title = checkedText(input.title, "title", MAX_TITLE, true);
  const description = checkedText(input.description, "description", MAX_DESCRIPTION, false);
  if (!Array.isArray(input.cards)) throw new Error("The set needs a list of cards.");
  checkedCount(input.cards.length);
  const cards = input.cards.map((card, i) => {
    if (!plain(card)) throw new Error(`Row ${i + 1} must be an object with a term and definition.`);
    const unknown = extraKeys(card, ["term", "definition", "alternatives"]);
    if (unknown.length) throw new Error(`Row ${i + 1} has unknown fields: ${unknown.join(", ")}.`);
    return checkedCard(i + 1, card.term, card.definition, card.alternatives ?? []);
  });
  return { ...newSet(title), description, cards };
}

export function setPatchFromRequest(input: unknown): { setId: string; title?: string; description?: string; cards?: Card[]; expectedUpdated?: string } {
  if (!plain(input)) throw new Error("Send an update object with setId and changed fields.");
  const extra = extraKeys(input, ["setId", "title", "description", "cards", "expectedUpdated"]);
  if (extra.length) throw new Error(`Unknown update fields: ${extra.join(", ")}.`);
  if (typeof input.setId !== "string" || !input.setId.trim()) throw new Error("Choose an existing setId.");
  if (input.title === undefined && input.description === undefined && input.cards === undefined) throw new Error("Send a title, description or new cards to update.");
  const patch: ReturnType<typeof setPatchFromRequest> = { setId: input.setId };
  if (input.title !== undefined) patch.title = checkedText(input.title, "title", MAX_TITLE, true);
  if (input.description !== undefined) patch.description = checkedText(input.description, "description", MAX_DESCRIPTION, false);
  if (input.expectedUpdated !== undefined) {
    if (typeof input.expectedUpdated !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(input.expectedUpdated) || !Number.isFinite(Date.parse(input.expectedUpdated)))
      throw new Error("expectedUpdated must be the ISO updated value from list_sets.");
    patch.expectedUpdated = new Date(input.expectedUpdated).toISOString();
  }
  if (input.cards !== undefined) patch.cards = setFromRequest({ title: "New cards", cards: input.cards }).cards;
  return patch;
}

// A set from a lesson's `## Terms` rows. Aliases become accepted alternatives.
export function setFromLesson(
  markdown: string,
  path: string,
  title?: string,
  description?: string,
): SetData {
  const rows = glossaryRows(markdown);
  if (!rows.length) throw new Error("This lesson has no `## Terms` rows (term | definition | alias).");
  return setFromRequest({
    title: title?.trim() || lessonTitle(markdown, path),
    description: description ?? `Terms from ${path}`,
    cards: rows.map((row) => ({ term: row.term, definition: row.definition, alternatives: row.aliases })),
  });
}
