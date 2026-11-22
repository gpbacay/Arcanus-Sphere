// Public API of the codemode module: Arcanus's scripts. A script is a small program in .arcanus/scripts/ that works
// through Arcanus's files and tools as functions (arcanus.fs.read, arcanus.tools.<name> …), run sealed with every call
// checked and shown. You write it, or a message asks for what one does; the language model never writes code.
export { describe, dispatcher, runScript } from "./api";
export { runCode, type Dispatch } from "./run";
export { callLine, formatValue, known, report, type Call, type Run } from "./policy";
