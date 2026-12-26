// Public API of the brain module. Other modules import from "@/modules/brain" only.
export { brainEngine, enter, routeNames, teach, think, type Plan } from "./brain";
export { recallPassages } from "./library";
export { asksForExact, halfAsked, asksForFact, lookupQuery } from "./shelf";
export { almanac, fresh, type Known } from "./almanac";
export { grounding } from "./ground";
export { lookUpEach, research, worldly, type Researched } from "./research";
export { unbacked } from "./verify";
export { searchIntent } from "./arc1";
export { recounted, spelledOut } from "./tools";
export { tasksIn, type Task } from "./tasks";
export type { Outcome } from "./skills";
export { recallNotes, recallAbout, recallOlder, recallPast, readTurns, clipFile, type Cut, pastAsked, type Recalled, coreOf, factsIn, followUp, keepTurns, meantOf, newTopic, nextNote, unknownOfYours, asksName, nameIn, toThem, touches } from "./context";
