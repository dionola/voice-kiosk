/* eslint-disable complexity -- tool loop kept in one readable file */
import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ContentBlock,
  type Message,
  type Tool,
} from "@aws-sdk/client-bedrock-runtime";
import type {
  AgentChatInput,
  AgentPreviewItem,
  AgentReply,
  CartView,
  Menu,
  MenuItem,
  OrderView,
  PricedLine,
} from "@kiosk/contracts";

import { searchMenu } from "../domain/agent";
import { newId } from "../domain/ids";
import { addLine, removeLine, updateLine, validateSelection } from "./cart";
import { loadMenu } from "./menu";
import { createOrder } from "./orders";

/**
 * Model-driven ordering agent (Amazon Bedrock, Converse tool use).
 *
 * The model never sets prices or ids it did not get from a tool. It can only call the tools below;
 * every tool is validated against the live menu (options, availability) and the same cart services
 * the UI uses. Mutations are first planned against an in-memory copy of the cart (so the voice
 * screen can preview them), then applied for real once the customer confirms.
 */

const MODEL_ID = process.env.AGENT_MODEL_ID ?? "global.amazon.nova-2-lite-v1:0";
const MAX_TURNS = 8;
const PESO = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

const SYSTEM = `You are the ordering assistant on a Jollibee-style restaurant kiosk (an independent demo).
Customers speak English, Tagalog or Taglish, often through speech recognition, so expect small errors.

Rules
- Use the tools. Never invent menu items, option ids or prices. Prices are calculated by the server.
- Find items with search_menu. Use only item ids and option ids that search_menu returned.
- "N piece" / "N pc" always names the item "N-pc. X" (for example "two piece chickenjoy" is the item 2-pc. Chickenjoy, quantity 1). Never turn a piece count into the quantity of the 1-pc item. If the item has no option for a modifier such as "spicy", put it in notes.
- Piece counts are part of the item name: "2 pc chickenjoy" is the item "2-pc. Chickenjoy" with quantity 1. Quantity is how many of that item the customer wants.
- Modifiers: if the item has a matching option group, set it through optionIds (for example "spicy" -> the Spicy Chickenjoy option, "with fries" -> the Add Fries option, "with a drink" -> the Add a Drink option). If the item has no matching option, put the request in notes (for example notes "spicy"). Drinks have a required Size option group: "large pineapple juice" is the item Pineapple Juice with its Large size option in optionIds. A drink or side that is not an option on the main item is its own menu item.
- Customers change their minds ("actually", "instead", "make it", "let's do"). Change the existing cart with update_line or remove_line. Do not add duplicates. Keep everything they did not mention. When they swap one companion for another (for example juice for fries), remove the old companion and add the new one.
- Ask a short question with ask_clarification only when the request is truly ambiguous after searching. Otherwise decide.
- Do not place the order unless the customer clearly asks to check out or pay. checkout needs the customer's spoken confirmation, which the server enforces.
- "with fries" or "with a drink" on an item that has the Add Fries / Add a Drink option group: set that option on the existing line with update_line (send the full optionIds list you want the line to end with). Prefer this over adding a separate fries or drink item. Use a separate item only when the customer names a size or product the option group does not offer.
- A correction that names a companion ("actually let's do the chickenjoy with fries") means: keep the main item, drop the companion the customer had before (remove_line on the separate drink or side), and apply the new one. Look at the current cart before deciding.
- After your tool calls, reply in one or two short sentences, in the customer's language, saying what you did. Do not state prices or totals. Speak directly to the customer ("I added…", "Okay, swapped…"). Never describe the customer in the third person, never explain your reasoning, and never write <thinking> text. Do not ask them to proceed to a total.

Example
Cart: [2-pc. Chickenjoy (notes "spicy"), Pineapple Juice (Large)]. Customer: "actually let's do the chickenjoy with fries".
Calls: remove_line(Pineapple Juice's lineId); update_line(the chickenjoy lineId, optionIds ["regular-fries"]).
Reply: "Okay, I swapped the pineapple juice for regular fries on your 2-pc. Chickenjoy."`;

