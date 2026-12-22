// Public API of the brain module. Other modules import from "@/modules/brain" only.
export { brainEngine, recallNotes, routeNames, teach, think, type Plan } from "./brain";
export { recallPassages } from "./library";
export { asksForExact, halfAsked, asksForFact, lookupQuery } from "./shelf";
export { almanac, fresh, type Known } from "./almanac";
export { grounding } from "./ground";
export { research, worldly, type Researched } from "./research";
export { unbacked } from "./verify";
export { searchIntent } from "./arc1";
export type { Outcome } from "./skills";
export { archive, coreOf, exchanges, factsIn, followUp, keepTurns, meantOf, newTopic, nextNote, touches, unknownOfYours, asksName, nameIn, toThem } from "./context";
