// Public API of the search module: Arcanus's search engine (its files first, the web when needed, by ARC 1). Its page
// is an artifact, .arcanus/artifacts/search-engine.html, which reaches it through modules/artifacts' bridge.
export { engine, findFiles, findTyped, opensAddress, runSearch, showQuery } from "./engine";
export { allFound, findPc, openFound, pc, type Found, type FoundRow, type PcView } from "./found";
export { foundCommand, noteSought, pcSearch, soughtMovedOn, type FoundCommand, type PcAsk } from "./command";
