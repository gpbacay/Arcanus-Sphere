// Public API of the web module: Arcanus's browser, the web side of its search engine (modules/search), and the calls
// the chat makes through it.
export { browse, browser, clearView, closeTab, go, newTab, openMany, pickTab, reload, search, SEARCH, step, toTarget, type View } from "./client";
export type { Strip } from "./tabs";
export { browserUrl, commandTool, isSite, mergeCall, WEB_SEARCH, WEB_TOOLS } from "./navigate";
export { live, liveInput, liveNav, liveResize, readLive, watchLive } from "./live";
export { siteOf, waitForPerson } from "./handoff";
