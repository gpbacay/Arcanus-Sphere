// The only ways into a sealed artifact (seal.ts). A file artifact has no network, no device, and no file but the one
// it keeps its own data in: Arcanus tells it what it may see (topics, sent whenever they change) and does the few
// things it may ask for (calls).
// Whatever reaches the internet, writes a file or speaks to the chat is done only right after you pressed or typed
// something in the artifact (the browser's user activation), so a page can't send what it was shown anywhere by itself.
// The one exception is map tiles, and only from the tile servers, by tile number.
//
// In the artifact (seal.ts gives every page these):
//   arcanus.on(topic, (data) => …)         topics: "mind", "search", "gps", "orb", "live" (after arcanus.call("live.watch")),
//                                           "bar" (the chat's bar stands in for this page's search field, shared/bar.ts),
//                                           and "plan", which only the Planner is told, "studio", only the AR Engine, and
//                                           "pc" and "slide", only the search engine
//   await arcanus.modules(name, [paths])    a library's ES modules, linked inside the page: "three" and its addons (MODULES)
//   await arcanus.call(name, ...args)       calls:
//     the CALLS below                       the search engine, the browser and its tabs, the map, the mind, a file to open
//     "planner.task.set" | …                 what is on the Planner (./planner.ts), for the Planner alone
//     "studio.make" | "studio.set" | …      the AR projects and what is in them (./studio.ts), for the AR Engine alone
//     "video.play" | "search.picture" | …    what was found on the web or this computer, for the search engine alone (SEARCH_CALLS)
//     "bar.place" | "bar.focus"             where this page's search field is, and the cursor in the bar that stands there:
//                                           for the pages the bar can find things in (./finders.ts)
//     "bar.scroll"                          how far down its results are, for the answer drawn at the head of them
//     "store.get" | "store.set" | …         what this artifact keeps, in its own file on this device (storeCall)
//     every call a script can make          Arcanus's files and tools (modules/codemode: "fs.read", "memory.list",
//                                           "tools.<name>" …; "/script" lists them), once you allow this artifact
// And two messages the pane itself hears, sent with parent.postMessage({ arcanus: … }, "*"):
//   { arcanus: "height", height }           fit the pane to the page, up to the window's height (else it fills it)
//   { arcanus: "error", error, line? }      an error in the page, shown at the top of its pane (seal.ts sends these)
//   { arcanus: "stage" }                    Arcanus's body is on screen (the sphere's first frame): the greeting may speak
// A script's calls are all of Arcanus's files and tools, so an artifact gets them only once you allow it (asked the
// first time it makes one, until Arcanus restarts). They go through the same checks as a script's, and anything but
// reading waits for a press or a key in the artifact, as the CALLS here that write or reach out do. Its own store
// needs neither: it reaches no file but its own.
import { dispatcher, known, type Dispatch } from "@/modules/codemode";
import { MAPLIBRE } from "@/shared/maplibre";
import { askLocation, clearWay, dropPin, gps, mapRoute, nearPlace, placeName, progress, recalibrate, reroute, setMyLocation, forgetMyLocation, showPlace, suggestPlaces, trip, type Spot } from "@/modules/location";
import { clearMind, mind, pickThought, processes } from "@/modules/mind";
import { PLANNER } from "@/modules/planner";
import { body } from "@/modules/sphere";
import { openDocument, openInstalled } from "@/modules/device";
import { engine, findTyped, openFound, pc, runSearch } from "@/modules/search";
import { browser, closeTab, go, live, liveInput, liveNav, liveResize, newTab, picture, pickTab, player, playVideo, readLive, reload, SEARCH, searchMore, setStage, step, watchLive, type Stage } from "@/modules/web";
import { located, openFile, readArtifactData, saveArtifact, shortPath, writeArtifactData, type FindOptions } from "@/modules/workspace";
import { answerScroll, bars, below, dropBar, focusBar, offerBar, pageScroll, standsIn } from "@/shared/bar";
import { mapTile, online, watchNet } from "@/shared/net";
import { AR_ENGINE, cover, creditMap, pane, pin, showAr, type Credit } from "@/shared/pane";
import { setPower } from "@/shared/power";
import { errorText } from "@/shared/store";
import { barAsk, FINDERS, plannerField } from "./finders";
import { linkModules } from "./modules";
import { studioCalls, studioStores, studioTopic } from "./studio";
import { automationsStores, automationsTopic, plannerCalls, planStores, planTopic, sessionStores, sessionTopic, teamStores, teamTopic, writingStores, writingTopic } from "./planner";

