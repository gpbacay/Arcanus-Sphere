// What ARC 1 adds to the suggestions over the words alone, on the real model. Run: node src/modules/planner/suggest.eval.ts
// Measured 2026-12-24: said another way and on the board already, kept quiet 10 of 10 (words alone: 3); something else on
// the board, still offered 10 of 10 (10); the right board of three 8 of 12 (4). A change to `near` has to hold these.
// ponytail: 32 cases, written by hand. They show which way it leans, not how often it will be right for you.
import { load } from "gpbacay-arcane/web";
import { byWords, nearer, noHabits, suggest, type Near } from "./suggest.ts";

const SAME = [
  ["Call Ana", "Phone Ana"], ["Submit the timesheet", "Send in the timesheet"], ["Buy groceries", "Get groceries from the store"], ["Pay the rent", "Settle the rent"], ["Clean the kitchen", "Tidy up the kitchen"],
  ["Book flights to Cebu", "Reserve flights to Cebu"], ["Send the invoice to Mark", "Email Mark the invoice"], ["Renew my passport", "Get my passport renewed"], ["Water the plants", "Give the plants water"], ["Wash the car", "Clean the car"],
];
const OTHER = [
  ["Call Ana", "Call Ben"], ["Pay the rent", "Pay the gas bill"], ["Write the report", "Write the speech"], ["Buy groceries", "Buy a gift"], ["Email Mark", "Email Lucy"],
  ["Book a hotel", "Book a dentist"], ["Fix the sink", "Fix the roof"], ["Send the slides", "Send the contract"], ["Review the budget", "Review the design"], ["Clean the kitchen", "Clean the garage"],
];
const BOARDS = {
  Home: ["Fix the tap", "Clean the garage", "Water the garden", "Buy light bulbs", "Paint the fence"],
  Work: ["Review the pull request", "Write the release notes", "Reply to the client", "Prepare the sprint demo", "Update the API docs"],
  Trip: ["Book the hotel", "Renew the passport", "Pack the suitcase", "Buy travel insurance", "Change money"],
};
const BELONGS = [
  ["Mow the lawn", "Home"], ["Replace the kitchen light", "Home"], ["Repair the door", "Home"], ["Vacuum the living room", "Home"], ["Deploy the new build", "Work"], ["Email the client", "Work"],
  ["Fix the login bug", "Work"], ["Write unit tests", "Work"], ["Book a flight", "Trip"], ["Apply for a visa", "Trip"], ["Reserve a rental car", "Trip"], ["Print the boarding passes", "Trip"],
];

const arc = await load();
const read = new Map<string, number[]>();
for (const title of [...SAME.flat(), ...OTHER.flat(), ...Object.values(BOARDS).flat(), ...BELONGS.map((b) => b[0])]) if (!read.has(title)) read.set(title, await arc.embed(title));

const WEEKS = ["2026-12-09T09:00", "2026-12-16T09:00"];
for (const [name, near] of [["words alone", byWords], ["with ARC 1", nearer(read)]] as [string, Near][]) {
  const offered = ([title, open]: string[]) =>
    !!suggest({ ...noHabits(), now: "2026-12-23T10:30", heard: [], boards: [{ id: "tasks", title: "Tasks" }], added: WEEKS.map((at) => ({ title, at, board: "tasks" })), open: [open] }, near).tasks?.some((i) => i.title === title);
  const like = (title: string, board: string[]) => board.map((t) => near(title, t)).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
  const right = BELONGS.filter(([title, want]) => {
    const all = Object.entries(BOARDS).map(([board, titles]) => ({ board, like: like(title, titles) })).sort((a, b) => b.like - a.like);
    return all[0].board === want && all[0].like > all[1].like;
  });
  console.log(`${name}: kept quiet ${SAME.filter((p) => !offered(p)).length}/${SAME.length}, still offered ${OTHER.filter(offered).length}/${OTHER.length}, right board ${right.length}/${BELONGS.length}`);
  for (const [a, b] of [...SAME.filter(offered), ...OTHER.filter((p) => !offered(p))]) console.log(`  missed: ${a} | ${b}`);
}