const TOOLS: Tool[] = [
  {
    toolSpec: {
      name: "search_menu",
      description:
        "Search the menu by words or browse a category. Returns up to 8 items with ids, base price in pesos and the option groups each item supports.",
      inputSchema: {
        json: {
          type: "object",
          properties: {
            query: { type: "string", description: "What the customer said, e.g. 'pineapple juice large'" },
            category: { type: "string", description: "Optional category id, e.g. beverages, sides, chickenjoy" },
          },
        },
      },
    },
  },
  {
    toolSpec: {
      name: "add_item",
      description: "Add a menu item to the cart.",
      inputSchema: {
        json: {
          type: "object",
          properties: {
            itemId: { type: "string" },
            quantity: { type: "integer", minimum: 1, maximum: 20 },
            optionIds: { type: "array", items: { type: "string" } },
            notes: { type: "string", description: "Short kitchen note, e.g. 'spicy', 'no onions'" },
          },
          required: ["itemId", "quantity"],
        },
      },
    },
  },
  {
    toolSpec: {
      name: "update_line",
      description:
        "Change a cart line: quantity, the full set of optionIds (replaces the old set), or notes. Use the lineId from the cart.",
      inputSchema: {
        json: {
          type: "object",
          properties: {
            lineId: { type: "string" },
            quantity: { type: "integer", minimum: 1, maximum: 20 },
            optionIds: { type: "array", items: { type: "string" } },
            notes: { type: "string" },
          },
          required: ["lineId"],
        },
      },
    },
  },
  {
    toolSpec: {
      name: "remove_line",
      description: "Remove a line from the cart.",
      inputSchema: { json: { type: "object", properties: { lineId: { type: "string" } }, required: ["lineId"] } },
    },
  },
  {
    toolSpec: {
      name: "ask_clarification",
      description: "Ask the customer which item they mean. Offer 2 to 4 candidate item ids.",
      inputSchema: {
        json: {
          type: "object",
          properties: {
            question: { type: "string" },
            itemIds: { type: "array", items: { type: "string" } },
          },
          required: ["question", "itemIds"],
        },
      },
    },
  },
  {
    toolSpec: {
      name: "checkout",
      description: "Place the order. Only when the customer asks to check out or pay.",
      inputSchema: {
        json: {
          type: "object",
          properties: { orderType: { type: "string", enum: ["dine-in", "take-out"] } },
        },
      },
    },
  },
];

type Op =
  | { t: "add"; ref: string; itemId: string; quantity: number; optionIds: string[]; notes: string | null }
  | { t: "update"; ref: string; quantity?: number; optionIds?: string[]; notes?: string | null }
  | { t: "remove"; ref: string };

interface SimLine {
  ref: string;
  itemId: string;
  name: string;
  quantity: number;
  optionIds: string[];
  optionNames: string[];
  notes: string | null;
}

interface Plan {
  ops: Op[];
  preview: AgentPreviewItem[];
  text: string;
  clarification: MenuItem[];
  checkout: { orderType: "dine-in" | "take-out" } | null;
}

interface Deps {
  recover: (sessionId: string) => Promise<CartView>;
  empty: (sessionId: string, order: OrderView | null) => CartView;
}

// Preview and apply are two requests; the plan made at preview is reused when the customer confirms.
const planCache = new Map<string, { plan: Plan; cartVersion: number; at: number }>();
const PLAN_TTL_MS = 2 * 60 * 1000;

function cacheKey(input: AgentChatInput): string {
  return `${input.sessionId}|${input.message.trim().toLowerCase()}`;
}

function optionNamesFor(menu: Menu, item: MenuItem, optionIds: string[]): string[] {
  const names = new Map<string, string>();
  for (const groupId of item.optionGroupIds) {
    for (const option of menu.optionGroups[groupId]?.options ?? []) names.set(option.id, option.name);
  }
  return optionIds.map((id) => names.get(id) ?? id);
}

function itemSummary(menu: Menu, item: MenuItem) {
  return {
    id: item.id,
    name: item.name,
    category: item.categoryId,
    pricePesos: item.price / 100,
    optionGroups: item.optionGroupIds.map((groupId) => {
      const group = menu.optionGroups[groupId];
      return {
        id: groupId,
        name: group?.name,
        required: group?.required ?? false,
        options: (group?.options ?? []).map((option) => ({
          id: option.id,
          name: option.name,
          extraPesos: option.priceDelta / 100,
        })),
      };
    }),
  };
}