type Subscribable = { subscribe: (fn: () => void) => () => void };

/** What an artifact is told, each under its name, whenever one of its stores changes. `read` is given the artifact's file name. `asked`: only once it called "<name>.watch". `only`: told to that artifact alone. */
const TOPICS: Record<string, { stores: Subscribable[]; read: (artifact: string) => unknown; asked?: boolean; only?: string }> = {
  // How much of the page the floating chat covers, first, so a page knows its room before it draws anything in it.
  cover: { stores: [cover], read: () => cover.state },
  // Whether the chat's bar is up in the place of the page's own search field, how far down the answer under it reaches, and
  // what it last asked the page to do.
  bar: { stores: [pane, bars, below, barAsk], read: (artifact) => ({ on: standsIn(artifact), below: standsIn(artifact) ? below.state.px : 0, ask: barAsk.state.ask?.to === artifact ? barAsk.state.ask : null }) },
  // How far down you scrolled the answer that is among the search engine's results, for them to follow.
  slide: { stores: [answerScroll], read: () => answerScroll.state, only: SEARCH },
  // The live browser: its newest frame (a JPEG, base64) and where it is. Frames come only while someone watches.
  live: { stores: [live], read: () => live.state, asked: true },
  // Every thought, its layout (src/modules/mind/layout.ts), the one picked here or in the 3D graph, the one pointed at
  // there, and whether the list is minimized to its bar.
  mind: {
    stores: [mind, pane],
    read: () => ({ thoughts: mind.state.thoughts, processes: processes(mind.state.thoughts), picked: mind.state.picked, pointed: mind.state.pointed, minimized: pane.state.thoughtsMin }),
  },
  // The search engine (modules/search) and the browser it reads the web with (modules/web), which the chat drives too.
  search: {
    stores: [engine, browser, pane, player],
    read: () => {
      const { query, options, files, searching, web } = engine.state;
      const { view, loading, error, history, at, tabs, active } = browser.state;
      return {
        query,
        options,
        searching,
        web,
        files: files && { ...files, files: files.files.map((f) => ({ ...f, short: shortPath(f.path) })) },
        // The tab shown (its view, and whether it can go back or forward), and every tab as the strip draws it.
        browser: { view, loading, error, back: at > 0, forward: at < history.length - 1, here: at >= 0, tabs, active },
        reading: pane.state.pinned?.href ?? null, // the page Arcanus reads with every message
        playing: player.state.id, // the video that plays, by its id
      };
    },
  },
  // What was found on this computer: its apps, and files by name and by line. Your own files, so no other artifact is told.
  pc: { stores: [pc], read: () => ({ view: pc.state.view && { ...pc.state.view, hits: pc.state.view.hits.slice(0, 200).map((h) => ({ ...h, shown: located(h.path) })), total: pc.state.view.hits.length } }), only: SEARCH },
  // Arcanus's body, for the sphere: its state (idle, thinking, speaking), whether it is on, how busy it is (boost 0..1),
  // the frames a second the models leave it (cap, 0 for no limit: sphere/pace.ts) and its voice's loudness (level 0..1).
  orb: { stores: [body], read: () => body.state },
  // Your boards, calendar, notes, mind maps and schedule, for the Planner (./planner.ts).
  plan: { stores: planStores, read: planTopic, only: PLANNER },
  // The team in AGENTS.md and what it is doing, for the Planner's Automations tab.
  team: { stores: teamStores, read: teamTopic, only: PLANNER },
  automations: { stores: automationsStores, read: automationsTopic, only: PLANNER },
  session: { stores: sessionStores, read: sessionTopic, only: PLANNER },
  writing: { stores: writingStores, read: writingTopic, only: PLANNER },
  // The AR projects, and what is in the one that is open, for the AR Engine (./studio.ts).
  studio: { stores: studioStores, read: studioTopic, only: AR_ENGINE },
  // The way drawn on the world map: from, to, the line, and the short label. Null until a distance is asked.
  trip: { stores: [trip], read: () => ({ current: trip.state.current }) },
  // This device's position (modules/location), the place it is in or near, and whether the map is on its own (offline).
  gps: {
    stores: [gps, { subscribe: watchNet }],
    read: async () => {
      const { fix, status, error, prompting } = gps.state;
      return { fix, status, error, prompting, offline: !online(), place: fix ? placeName(await nearPlace(fix)) : null };
    },
  },
};

