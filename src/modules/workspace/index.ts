// Public API of the workspace module: Arcanus's own files (.arcanus/), its source code and git, and the File System pane.
export { FileSystem } from "./FileSystem";
export { TerminalActions, TerminalBody } from "./TerminalView";
export { EDITOR_PAGE } from "./Center";
export { centerAway } from "./ide";
export { FILE_COMMANDS, fileCommand, sourceAction } from "./terminal";
export { fileCatalog, fileNames, searchFiles, shortPath, type FileResults } from "./search";
export type { FileHit, FindOptions, LineHit, PcHit } from "./find";
export { closeFile, ide, openFile, show as showTab, showFile } from "./ide";
export { graphNames, hideGraphNames, linkedNotes, openNote, whereItSits } from "./notes";
export { plainLinks } from "./links";
export { claimsFileWork, lastMade, lastShown, madeMovedOn, madeSentTooSoon, makeCommand, sourceCommand } from "./command";
export { located, makeAction, openAt, pcPlace, saveCode, showInFolder, type Made } from "./make";
export { runAsked } from "./run";
export { findOnPc, pcReachable, type PcEnd } from "./pcfind";
export { TEMPLATE_KINDS } from "./templates";
export {
  ARTIFACTS,
  BUILT_IN_ARTIFACTS,
  SAVED,
  artifactTitle,
  readArtifactData,
  removeArtifactData,
  writeArtifactData,
  GUARDRAILS,
  HOME,
  SCRIPTS,
  addBooks,
  artifacts,
  books,
  createSkill,
  guardrails,
  instructions,
  list as listFiles,
  lore,
  makeFolder,
  memories,
  newArtifact,
  read as readFile,
  readBytes,
  ready as workspaceReady,
  remember,
  remove as removeFile,
  rename as renameFile,
  restoreArtifact,
  retitleArtifact,
  saveArtifact,
  scripts,
  switchArtifact,
  workspace,
  write as writeFile,
  writeBytes,
  type Artifact,
  type Script,
  type Skill,
} from "./fs";