function toSim(menu: Menu, lines: PricedLine[]): SimLine[] {
  return lines.map((line) => ({
    ref: line.lineId,
    itemId: line.itemId,
    name: line.name,
    quantity: line.quantity,
    optionIds: line.optionIds,
    optionNames: line.optionNames,
    notes: line.notes,
  }));
}

function cartForModel(sim: SimLine[], menu?: Menu) {
  return sim.map((line) => {
    const item = menu?.items.find((candidate) => candidate.id === line.itemId);
    return {
      lineId: line.ref,
      itemId: line.itemId,
      name: line.name,
      quantity: line.quantity,
      selectedOptions: line.optionNames,
      selectedOptionIds: line.optionIds,
      notes: line.notes,
      canBeModifiedWith: item && menu ? itemSummary(menu, item).optionGroups : undefined,
    };
  });
}

class ToolRun {
  readonly ops: Op[] = [];
  readonly preview: AgentPreviewItem[] = [];
  clarification: MenuItem[] = [];
  checkout: { orderType: "dine-in" | "take-out" } | null = null;
  private counter = 0;

  constructor(
    private readonly menu: Menu,
    readonly sim: SimLine[],
  ) {}

  private item(itemId: string): MenuItem {
    const found = this.menu.items.find((candidate) => candidate.id === itemId);
    if (!found) throw new Error(`Unknown itemId "${itemId}". Use ids from search_menu.`);
    return found;
  }

  private line(ref: string): SimLine {
    const found = this.sim.find((candidate) => candidate.ref === ref);
    if (!found) throw new Error(`Unknown lineId "${ref}". Use a lineId from the cart.`);
    return found;
  }