const activated = () => navigator.userActivation?.isActive ?? true;
/** A call that only runs right after a press or a key in the artifact. */
const onGesture =
  <A extends unknown[], R>(fn: (...args: A) => R) =>
  (...args: A) => {
    if (!activated()) throw new Error("That needs a press or a key in the artifact first.");
    return fn(...args);
  };
const webAddress = (url: unknown) => {
  const href = String(url);
  if (!/^https?:\/\//i.test(href)) throw new Error(`${href} isn't a web address.`);
  return href;
};

/** A place as an artifact names it, checked: it goes to the router and into the chat's context. */
const spot = (value: unknown): Spot => {
  const { name, lat, lon } = (value ?? {}) as Partial<Spot>;
  if (!(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180)) throw new Error("That isn't a place on the map.");
  return { name: String(name ?? "the pin").slice(0, 80), lat: Number(lat), lon: Number(lon) };
};
const WAYS = ["driving", "transit", "foot", "cycling", "flying"] as const;

// The tile servers the world map draws from, by tile number only, and the world outline Arcanus ships.
const FETCHABLE = [
  /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/,
  /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/(World_Imagery|Reference\/World_Boundaries_and_Places)\/MapServer\/tile\/\d+\/\d+\/\d+$/,
  /^https:\/\/tiles\.openfreemap\.org\/planet(\/\w+\/\d+\/\d+\/\d+\.pbf)?$/, // the 3D buildings (OpenStreetMap's)
  /^\/geo\/countries\.json$/,
  /^\/orb\.glb$/, // the orb's shape, for the sphere
];

/** Libraries too big to write into a page, handed in as text. MapLibre's files are copied by scripts/copy-maplibre.mjs. */
const LIBS: Record<string, string[]> = {
  maplibre: MAPLIBRE,
};
const libs = new Map<string, Promise<string[]>>();
function lib(name: string) {
  const paths = LIBS[name];
  if (!paths) throw new Error(`There is no library called ${name}.`);
  let texts = libs.get(name);
  if (!texts) {
    texts = Promise.all(paths.map((p) => fetch(p).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${p}: ${r.status}`))))));
    texts.catch(() => libs.delete(name));
    libs.set(name, texts);
  }
  return texts;
}

/** A library's file, read once (modules.ts links them). */
const fileTexts = new Map<string, Promise<string>>();
function fileText(url: string) {
  let text = fileTexts.get(url);
  if (!text) {
    text = fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${url}: ${r.status}`))));
    text.catch(() => fileTexts.delete(url));
    fileTexts.set(url, text);
  }
  return text;
}

