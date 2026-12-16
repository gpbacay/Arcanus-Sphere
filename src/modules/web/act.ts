"use client";

// Arcanus using its own browser, as Nod's agent uses its Chromium: "click Sign in", "type cats", "press enter", "scroll
// down", "go back", "read the page" act on the page in the live browser shown in the search engine. The same commands
// work in an app on this computer (device); brain sends them here when the browser is what Arcanus used last.
// Each is one action that you asked for. A click is a real mouse press at the middle of what was named (the server's
// locate), so pages take it as yours. Clicking something that sends, deletes, pays or signs in asks you first.
import type { Command } from "@/modules/device";
import type { ThoughtStep } from "@/shared/ui/chain-of-thought";
import { pickTab, newTab, browser } from "./client";
import { liveInput, liveNav, liveSize, locateLive, readLive } from "./live";

export type Acted = { step: ThoughtStep; reply?: string; facts?: string[]; source?: string };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The xdotool key names device/command.ts reads ("Return", "Page_Down", "ctrl+s") as the browser takes them.
const KEYS: Record<string, [key: string, code: number, text?: string]> = {
  Return: ["Enter", 13, "\r"], Escape: ["Escape", 27], Tab: ["Tab", 9], BackSpace: ["Backspace", 8], Delete: ["Delete", 46], space: [" ", 32, " "],
  Up: ["ArrowUp", 38], Down: ["ArrowDown", 40], Left: ["ArrowLeft", 37], Right: ["ArrowRight", 39], Home: ["Home", 36], End: ["End", 35], Page_Up: ["PageUp", 33], Page_Down: ["PageDown", 34],
};
const MODIFIER: Record<string, number> = { alt: 1, ctrl: 2, cmd: 4, super: 4, shift: 8 };

async function press(spec: string) {
  const parts = spec.split("+");
  const name = parts.pop()!;
  const modifiers = parts.reduce((m, p) => m | (MODIFIER[p.toLowerCase()] ?? 0), 0);
  const [key, keyCode, typed] = KEYS[name] ?? (/^F\d{1,2}$/.test(name) ? [name, 111 + Number(name.slice(1))] : [name, name.toUpperCase().charCodeAt(0), name]);
  const text = modifiers & ~8 ? undefined : typed; // ctrl+s types nothing
  const code = key.length === 1 ? (/\d/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`) : key;
  await liveInput({ action: "key", type: text ? "keyDown" : "rawKeyDown", key, code, keyCode, modifiers, text });
  await liveInput({ action: "key", type: "keyUp", key, code, keyCode, modifiers });
}

async function click(x: number, y: number, how?: "double" | "right") {
  const button = how === "right" ? "right" : "left";
  const clickCount = how === "double" ? 2 : 1;
  await liveInput({ action: "mouse", type: "mouseMoved", x, y, button: "none", buttons: 0 }); // a hover menu opens first
  await liveInput({ action: "mouse", type: "mousePressed", x, y, button, buttons: button === "right" ? 2 : 1, clickCount });
  await liveInput({ action: "mouse", type: "mouseReleased", x, y, button, buttons: 0, clickCount });
}

/** Where the page is after an action, said back: a click that loads a page lands somewhere new. */
async function after(did: string, step: ThoughtStep): Promise<Acted> {
  await pause(900);
  const page = await readLive().catch(() => null);
  return { step: { ...step, results: [...(step.results ?? []), ...(page ? [page.url] : [])] }, reply: page?.title ? `${did} Now on ${page.title}.` : did };
}

/**
 * Carry out `command` on the page shown in the live browser. Null for what isn't for a page (opening an app, this
 * computer's specs): the device does those. `risky`: whether a click's name is one to ask about first. `guard` throws
 * once the turn is over (brain think).
 */
export async function actOnPage(command: Command, risky: (name: string) => boolean, guard: () => void): Promise<Acted | null> {
  const where = "my browser";
  if (command.kind === "read") {
    const page = await readLive();
    return { step: { label: "Read the page", description: `${where} · ${page.title}`, results: [page.url] }, facts: [page.text.slice(0, 4000)], source: `The web page "${page.title}" (${page.url})` };
  }
  if (command.kind === "click") {
    const found = await locateLive(command.target, command.role ?? "");
    if (!found) return { step: { label: "Looked for it", description: `${where} · nothing named "${command.target}"` }, reply: `I don't see "${command.target}" on this page.` };
    const name = found.label || command.target;
    if (command.how !== "right" && risky(name) && !window.confirm(`Click "${name}" on this page? It may send, delete, pay or sign in.`)) {
      return { step: { label: "Left it alone", description: "You said no" }, reply: "Okay, I won't." };
    }
    guard();
    await click(found.x, found.y, command.how);
    return after(`Clicked "${name}".`, { label: command.how === "double" ? "Double-clicked" : command.how === "right" ? "Right-clicked" : "Clicked", description: `${where} · a real mouse click`, results: [name] });
  }
  if (command.kind === "type") {
    // "type cats into search": the field named, else the one in focus, else the page's search box.
    // "type cats and press enter" sends it too.
    const send = /\s+(?:and|then)\s+(?:press\s+enter|hit\s+enter|search|submit|send)$/i;
    const text = command.text.replace(send, "");
    const found = await locateLive(command.app ?? "", "field");
    // A field named that isn't on the page is likely an app's ("type hi into notepad"): the device takes it.
    if (!found?.field) return command.app ? null : { step: { label: "Looked for a field", description: where }, reply: "I don't see a box to type in on this page." };
    guard();
    await click(found.x, found.y);
    await liveInput({ action: "text", text });
    const step = { label: "Typed", description: `${where} · into ${found.label || "the field"}`, results: [text] };
    if (text === command.text) return { step, reply: `Typed "${text}". Say "press enter" to send it.` };
    await press("Return");
    return after(`Typed "${text}" and pressed Enter.`, step);
  }
  if (command.kind === "key") {
    guard();
    await press(command.key);
    return after(`Pressed ${command.key === "Return" ? "Enter" : command.key}.`, { label: "Pressed a key", description: where, results: [command.key] });
  }
  if (command.kind === "scroll") {
    const { width, height } = liveSize();
    const step = Math.round((command.direction === "left" || command.direction === "right" ? width : height) * 0.8 * (command.pages ?? 1));
    const [dx, dy] = command.direction === "down" ? [0, step] : command.direction === "up" ? [0, -step] : command.direction === "right" ? [step, 0] : [-step, 0];
    guard();
    await liveInput({ action: "mouse", type: "mouseWheel", x: Math.round(width / 2), y: Math.round(height / 2), deltaX: dx, deltaY: dy });
    return { step: { label: "Scrolled", description: where, results: [command.direction] }, reply: `Scrolled ${command.direction}.` };
  }
  if (command.kind === "shortcut") {
    guard();
    if (command.name === "back" || command.name === "forward" || command.name === "reload") {
      await liveNav(command.name);
      return after(command.name === "reload" ? "Reloaded it." : `Went ${command.name}.`, { label: `Went ${command.name}`, description: where });
    }
    if (command.name === "new tab") {
      newTab();
      return { step: { label: "Opened a tab", description: where }, reply: "Opened a new tab." };
    }
    const { tabs, active } = browser.state;
    const at = tabs.findIndex((t) => t.id === active);
    const to = tabs[(at + (command.name === "next tab" ? 1 : -1) + tabs.length) % tabs.length];
    if (to) pickTab(to.id);
    return { step: { label: "Switched tabs", description: where, results: to ? [to.title] : [] }, reply: to ? `Now on ${to.title}.` : "There's no other tab." };
  }
  return null;
}
