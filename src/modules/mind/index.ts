// Public API of the mind module: Arcanus's live Graph of Thought (the store every module records into, and its layout).
// The Graph Engine draws it twice: as a web round the files (workspace/NoteGraph.tsx), and as a list beside them, which is
// a page of its own, .arcanus/artifacts/graph-of-thought.html, fed by modules/artifacts.
export { processes, type Process, type Step } from "./layout";
export { clearMind, interrupted, mind, pickThought, pointThought, revise, settle, thought, type Operation, type Thought } from "./mind";