const CALLS: Record<string, (...args: never[]) => unknown> = {
  "search.set": ({ query, options }: { query?: string; options?: FindOptions }) =>
    engine.set({
      ...(typeof query === "string" ? { query } : {}),
      ...(options ? { options } : {}),
    }),
  "search.files": () => findTyped(), // on this device: as you type
  "search.run": onGesture(() => runSearch()), // the web too, when ARC 1 says so
  "web.go": onGesture((target: string) => go(String(target)).then(() => undefined)),
  "web.step": (delta: number) => step(delta < 0 ? -1 : 1), // an address already visited
  "web.reload": () => reload(),
  // The browser's tabs. A new tab is yours to make; a page that asks for one makes it itself (modules/web/client.ts).
  "tab.new": (address?: string, after?: string) => newTab(typeof address === "string" ? address : "", { after: typeof after === "string" ? after : undefined }),
  "tab.close": (id: string) => closeTab(String(id)),
  "tab.pick": (id: string) => pickTab(String(id)),
  open: onGesture((url: string) => void window.open(webAddress(url), "_blank", "noopener,noreferrer")),
  "file.open": (path: string) => openFile(String(path)).then(() => undefined),
  "file.save": onGesture((title: string, text: string) => saveArtifact(String(title), String(text))),
  "chat.pin": onGesture((page: { label: string; text: string; href: string } | null) =>
    pin(page ? { label: String(page.label), text: String(page.text), href: webAddress(page.href) } : null),
  ),
  // The live browser. A press, a key or a page read waits for your own press or key; moving and scrolling don't.
  "live.input": (event: Record<string, unknown>) => {
    if ((event.type === "mousePressed" || event.type === "keyDown" || event.action === "text") && !activated()) throw new Error("That needs a press or a key in the artifact first.");
    return liveInput(event);
  },
  "live.nav": (action: string) => liveNav(action === "back" || action === "forward" ? action : "reload"),
  "live.resize": (width: number, height: number, dpr: number) => liveResize(Number(width), Number(height), Number(dpr)),
  "live.read": onGesture(() => readLive()),
  "location.ask": () => askLocation(),
  "location.recalibrate": () => recalibrate(),
  // Where you are, as you say on the map, and taking that back. Both change what the chat answers, so each waits for a press.
  "map.here": onGesture((lat: number, lon: number) => {
    const at = spot({ lat, lon });
    setMyLocation(at.lat, at.lon);
  }),
  "map.forget": onGesture(() => forgetMyLocation()),
  // The map's search, pins and directions. A search or a route reaches the geocoder or the router, so it waits for a
  // press. A dropped pin and a step's progress stay on this device, and a reroute sends only where this device is.
  "map.search": onGesture((name: string, place?: { detail?: string }) => showPlace(String(name).slice(0, 80), place ? { ...spot(place), detail: String(place.detail ?? "").slice(0, 160) } : undefined)),
  // As you type: from this device alone, and with `ask` from the geocoder too.
  "map.suggest": (begun: string, ask?: boolean) => (ask ? onGesture(suggestPlaces) : suggestPlaces)(String(begun).slice(0, 80), !!ask),
  "map.pin": (lat: number, lon: number) => {
    const at = spot({ lat, lon });
    return dropPin(at.lat, at.lon);
  },
  "map.route": onGesture((to: unknown, mode: string, from?: unknown) => mapRoute(spot(to), WAYS.find((w) => w === mode), from ? spot(from) : undefined)),
  "map.reroute": () => reroute(),
  "map.progress": (from: number) => progress(Math.max(0, Math.trunc(Number(from)) || 0)),
  "map.clear": () => clearWay(),
  // The map's credits, in the status bar instead of over the map: text, and links to the web only.
  "map.credits": (row: Credit[]) =>
    creditMap((Array.isArray(row) ? row : []).slice(0, 20).map(({ text, href }) => ({ text: String(text).slice(0, 200), ...(href ? { href: webAddress(href) } : {}) }))),
  "mind.clear": () => clearMind(),
  "mind.pick": (id: string | null) => pickThought(id),
  "mind.minimize": (on: boolean) => pane.set({ thoughtsMin: on === true }),
  // The AR Engine's own buttons: Arcanus's power switch, and View in AR beside it (Artifacts.tsx draws that: the camera
  // and the QR code can't work sealed).
  power: onGesture((on: boolean) => setPower(Boolean(on))),
  "ar.view": onGesture((open?: boolean) => showAr(open !== false)),
  fetch: async (url: string) => {
    if (!FETCHABLE.some((ok) => ok.test(String(url)))) throw new Error(`${url} can't be fetched from an artifact.`);
    const res = await (/^https:/.test(url) ? mapTile(url) : fetch(String(url)));
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.arrayBuffer();
  },
  lib: (name: string) => lib(String(name)),
  modules: (name: string, paths?: string[]) => linkModules(String(name), paths, fileText),
};

