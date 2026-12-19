"use client";

// A site asked for a person (a CAPTCHA, a "checking your browser" page). Arcanus doesn't solve those or get around
// them: it stops, says so, and leaves the page in its live browser for you to clear. This is the waiting. It watches
// the live browser; when the page you were sent to is a real page again, it asks for what you asked for a second time,
// so the answer is written from the page, not from the check in front of it. The browser keeps its own profile, so the
// cookie from one tick usually lets the next pages from that site through.
import { challenge } from "@/shared/html";
import { chatLine } from "@/shared/pane";
import { browser, go } from "./client";
import { readLive } from "./live";

// ponytail: two minutes, every two seconds. Longer leaves a request hanging that you have likely given up on.
const WAIT = 120_000;
const EVERY = 2_000;

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

let watching: (() => void) | null = null;

/**
 * Wait for you to clear the check on `url`. When that page is a page again, send `again` to the chat (what you asked;
 * null to only stop waiting, for "open" requests, where seeing the page was the request). One wait at a time: a new
 * check replaces the last. `tab`: the browser tab the check is in (the one shown when omitted). Returns the way to stop
 * waiting.
 */
export function waitForPerson(url: string, again: string | null, tab?: string) {
  watching?.();
  const from = host(url);
  const ends = Date.now() + WAIT;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  const stop = () => {
    done = true;
    clearTimeout(timer);
    if (watching === stop) watching = null;
  };
  watching = stop;

  // The chat may still be finishing the reply that told you to tick the box: try for a few seconds. (Not tied to
  // `done`: waiting has stopped by now, this is what it was for.)
  const ask = async (tries = 15) => {
    for (let i = 0; i < tries; i++) {
      if (again && chatLine.send(again)) return;
      await new Promise((r) => setTimeout(r, 1_000));
    }
  };

  const tick = async () => {
    if (done) return;
    if (Date.now() > ends) return stop();
    try {
      const here = await readLive(tab); // that tab, even if you have gone to another meanwhile
      // Cleared: a page on the same site that isn't a challenge. A page not read yet (no address) is not that.
      if (here.url && host(here.url) === from && !challenge(here)) {
        stop();
        if (again) await ask();
        return;
      }
    } catch {
      /* the browser is busy or closed: look again until time is up */
    }
    timer = setTimeout(() => void tick(), EVERY);
  };
  timer = setTimeout(() => void tick(), EVERY);
  return stop;
}

/**
 * A search that came back with a search engine's check for a person (`check`, from the relay): open it in the live
 * browser, in the search engine, and wait for you to clear it; then `again` is asked once more, and the search goes
 * through the browser, which now holds the engine's cookie. False when the live browser can't show it, or the engine
 * let it through after all: the search's own results stand then.
 */
export async function showCheck(url: string, again: string): Promise<boolean> {
  const view = await go(url, { tab: "agent" }).catch(() => null);
  if (view?.kind !== "page" || !view.live || !challenge(view.page)) return false;
  waitForPerson(url, again, browser.state.active);
  return true;
}

/** The line that says so: fixed words, as wantsPerson's in brain/skills.ts. */
export const checkLine = (url: string) => `${siteOf(url)} wants to know a person is here before it searches for me. Tick the box in my browser and I'll ask again.`;

/** The site a page is on, as a sentence names it ("google.com"). */
export const siteOf = (url: string) => host(url) || "That site";
