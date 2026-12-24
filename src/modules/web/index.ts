// Public API of the web module: Arcanus's browser, the web side of its search engine (modules/search), and the calls
// the chat makes through it.
export { browse, browser, clearView, closeTab, emptyTab, findVideo, go, liveShown, newTab, openLink, openMany, picture, pickTab, playVideo, reload, search, SEARCH, searchMore, step, toTarget, videoFor, type View } from "./client";
export { Player, player, setStage, type Stage } from "./Player";
export { actOnPage } from "./act";
export type { Strip } from "./tabs";
export { browserUrl, commandTool, isSite, mergeCall, WEB_SEARCH, WEB_TOOLS } from "./navigate";
export { live, liveInput, liveNav, liveProblem, liveResize, readLive, watchLive } from "./live";
export { checkLine, showCheck, siteOf, waitForPerson } from "./handoff";