/** The search engine's own calls. Each takes only what was already found (web/client.ts), so none can carry words out. */
const SEARCH_CALLS: typeof CALLS = {
  "video.play": onGesture((id: string) => playVideo(String(id))),
  // Where the player goes on its page, in its own pixels, or nowhere (web/Player.tsx).
  "video.stage": (at: Stage | null) => {
    const [x, y, width, height, top, bottom] = [at?.x, at?.y, at?.width, at?.height, at?.top, at?.bottom].map(Number);
    setStage(at && [x, y, width, height, top, bottom].every(Number.isFinite) && width > 0 && height > 0 ? { x, y, width, height, top, bottom } : null);
  },
  // What was found on this computer. Pressing it is your permission; a program is started only from the installed apps.
  "pc.open": onGesture(async (path: string) => {
    const done = await openFound(String(path));
    if (done.launch) await openDocument(done.launch);
    return done.launch ? `Opened ${done.launch.split("/").pop()} in its own app.` : done.reply;
  }),
  "pc.folder": onGesture(async (path: string) => (await openFound(String(path), true)).reply),
  "pc.app": onGesture(async (name: string) => {
    const app = pc.state.view?.apps.find((a) => a === name);
    if (!app) throw new Error("That isn't among what I found.");
    return (await openInstalled(app, true, "", undefined, true))?.reply ?? `I don't find ${app} any more.`;
  }),
  "search.more": (what: string) => searchMore(what === "images" ? "images" : "media"),
  "search.picture": (url: string) => picture(String(url)),
};

/** The Planner's own calls. */
const PLANNER_CALLS = plannerCalls(onGesture);

/** The AR Engine's own calls. */
const STUDIO_CALLS = studioCalls(onGesture);

/** The calls of a page the chat's bar can stand in: where its search field is and what that shows, or null while it has none. */
function barCalls(artifact: string): typeof CALLS {
  const finder = FINDERS[artifact];
  if (!finder) return {};
  const anchor = () => document.querySelector<HTMLElement>(`.art-frame[data-artifact="${artifact}"]`); // looked up: the frame is a new one each time its tab is chosen
  return {
    "bar.place": (field: { x: number; y: number; width: number; height: number; text?: string; filled?: boolean; hint?: string; does?: string; first?: boolean; also?: string; column?: { x: number; width: number; y?: number; height?: number } | null } | null) => {
      const [x, y, width, height] = [field?.x, field?.y, field?.width, field?.height].map(Number);
      if (![x, y, width, height].every(Number.isFinite) || width < 1 || height < 1) return dropBar(artifact);
      // The page's results column, where its answer lines up: both numbers, or none.
      const [cx, cw] = [field?.column?.x, field?.column?.width].map(Number);
      const [cy, ch] = [field?.column?.y, field?.column?.height].map(Number);
      const column = [cx, cw].every(Number.isFinite) && cw >= 1 ? { x: cx, width: cw, ...([cy, ch].every(Number.isFinite) && ch >= 1 ? { y: cy, height: ch } : {}) } : null;
      const short = (value: unknown) => String(value ?? "").slice(0, 80);
      if (artifact === PLANNER) Object.assign(plannerField, { does: short(field?.does), first: field?.first === true, also: short(field?.also) });
      offerBar(artifact, { finder, anchor, at: { x, y, width, height }, hint: short(field?.hint) || undefined, text: String(field?.text ?? "").slice(0, 200), filled: field?.filled === true, column });
    },
    "bar.focus": () => standsIn(artifact) && focusBar(),
    "bar.scroll": (top: unknown, max: unknown) => {
      if (standsIn(artifact)) pageScroll.set({ top: typeof top === "number" && Number.isFinite(top) ? top : null, max: Math.max(0, Number(max) || 0) });
    },
  };
}