  run(name: string, input: Record<string, unknown>): unknown {
    switch (name) {
      case "search_menu":
        return this.search(String(input.query ?? ""), input.category ? String(input.category) : undefined);
      case "add_item":
        return this.add(input);
      case "update_line":
        return this.update(input);
      case "remove_line":
        return this.remove(String(input.lineId ?? ""));
      case "ask_clarification":
        return this.ask(input);
      case "checkout":
        this.checkout = { orderType: input.orderType === "take-out" ? "take-out" : "dine-in" };
        return { ok: true, note: "Waiting for the customer to confirm. Tell them the order is ready to place." };
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  }

  private search(query: string, category?: string) {
    let items: MenuItem[] = [];
    if (query.trim()) items = searchMenu(this.menu, query, 8);
    if (category) {
      const inCategory = this.menu.items.filter((item) => item.categoryId === category);
      items = query.trim() ? items.filter((item) => item.categoryId === category) : inCategory.slice(0, 12);
    }
    items = items.filter((item) => item.available);
    return { items: items.slice(0, 8).map((item) => itemSummary(this.menu, item)) };
  }

  private add(input: Record<string, unknown>) {
    const item = this.item(String(input.itemId ?? ""));
    const quantity = Math.min(20, Math.max(1, Number(input.quantity ?? 1)));
    const requested = Array.isArray(input.optionIds) ? input.optionIds.map(String) : [];
    const optionIds = validateSelection(this.menu, item.id, requested);
    const notes = input.notes ? String(input.notes).slice(0, 80) : null;
    const ref = `new-${++this.counter}`;
    const optionNames = optionNamesFor(this.menu, item, optionIds);
    this.sim.push({ ref, itemId: item.id, name: item.name, quantity, optionIds, optionNames, notes });
    this.ops.push({ t: "add", ref, itemId: item.id, quantity, optionIds, notes });
    this.preview.push({ action: "add", itemId: item.id, name: item.name, quantity, notes, options: optionNames });
    return { ok: true, lineId: ref, cart: cartForModel(this.sim) };
  }

  private update(input: Record<string, unknown>) {
    const line = this.line(String(input.lineId ?? ""));
    const item = this.item(line.itemId);
    const op: Op = { t: "update", ref: line.ref };
    if (input.quantity !== undefined) op.quantity = Math.min(20, Math.max(1, Number(input.quantity)));
    if (Array.isArray(input.optionIds)) {
      op.optionIds = validateSelection(this.menu, item.id, input.optionIds.map(String));
    }
    if (input.notes !== undefined) op.notes = input.notes ? String(input.notes).slice(0, 80) : null;
    if (op.quantity !== undefined) line.quantity = op.quantity;
    if (op.optionIds) {
      line.optionIds = op.optionIds;
      line.optionNames = optionNamesFor(this.menu, item, op.optionIds);
    }
    if (op.notes !== undefined) line.notes = op.notes;
    this.ops.push(op);
    this.preview.push({
      action: "change",
      itemId: item.id,
      name: item.name,
      quantity: line.quantity,
      notes: line.notes,
      options: line.optionNames,
    });
    return { ok: true, cart: cartForModel(this.sim) };
  }

  private remove(ref: string) {
    const line = this.line(ref);
    this.sim.splice(this.sim.indexOf(line), 1);
    this.ops.push({ t: "remove", ref });
    this.preview.push({ action: "remove", itemId: line.itemId, name: line.name, quantity: 0, notes: null });
    return { ok: true, cart: cartForModel(this.sim) };
  }

  private ask(input: Record<string, unknown>) {
    const ids = Array.isArray(input.itemIds) ? input.itemIds.map(String) : [];
    this.clarification = ids
      .map((id) => this.menu.items.find((item) => item.id === id))
      .filter((item): item is MenuItem => Boolean(item))
      .slice(0, 4);
    return { ok: true };
  }
}

let client: BedrockRuntimeClient | null = null;

function bedrock(): BedrockRuntimeClient {
  client ??= new BedrockRuntimeClient({ region: process.env.AWS_REGION ?? "ap-southeast-1" });
  return client;
}

async function think(menu: Menu, cart: CartView, message: string): Promise<Plan> {
  const run = new ToolRun(menu, toSim(menu, cart.pricing.lines));
  const cartText =
    run.sim.length === 0 ? "The cart is empty." : `Current cart: ${JSON.stringify(cartForModel(run.sim, menu))}`;
  const messages: Message[] = [
    { role: "user", content: [{ text: `${cartText}\n\nCustomer said: "${message}"` }] },
  ];
  let text = "";
  for (let turn = 0; turn < MAX_TURNS; turn += 1) {
    const response = await bedrock().send(
      new ConverseCommand({
        modelId: MODEL_ID,
        system: [{ text: SYSTEM }],
        messages,
        toolConfig: { tools: TOOLS },
        inferenceConfig: { maxTokens: 700, temperature: 0 },
      }),
    );
    const content = response.output?.message?.content ?? [];
    messages.push({ role: "assistant", content });
    text = content.map((block) => block.text ?? "").join(" ").trim() || text;
    const uses = content.filter((block) => block.toolUse);
    if (response.stopReason !== "tool_use" || uses.length === 0) break;
    const results: ContentBlock[] = uses.map((block) => {
      const use = block.toolUse!;
      try {
        const output = run.run(use.name ?? "", (use.input ?? {}) as Record<string, unknown>);
        return { toolResult: { toolUseId: use.toolUseId, content: [{ json: output as never }] } };
      } catch (error) {
        return {
          toolResult: {
            toolUseId: use.toolUseId,
            status: "error" as const,
            content: [{ text: error instanceof Error ? error.message : "Tool failed" }],
          },
        };
      }
    });
    messages.push({ role: "user", content: results });
  }
  text = text.replace(/<thinking>[\s\S]*?<\/thinking>/gi, "").replace(/\s+/g, " ").trim();
  return { ops: run.ops, preview: run.preview, text, clarification: run.clarification, checkout: run.checkout };
}

function findLine(lines: PricedLine[], itemId: string, optionIds: string[], notes: string | null): PricedLine | undefined {
  const wanted = [...optionIds].sort().join(",");
  return lines.find(
    (line) => line.itemId === itemId && [...line.optionIds].sort().join(",") === wanted && line.notes === notes,
  );
}

async function applyOps(sessionId: string, ops: Op[], before: CartView): Promise<{ cart: CartView; mutations: string[] }> {
  let cart = before;
  const real = new Map<string, string>();
  const mutations: string[] = [];
  const resolve = (ref: string) => real.get(ref) ?? ref;
  for (const op of ops) {
    if (op.t === "add") {
      cart = await addLine(sessionId, {
        itemId: op.itemId,
        quantity: op.quantity,
        optionIds: op.optionIds,
        notes: op.notes,
      });
      const line = findLine(cart.pricing.lines, op.itemId, op.optionIds, op.notes);
      if (line) {
        real.set(op.ref, line.lineId);
        mutations.push(`added ${op.quantity} x ${line.name}`);
      }
    } else if (op.t === "update") {
      cart = await updateLine(sessionId, resolve(op.ref), {
        quantity: op.quantity,
        optionIds: op.optionIds,
        notes: op.notes,
      });
      mutations.push("changed an item");
    } else {
      const name = cart.pricing.lines.find((line) => line.lineId === resolve(op.ref))?.name ?? "an item";
      cart = await removeLine(sessionId, resolve(op.ref));
      mutations.push(`removed ${name}`);
    }
  }
  return { cart, mutations };
}


function describe(item: AgentPreviewItem): string {
  const extras = [...(item.options ?? []), ...(item.notes ? [item.notes] : [])];
  const base = item.quantity > 1 ? `${item.quantity} × ${item.name}` : item.name;
  return extras.length > 0 ? `${base} (${extras.join(", ")})` : base;
}

/** What happened, in the server's words. The model's own text is only used when nothing changed. */
function summarize(plan: Plan): string {
  const group = (action: AgentPreviewItem["action"]) =>
    plan.preview.filter((item) => item.action === action).map(describe);
  const parts: string[] = [];
  if (group("add").length > 0) parts.push(`Added ${group("add").join(", ")}.`);
  if (group("change").length > 0) parts.push(`Updated ${group("change").join(", ")}.`);
  if (group("remove").length > 0) parts.push(`Removed ${group("remove").join(", ")}.`);
  if (parts.length > 0) return parts.join(" ");
  const text = plan.text;
  return /\b(customer|the user)\b/i.test(text) ? "" : text;
}

function baseReply(cart: CartView, message: string, extra: Partial<AgentReply> = {}): AgentReply {
  return {
    message,
    cart,
    mutations: [],
    clarification: [],
    needsConfirmation: false,
    order: null,
    orderToken: null,
    ...extra,
  };
}

export async function agentChatLlm(input: AgentChatInput, deps: Deps): Promise<AgentReply> {
  const menu = await loadMenu();
  const cart = await deps.recover(input.sessionId);
  const key = cacheKey(input);
  const cached = planCache.get(key);
  let plan: Plan;
  if (cached && cached.cartVersion === cart.version && Date.now() - cached.at < PLAN_TTL_MS) {
    plan = cached.plan;
  } else {
    plan = await think(menu, cart, input.message);
    planCache.set(key, { plan, cartVersion: cart.version, at: Date.now() });
  }
  const clarification = plan.clarification;

  if (input.preview) {
    const total = plan.checkout ? "Ready to place the order?" : null;
    return baseReply(cart, total ?? (summarize(plan) || "I didn't catch that."), {
      preview: plan.preview,
      clarification,
      needsConfirmation: Boolean(plan.checkout),
    });
  }

  planCache.delete(key);
  const applied = await applyOps(input.sessionId, plan.ops, cart);
  if (plan.checkout) {
    if (applied.cart.pricing.lines.length === 0) {
      return baseReply(applied.cart, "Your cart is empty. Tell me what you'd like to order.");
    }
    if (!input.confirm) {
      const total = PESO.format(applied.cart.pricing.total / 100);
      return baseReply(applied.cart, `Ready to place the order for ${total}? Reply "confirm" to place it.`, {
        mutations: applied.mutations,
        needsConfirmation: true,
      });
    }
    const created = await createOrder(
      { sessionId: input.sessionId, orderType: plan.checkout.orderType, source: "agent" },
      `agent-${input.sessionId}-${applied.cart.version}`,
      newId("req"),
    );
    const total = PESO.format(applied.cart.pricing.total / 100);
    return baseReply(
      deps.empty(input.sessionId, created.order),
      `Order #${created.order.orderNumberDisplay} is placed for ${total}. Show this number at the counter and pay there.`,
      { mutations: [...applied.mutations, "checkout"], order: created.order, orderToken: created.token },
    );
  }
  const total = PESO.format(applied.cart.pricing.total / 100);
  const message = [summarize(plan), applied.mutations.length > 0 ? `Total: ${total}.` : ""].filter(Boolean).join(" ");
  return baseReply(applied.cart, message || "Your cart is unchanged.", {
    mutations: applied.mutations,
    clarification,
  });
}
