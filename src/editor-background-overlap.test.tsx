import { beforeEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { blank, newCard, newSet, type SetData } from "./model";
import { editCard } from "./card-demand";
const mocks = vi.hoisted(() => ({ media: vi.fn(), states: [] as unknown[] }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), useState: (initial: unknown) => [mocks.states.length ? mocks.states.shift() : initial, vi.fn()] }));
vi.mock("./db", async (original) => ({ ...(await original<typeof import("./db")>()), storeMedia: mocks.media }));
import Editor, { Importer } from "./Editor";

beforeEach(() => { mocks.media.mockReset(); mocks.states = []; });
function nodes(value: unknown): ReactElement<any>[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const element = value as ReactElement<any>;
  return [element, ...nodes(element.props.children)];
}
function fixture(importing = false) {
  const card = { ...newCard(), id: "learner", term: "Original term", definition: "Original definition" };
  const set: SetData = { ...newSet("Learner set"), id: "set", cards: [card] };
  let latest = set;
  mocks.states = [importing, false, 0];
  const tree = Editor({ set, w: { ...blank(), sets: [set] }, updateLatest: (_id, fn) => { latest = fn(latest); }, back: vi.fn(), study: vi.fn(), notify: vi.fn() });
  return { tree, read: () => latest, background: (fn: (s: SetData) => SetData) => { latest = fn(latest); } };
}

it("finishes an old image callback against the latest card without losing a background append or learner edits", async () => {
  const f = fixture();
  let finish!: (ref: string) => void;
  mocks.media.mockReturnValue(new Promise<string>((resolve) => { finish = resolve; }));
  const image = nodes(f.tree).find((node) => node.type === "input" && node.props.type === "file")!;
  const pending = image.props.onChange({ target: { files: [{ type: "image/png", size: 1 }] } });
  const appended = { ...newCard(), id: "agent-card", term: "Agent term", definition: "Agent definition" };
  f.background((set) => ({ ...set, description: "New background description", cards: [editCard(set.cards[0], { term: "Intervening learner text" }), appended] }));
  finish("lumen-blob:" + "a".repeat(64));
  await pending;
  expect(f.read().cards).toHaveLength(2);
  expect(f.read().cards[0]).toMatchObject({ term: "Intervening learner text", termImage: "lumen-blob:" + "a".repeat(64), revision: 3 });
  expect(f.read().cards[1]).toBe(appended);
  expect(f.read().description).toBe("New background description");
});

it("applies a pending import to latest cards and applies old metadata handlers as patches", () => {
  const f = fixture(true);
  const importer = nodes(f.tree).find((node) => node.type === Importer)!;
  const appended = { ...newCard(), id: "agent-card", term: "Agent term", definition: "Agent definition" };
  f.background((set) => ({ ...set, cards: [...set.cards, appended] }));
  const imported = { ...newCard(), id: "imported", term: "Import term", definition: "Import definition" };
  importer.props.add([imported]);
  const title = nodes(f.tree).find((node) => node.type === "input" && node.props.className === "title-input")!;
  title.props.onChange({ target: { value: "New title" } });
  expect(f.read().cards.map((card) => card.id)).toEqual(["learner", "agent-card", "imported"]);
  expect(f.read().title).toBe("New title");
});

it("does not resurrect a deleted card when its earlier async image read finishes", async () => {
  const f = fixture();
  let finish!: (ref: string) => void;
  mocks.media.mockReturnValue(new Promise<string>((resolve) => { finish = resolve; }));
  const image = nodes(f.tree).find((node) => node.type === "input" && node.props.type === "file")!;
  const pending = image.props.onChange({ target: { files: [{ type: "image/png", size: 1 }] } });
  f.background((set) => ({ ...set, cards: [] }));
  finish("lumen-blob:" + "b".repeat(64));
  await pending;
  expect(f.read().cards).toEqual([]);
});