// ------------------------------------------------------------------ what an artifact keeps

/** Each artifact's changes, one after another, so two quick saves never lose either. */
const keeping = new Map<string, Promise<unknown>>();

/**
 * The artifact's own store: "store.get", "store.set", "store.remove", "store.keys". Its file is on this device
 * (workspace: .arcanus/artifacts/data/<name>.json) and holds only what this artifact kept, so no permission is asked
 * and no press is needed: an artifact saving as you type, or on a timer, is what it is for.
 */
function storeCall(artifact: string) {
  const key = (k: unknown) => {
    if (typeof k !== "string" || !k || k.length > 200) throw new Error("A store key is text, 1 to 200 characters.");
    return k;
  };
  const change = (edit: (data: Record<string, unknown>) => void) => {
    const run = (keeping.get(artifact) ?? Promise.resolve()).then(async () => {
      const data = { ...(await readArtifactData(artifact)) };
      edit(data);
      await writeArtifactData(artifact, data);
      return null;
    });
    keeping.set(artifact, run.catch(() => undefined)); // a failed save doesn't stop the next
    return run;
  };
  return async (call: string, args: unknown[]): Promise<unknown> => {
    await keeping.get(artifact); // a read sees every save made before it
    switch (call) {
      case "store.get":
        return (await readArtifactData(artifact))[key(args[0])] ?? null;
      case "store.keys":
        return Object.keys(await readArtifactData(artifact));
      case "store.set": {
        const k = key(args[0]);
        if (args[1] === undefined) return change((data) => delete data[k]);
        const value: unknown = JSON.parse(JSON.stringify(args[1]) ?? "null"); // kept as JSON holds it, as it will read back
        return change((data) => void (data[k] = value));
      }
      case "store.remove": {
        const k = key(args[0]);
        return change((data) => delete data[k]);
      }
      default:
        throw new Error(`Arcanus has no call named ${call}. The store has store.get, store.set, store.remove and store.keys.`);
    }
  };
}

// ------------------------------------------------------------------ a script's calls, once allowed

/** The artifacts you let use Arcanus's files and tools, and those you refused, until Arcanus restarts. */
const granted = new Set<string>();
const refused = new Set<string>();

/** A script's call from the artifact `name`, once you allow that artifact. */
function scriptCall(name: string, dispatch: () => Dispatch) {
  return async (call: string, args: unknown[]) => {
    if (refused.has(name)) throw new Error("You didn't let this artifact use my files and tools.");
    if (!granted.has(name)) {
      if (!window.confirm(`Let the ${name} artifact read and use ALL of my files and tools, as a script does: your notes, my source and the rest? It is asking for ${call}. (What it keeps for itself needs no permission.) Changing a file, deleting one or reaching the web still wait for a press in it, and some ask you again.`)) {
        refused.add(name);
        throw new Error("You didn't let this artifact use my files and tools.");
      }
      granted.add(name);
    }
    return dispatch()(call, args);
  };
}

/** Connect a frame to Arcanus: answer its calls, and send it every topic now and whenever one changes. `artifact`: its
 *  file name, which a script's calls are granted to. */
