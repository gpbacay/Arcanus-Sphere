// Refreshes Arcanus's almanac: the world's countries, their capitals, leaders, currencies and sizes, from Wikidata (CC0).
// Run: npm run almanac     It writes src/modules/brain/almanac.data.ts, which is committed, so nothing is fetched at runtime.
// Run it now and then: a head of state changes, a capital rarely does. almanac.ts says how old the data is.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "modules", "brain", "almanac.data.ts");

const QUERY = `SELECT ?c ?cLabel
  (GROUP_CONCAT(DISTINCT ?capL; separator="|") AS ?capital)
  (GROUP_CONCAT(DISTINCT ?hosL; separator="|") AS ?headOfState)
  (GROUP_CONCAT(DISTINCT ?hosOfficeL; separator="|") AS ?headOfStateOffice)
  (GROUP_CONCAT(DISTINCT ?hogL; separator="|") AS ?headOfGovernment)
  (GROUP_CONCAT(DISTINCT ?hogOfficeL; separator="|") AS ?headOfGovernmentOffice)
  (GROUP_CONCAT(DISTINCT ?curL; separator="|") AS ?currency)
  (GROUP_CONCAT(DISTINCT ?contL; separator="|") AS ?continent)
  (MAX(?pop) AS ?population) (MAX(?area) AS ?areaKm2)
  (GROUP_CONCAT(DISTINCT ?alt; separator="|") AS ?aliases)
WHERE {
  ?c wdt:P31 wd:Q3624078 .
  FILTER NOT EXISTS { ?c wdt:P576 [] }
  OPTIONAL { ?c wdt:P36 ?cap . ?cap rdfs:label ?capL FILTER(LANG(?capL)="en") }
  OPTIONAL { ?c wdt:P35 ?hos . ?hos rdfs:label ?hosL FILTER(LANG(?hosL)="en") }
  OPTIONAL { ?c wdt:P1906 ?hosOffice . ?hosOffice rdfs:label ?hosOfficeL FILTER(LANG(?hosOfficeL)="en") }
  OPTIONAL { ?c wdt:P6 ?hog . ?hog rdfs:label ?hogL FILTER(LANG(?hogL)="en") }
  OPTIONAL { ?c wdt:P1313 ?hogOffice . ?hogOffice rdfs:label ?hogOfficeL FILTER(LANG(?hogOfficeL)="en") }
  OPTIONAL { ?c wdt:P38 ?cur . ?cur rdfs:label ?curL FILTER(LANG(?curL)="en") }
  OPTIONAL { ?c wdt:P30 ?cont . ?cont rdfs:label ?contL FILTER(LANG(?contL)="en") }
  OPTIONAL { ?c wdt:P1082 ?pop }
  OPTIONAL { ?c wdt:P2046 ?area }
  OPTIONAL { ?c skos:altLabel ?alt FILTER(LANG(?alt)="en") }
  ?c rdfs:label ?cLabel FILTER(LANG(?cLabel)="en")
}
GROUP BY ?c ?cLabel`;

const res = await fetch("https://query.wikidata.org/sparql", {
  method: "POST",
  headers: { accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded", "user-agent": "almanac-builder/0.1 (build script)" },
  body: new URLSearchParams({ query: QUERY }),
});
if (!res.ok) throw new Error(`Wikidata answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
const rows = (await res.json()).results.bindings;

const many = (row, key) => [...new Set((row[key]?.value ?? "").split("|").map((s) => s.trim()).filter(Boolean))];
const num = (row, key) => {
  const n = Number.parseFloat(row[key]?.value ?? "");
  return Number.isFinite(n) ? n : undefined;
};
// A leader is kept only when both the name and the office came back; when several, the first.
const leader = (row, who, office) => {
  const [name] = many(row, who), [role] = many(row, office);
  return name && role ? { name, office: role } : undefined;
};
// Short forms people use, which Wikidata lists among the alternative names.
const SHORT = new Set(["US", "USA", "UK", "UAE", "DRC"]);

// How a person types it: Wikidata lists "the U.S." and "the US of A"; the lookup reads "US" (initials joined, no "the").
const typed = (a) => a.replace(/^the\s+/i, "").replace(/\b(?:[A-Z]\.\s?)+/g, (m) => `${m.replace(/[.\s]/g, "")} `).replace(/\s+/g, " ").trim();
// What people call a country that Wikidata doesn't list: "how about America?" means the United States.
const SAID = { "United States": ["America"], "United Kingdom": ["Britain"] };
// "the States" alone would claim "the states of Chad" for the United States.
const GENERIC = new Set(["States"]);

const countries = rows.map((row) => {
  const name = row.cLabel.value;
  const aliases = [...new Set(many(row, "aliases").map(typed))].filter((a) => a !== name && !GENERIC.has(a) && (a.length >= 4 || SHORT.has(a)));
  aliases.push(...(SAID[name] ?? []).filter((a) => !aliases.includes(a)));
  return {
    name,
    aliases,
    capitals: many(row, "capital"),
    headOfState: leader(row, "headOfState", "headOfStateOffice"),
    headOfGovernment: leader(row, "headOfGovernment", "headOfGovernmentOffice"),
    currencies: many(row, "currency"),
    continents: many(row, "continent"),
    population: num(row, "population"),
    areaKm2: num(row, "areaKm2"),
  };
});

// An alias that is another country's name, or another's alias, would send a question to the wrong country: dropped.
const owners = new Map();
for (const c of countries) for (const n of [c.name, ...c.aliases]) owners.set(n.toLowerCase(), new Set([...(owners.get(n.toLowerCase()) ?? []), c.name]));
for (const c of countries) c.aliases = c.aliases.filter((a) => owners.get(a.toLowerCase()).size === 1);

if (countries.length < 190) throw new Error(`Only ${countries.length} countries came back; the almanac was left as it was.`);
countries.sort((a, b) => a.name.localeCompare(b.name));

// JSON drops what is undefined, which is what the type wants (an optional field is simply absent).
const lines = countries.map((c) => `  ${JSON.stringify(c)},`);
const day = new Date().toLocaleDateString("en-CA");
const file = `// Generated by scripts/fetch-almanac.mjs from Wikidata (CC0). Don't edit: run \`npm run almanac\`.
export type Leader = { name: string; office: string };
export type Country = {
  name: string;
  aliases: string[];
  capitals: string[];
  headOfState?: Leader;
  headOfGovernment?: Leader;
  currencies: string[];
  continents: string[];
  population?: number;
  areaKm2?: number;
};
export const AS_OF = ${JSON.stringify(day)};
export const COUNTRIES: Country[] = [
${lines.join("\n")}
];
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, file);
console.log(`almanac: ${countries.length} countries, ${(file.length / 1024).toFixed(0)} KB, as of ${day} -> ${out}`);
