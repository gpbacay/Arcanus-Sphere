// Public API of the workspace module: Arcanus's own files (.arcanus/), its source code and git, and the Operating System pane.
export { OperatingSystem } from "./OperatingSystem";
export { EDITOR_PAGE } from "./Center";
export { centerAway } from "./ide";
export { FILE_COMMANDS, fileCommand, sourceAction } from "./terminal";
export { fileCatalog, fileNames, searchFiles, shortPath, type FileResults } from "./search";
export type { FileHit, FindOptions, LineHit } from "./find";
export { ide, openFile, showFile } from "./ide";
export { linkedNotes, openNote, whereItSits } from "./notes";
export { plainLinks } from "./links";
export { sourceCommand } from "./command";
export {
  BUILT_IN_ARTIFACTS,
  GUARDRAILS,
  HOME,
  addBooks,
  artifacts,
  books,
  createSkill,
  guardrails,
  instructions,
  lore,
  memories,
  newArtifact,
  read as readFile,
  readBytes,
  ready as workspaceReady,
  remember,
  remove as removeFile,
  restoreArtifact,
  retitleArtifact,
  saveArtifact,
  switchArtifact,
  workspace,
  write as writeFile,
  writeBytes,
  type Artifact,
  type Skill,
} from "./fs";