export function connect(frame: () => Window | null | undefined, artifact: string) {
  let dispatch: Dispatch | null = null;
  const asScript = scriptCall(artifact, () => (dispatch ??= dispatcher(`The ${artifact} artifact`, { gesture: activated })));
  const store = storeCall(artifact);
  const post = (message: unknown, transfer: Transferable[] = []) => frame()?.postMessage(message, "*", transfer); // "*": a sealed frame has no origin to name

  const asked = new Map<string, () => void>(); // the topics this frame asked for, and how to stop each
  const wanted = (name: string) => (!TOPICS[name].only || TOPICS[name].only === artifact) && (!TOPICS[name].asked || asked.has(name));
  const calls = { ...CALLS, ...(artifact === PLANNER ? PLANNER_CALLS : artifact === SEARCH ? SEARCH_CALLS : artifact === AR_ENGINE ? STUDIO_CALLS : {}), ...barCalls(artifact) };
  const sendTopic = async (name: string) => wanted(name) && post({ ...((await TOPICS[name].read(artifact)) as object), arcanus: name });
  const sendAll = () => Object.keys(TOPICS).forEach((name) => void sendTopic(name));
  const WATCH: Record<string, () => () => void> = { live: watchLive };

  // A reply being written changes its thought with every word: one message a frame per topic is all a page can draw.
  const queued = new Map<string, number>();
  const offs = Object.entries(TOPICS).flatMap(([name, { stores }]) =>
    stores.map((store) =>
      store.subscribe(() => {
        if (wanted(name) && !queued.has(name)) queued.set(name, requestAnimationFrame(() => (queued.delete(name), void sendTopic(name))));
      }),
    ),
  );

  async function heard(e: MessageEvent) {
    if (!frame() || e.source !== frame()) return;
    const { arcanus, id, name, args } = e.data ?? {};
    // The first artifacts' way of saying arcanus.call("mind.clear"). The shipped Graph of Thought uses the call now;
    // this stays for a copy you edited before, which a new version of Arcanus never overwrites.
    if (arcanus === "clear-mind") return clearMind();
    if (arcanus !== "call") return;
    try {
      // "<topic>.watch": start or stop being told a topic that is sent only on asking.
      const topic = typeof name === "string" && name.endsWith(".watch") ? name.slice(0, -6) : "";
      if (topic && Object.hasOwn(WATCH, topic)) {
        if (args?.[0] === false) {
          asked.get(topic)?.();
          asked.delete(topic);
        } else if (!asked.has(topic)) {
          asked.set(topic, WATCH[topic]());
          void sendTopic(topic);
        }
        return post({ arcanus: "reply", id, result: null });
      }
      const given = Array.isArray(args) ? args : [];
      const run = Object.hasOwn(calls, name) ? calls[name] : null;
      const kept = typeof name === "string" && name.startsWith("store.");
      if (!run && !kept && !(typeof name === "string" && known(name))) throw new Error(`Arcanus has no call named ${name}.`);
      const result = run ? await (run as (...a: unknown[]) => unknown)(...given) : kept ? await store(name, given) : await asScript(name, given);
      // The Planner and the AR Engine look for what they just made as soon as they are told its id: what the call changed goes first.
      for (const topic of ["plan", "studio"]) {
        const coming = queued.get(topic);
        if (coming === undefined) continue;
        cancelAnimationFrame(coming);
        queued.delete(topic);
        await sendTopic(topic);
      }
      post({ arcanus: "reply", id, result }, result instanceof ArrayBuffer ? [result] : []);
    } catch (err) {
      post({ arcanus: "reply", id, error: errorText(err) });
    }
  }
  window.addEventListener("message", heard);

  return {
    sendAll,
    off() {
      offs.forEach((off) => off());
      asked.forEach((stop) => stop());
      queued.forEach((frameId) => cancelAnimationFrame(frameId));
      window.removeEventListener("message", heard);
    },
  };
}
