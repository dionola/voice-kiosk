import type { Menu, MenuItem, OrderType } from "@kiosk/contracts";

export function normalize(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NUMBERS: Record<string, number> = {
  isang: 1,
  isa: 1,
  dalawang: 2,
  dalawa: 2,
  tatlong: 3,
  tatlo: 3,
  apat: 4,
  limang: 5,
  lima: 5,
  anim: 6,
  pitong: 7,
  pito: 7,
  walong: 8,
  walo: 8,
  siyam: 9,
  sampung: 10,
  sampu: 10,
};

const NOTES: Record<string, string> = {
  sibuyas: "no onions",
  onions: "no onions",
  onion: "no onions",
  gravy: "no gravy",
  rice: "no rice",
  cheese: "no cheese",
  ice: "no ice",
  drink: "no drink",
  sabaw: "no sauce",
  sauce: "no sauce",
};

const FILLERS = /\b(?:please|po|paki|order|add|addin|gusto|ko|ng|na|isang|isa|ang|mga|yung|iyong|nang|sa|with|may|para|the|nga|naman|lang|rin|din)\b/g;
const CHECKOUT = /\b(?:checkout|check out|bayaran|bayad|place order|order na|tapos na)\b/;
const STATUS = /\b(?:status|kumusta na|asan na|saan na|ready na)\b/;
const CART = /\b(?:cart|basket|tingnan|ilan na|ano na)\b/;
const REMOVE = /\b(?:remove|tanggalin|alisin|bawas)\b/;
const TAKEOUT = /\b(?:take ?out|takeaway|take away|to go)\b/;
const CONFIRM = /\b(?:confirm|confirmed|oo|opo|sige|yes)\b/;
const SPLIT = /\s*(?:,|\+|&|\band\b|\bat\b|\btapos\b)\s*/;

export type AgentAction =
  | { kind: "add"; itemId: string; quantity: number; notes: string | null }
  | { kind: "remove"; itemId: string }
  | { kind: "clarify"; query: string; options: MenuItem[] }
  | { kind: "unknown"; query: string; suggestions: MenuItem[] }
  | { kind: "checkout"; orderType: OrderType }
  | { kind: "status" }
  | { kind: "cart" };

export function normalizeQuantity(text: string): string {
  let value = normalize(text);
  for (const word of Object.keys(NUMBERS).sort((left, right) => right.length - left.length)) {
    value = value.replace(new RegExp(`\\b${word}\\b`, "g"), String(NUMBERS[word]));
  }
  return value;
}

export function extractNote(text: string): { note: string | null; rest: string } {
  const match = /\b(?:walang|without|no)\s+([a-z]+)\b/.exec(text);
  if (!match) return { note: null, rest: text };
  return {
    note: NOTES[match[1]] ?? `no ${match[1]}`,
    rest: text.replace(match[0], " "),
  };
}

export function extractQuantity(text: string): { quantity: number; rest: string } {
  const match = /\b(\d{1,2})\b/.exec(text);
  if (!match) return { quantity: 1, rest: text };
  return { quantity: Number(match[1]), rest: text.replace(match[0], " ") };
}

function cleanPhrase(text: string): string {
  return text.replace(FILLERS, " ").split(/\s+/).filter(Boolean).join(" ");
}

function scoreItem(item: MenuItem, wanted: Set<string>, query: string): number {
  const tokens = new Set(normalize([item.name, ...item.aliases].join(" ")).split(" "));
  const overlap = [...wanted].filter((token) => tokens.has(token)).length;
  return normalize(query).includes(normalize(item.name)) ? overlap + 2 : overlap;
}

export function searchMenu(menu: Menu, query: string, limit = 4): MenuItem[] {
  const wanted = new Set(normalize(query).split(" ").filter(Boolean));
  if (wanted.size === 0) return [];
  const scored: Array<{ score: number; item: MenuItem }> = [];
  for (const item of menu.items) {
    const score = scoreItem(item, wanted, query);
    if (score > 0) scored.push({ score, item });
  }
  scored.sort(
    (left, right) =>
      right.score - left.score ||
      left.item.sequence - right.item.sequence ||
      left.item.name.localeCompare(right.item.name),
  );
  return scored.slice(0, limit).map((entry) => entry.item);
}

function lookup(phrase: string, menu: Menu): AgentAction {
  const cleaned = cleanPhrase(phrase);
  const candidates = cleaned ? searchMenu(menu, cleaned) : [];
  if (candidates.length === 1) {
    return { kind: "add", itemId: candidates[0].id, quantity: 1, notes: null };
  }
  if (candidates.length === 0) {
    return { kind: "unknown", query: cleaned, suggestions: menu.items.slice(0, 3) };
  }
  if (normalize(candidates[0].name) === normalize(cleaned)) {
    return { kind: "add", itemId: candidates[0].id, quantity: 1, notes: null };
  }
  return { kind: "clarify", query: cleaned, options: candidates.slice(0, 3) };
}

function exactItem(text: string, menu: Menu): MenuItem | null {
  const wanted = normalize(text);
  return menu.items.find((item) => normalize(item.name) === wanted) ?? null;
}

function addFor(itemId: string, quantity: number, notes: string | null): AgentAction {
  return { kind: "add", itemId, quantity, notes };
}

function resolveSearch(phrase: string, menu: Menu, quantity: number, notes: string | null): AgentAction {
  const candidates = searchMenu(menu, phrase);
  if (candidates.length === 0) {
    return { kind: "unknown", query: phrase, suggestions: menu.items.slice(0, 3) };
  }
  if (candidates.length === 1 || normalize(candidates[0].name) === normalize(phrase)) {
    return addFor(candidates[0].id, quantity, notes);
  }
  return { kind: "clarify", query: phrase, options: candidates.slice(0, 3) };
}

function addAction(segment: string, menu: Menu): AgentAction {
  const { note, rest } = extractNote(segment);
  const exact = exactItem(rest, menu);
  if (exact) return addFor(exact.id, 1, note);
  const { quantity, rest: withoutQuantity } = extractQuantity(rest);
  const exactPhrase = exactItem(withoutQuantity, menu);
  if (exactPhrase) return addFor(exactPhrase.id, quantity, note);
  const phrase = cleanPhrase(withoutQuantity);
  if (!phrase) return { kind: "unknown", query: segment, suggestions: menu.items.slice(0, 3) };
  const exactCleaned = exactItem(phrase, menu);
  if (exactCleaned) return addFor(exactCleaned.id, quantity, note);
  return resolveSearch(phrase, menu, quantity, note);
}


function removeAction(text: string, menu: Menu): AgentAction {
  const found = lookup(text.replace(REMOVE, " "), menu);
  return found.kind === "add" ? { kind: "remove", itemId: found.itemId } : found;
}

function isCheckout(text: string): boolean {
  return CHECKOUT.test(text) || CONFIRM.test(text);
}

function checkoutAction(text: string): AgentAction {
  return { kind: "checkout", orderType: TAKEOUT.test(text) ? "take-out" : "dine-in" };
}

function isCartQuestion(text: string): boolean {
  return CART.test(text) && !/\d/.test(text);
}

function special(text: string, menu: Menu): AgentAction[] | null {
  if (isCheckout(text)) return [checkoutAction(text)];
  if (STATUS.test(text)) return [{ kind: "status" }];
  if (REMOVE.test(text)) return [removeAction(text, menu)];
  if (isCartQuestion(text)) return [{ kind: "cart" }];
  return null;
}

export function plan(utterance: string, menu: Menu): AgentAction[] {
  const text = normalizeQuantity(utterance);
  const handled = special(text, menu);
  if (handled) return handled;
  const segments = text.split(SPLIT).filter((segment) => segment.trim().length > 0);
  if (segments.length === 0) return [{ kind: "cart" }];
  return segments.map((segment) => addAction(segment, menu));
}
