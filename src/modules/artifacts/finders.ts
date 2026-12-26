// What the chat's bar (shared/bar.ts) finds in the artifacts that are files: AR projects, what is in them and what can be
// made in the AR Engine; places on the world map; files, this computer and the web in the search engine. The Graph Engine is app code and offers its own (workspace/NoteGraph.tsx).
import { formatKm, MAP, suggestPlaces } from "@/modules/location";
import { PLANNER } from "@/modules/planner";
import { engine, findTyped, opensAddress, runSearch } from "@/modules/search";
import { SEARCH } from "@/modules/web";
import { showInBar, type Finder } from "@/shared/bar";
import { AR_ENGINE } from "@/shared/pane";
import { Store } from "@/shared/store";
import { goStudio, studioHits } from "./studio";

/** What the bar asks of a page: to find words, or the very thing offered for them, as its own field would; or to clear
 *  that field. `n` counts them, so a page tells a new one from the one it did. */
export type BarAsk = { n: number; to: string; kind: "find" | "type" | "clear"; text: string; hit?: unknown };
export const barAsk = new Store<{ ask: BarAsk | null }>({ ask: null });
const relay = (to: string, kind: BarAsk["kind"], text = "", hit?: unknown) => barAsk.set({ ask: { n: (barAsk.state.ask?.n ?? 0) + 1, to, kind, text, hit } });

/** What the Planner's bar does on the tab open there, as the page says with its place (bridge.ts). `does`: what Enter does
 *  with your words besides asking, "" for nothing; `also`: a second thing it can do with them. */
export const plannerField = { does: "", first: false, also: "" };

/** The search engine's words, looked for among the files as they are typed, as its own field does. */
function searchTyped(query: string) {
  engine.set({ query });
  findTyped();
}

export const FINDERS: Record<string, Finder> = {
  // The page does the work, with the same words its own field would have been given.
  [PLANNER]: {
    own: () => (plannerField.does ? { detail: plannerField.does, icon: plannerField.does.startsWith("Find") ? "search" : "add", first: plannerField.first } : null),
    hits: (text) => (plannerField.also ? [{ id: "also", label: text, detail: plannerField.also, icon: "thought" }] : []),
    typed: (text) => relay(PLANNER, "type", text),
    go: (text, hit) => relay(PLANNER, "find", text.slice(0, 2000), hit ? "also" : undefined),
    clear: () => relay(PLANNER, "clear"),
  },
  // What is gone to is on the page then: the bar is empty again, for what comes next.
  [AR_ENGINE]: {
    hits: studioHits,
    go: (_, hit) => {
      showInBar(AR_ENGINE, { text: "", filled: false });
      if (hit) goStudio(hit.data);
    },
    clear: () => undefined,
  },
  // The page does the searching: it says what it is doing, and what it didn't find, on its card.
  [MAP]: {
    hits: async (text, paused) => {
      if (text.length < 2) return [];
      const found = await suggestPlaces(text.slice(0, 80), paused);
      return found.map((p) => ({ id: `${p.lat},${p.lon},${p.name}`, label: p.name, detail: p.detail, far: p.km === null ? undefined : formatKm(p.km), icon: "place", data: p }));
    },
    own: () => ({ detail: "Search the map", icon: "search" }),
    go: (text, hit) => relay(MAP, "find", text.slice(0, 80), hit?.data),
    clear: () => relay(MAP, "clear"),
  },
  [SEARCH]: {
    own: (text) => (opensAddress(text) ? { detail: "Open this address", icon: "web" } : { detail: "Search my files, this computer and the web", icon: "search" }),
    typed: searchTyped,
    go: (query) => {
      engine.set({ query });
      void runSearch();
    },
    clear: () => searchTyped(""),
  },
};
