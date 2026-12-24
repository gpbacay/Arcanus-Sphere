"use client";

// The order you put the Artifacts' tabs in, kept on this device (shared/tab-order.ts works it out).
import { Store } from "@/shared/store";
import { kept } from "@/shared/tab-order";

const KEY = "arcanus_tabs_v1";
/** Their keys. Empty until you move one: then they are as Arcanus lays them out. */
export const tabOrder = new Store<{ keys: string[] }>({ keys: [] });

/** The order from the last visit. Called once the page is up: the server that draws it first has no storage. */
export function restoreTabOrder() {
  try {
    const keys: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    // "file:…" is an open file's, from when those were tabs here: they are the code editor's now.
    if (Array.isArray(keys)) tabOrder.set({ keys: keys.filter((k): k is string => typeof k === "string" && !k.startsWith("file:")) });
  } catch {
    /* storage blocked: the order it came with */
  }
}

/** Keep this order, or with none go back to the one Arcanus came with. */
export function keepTabOrder(order: string[]) {
  const keys = order.length ? kept(order, tabOrder.state.keys) : [];
  tabOrder.set({ keys });
  try {
    if (keys.length) localStorage.setItem(KEY, JSON.stringify(keys));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: it lasts until the next visit */
  }
}
