// Run: node src/modules/studio/command.check.ts   (Node 22.18+ strips the types)
// What is asked of the AR Engine, and what isn't: each line a message, the command it is, and "" for none of ours.
import assert from "node:assert/strict";
import { type Here, plain, studioCommand } from "./command.ts";

const IDLE: Here = { talk: false, seen: true, project: "Arcanus", projects: ["Arcanus", "Kitchen"], things: [] };
const BUSY: Here = { talk: true, seen: true, project: "Kitchen", projects: ["Arcanus", "Kitchen", "Living room"], things: [{ name: "Table", recipe: "table" }, { name: "Chair", recipe: "chair" }, { name: "Scan" }] };

/** A command as one line: its kind, then everything it carries. */
const line = (value: unknown): string => (Array.isArray(value) ? value.map(line).join(" + ") : value && typeof value === "object" ? Object.entries(value).filter(([k, v]) => v !== undefined && !(k === "count" && v === 1) && !(k === "left" && !(v as []).length) && !(k === "set" && !Object.keys(v as object).length)).map(([k, v]) => (v && typeof v === "object" ? `${k}(${line(v)})` : `${k}=${typeof v === "number" ? Number(v.toFixed(2)) : v}`)).join(" ") : String(value));
const wrong: string[] = [];
const is = (here: Here, table: [string, string][]) => {
  for (const [text, want] of table) {
    const got = line(studioCommand(text, here) ?? "").replace(/^kind=/, "");
    if (got !== want) wrong.push(`${text}\n    got  ${got}\n    want ${want}`);
  }
};

// Making, with nothing of ours open: it takes "3D", CAD, a blueprint, AR, a size, or a name that means one thing.
is(IDLE, [
  ["make a 3D model of a table 120 cm wide with 6 legs", "make asks(recipe=table set(w=1200 legs=6) name=Table)"],
  ["Create a three-D table with 4 chairs", "make asks(recipe=table name=Table + recipe=chair name=Chair count=4 place(how=round what=0))"],
  ["Hey Arcanus, can you generate a 3d coffee mug please?", "make asks(recipe=mug name=Coffee mug)"],
  ["make a table 120 x 60 x 75 cm", "make asks(recipe=table set(w=1200 d=600 h=750) name=Table)"],
  ["make a box 40x20x10 mm with a 5 mm hole", "make asks(recipe=box set(w=40 d=20 h=10 hole=5) name=Box)"],
  ["make a 3D plate 120x80x6 with 6 holes", "make asks(recipe=holeplate set(w=120 d=80 t=6 n=6) name=Plate) guessed=mm"],
  ["generate a 3D text that says Hello World in red", "make asks(recipe=text set(text=Hello World) name=Text color=#d9432f)"],
  ['create a 3D sign saying "Salt, pepper and lime"', "make asks(recipe=sign set(text=Salt, pepper and lime) name=Sign)"],
  ["build me a 3D house with a red roof and 4 windows", "make asks(recipe=house set(roof=#d9432f windows=4) name=House)"],
  ["create a robot", "make asks(recipe=robot name=Robot)"],
  ["create a CAD drawing of an L bracket 60 mm x 60 mm, 5 mm thick", "make asks(recipe=bracket set(w=60 d=60 t=5) name=L bracket) blueprint=true"],
  ["draw a blueprint of a chair", "make asks(recipe=chair name=Chair) blueprint=true"],
  ["make a gear with 24 teeth and a 10 mm bore, 60 mm in diameter", "make asks(recipe=gear set(a=60 hole=10 n=24) name=Gear)"],
  ["make a small red 3D car", "make asks(recipe=car name=Car color=#d9432f times=0.65)"],
  ["make 3 trees in 3D", "make asks(recipe=tree name=Tree count=3)"],
  ["a glass vase 30 cm tall in 3d", "make asks(recipe=vase set(h=300) name=Vase color=#a9d6e6 look=glass)"],
  ["a 3D model of a lamp on a desk", "make asks(recipe=desk name=Desk + recipe=lamp name=Lamp place(how=on what=0))"],
  ["generate a 3D scene with a sofa, a coffee table and a lamp", "make asks(recipe=sofa name=Sofa + recipe=table set(w=1100 d=600 h=420) name=Coffee table place(how=beside what=0) + recipe=lamp name=Lamp place(how=beside what=0)) project()"],
  ["design a gear with 24 teeth", "make asks(recipe=gear set(n=24) name=Gear)"],
  ["can you generate a 3D project for me", "project act=new"],
  ["generate a 3D project of a robot", "make asks(recipe=robot name=Robot) project()"],
  ["make a golden trophy 30 cm tall in the AR engine", "make asks(recipe=trophy set(h=300) name=Trophy color=#e3b23c look=metal)"],
  ["make a 6 inch tall 3D rocket", "make asks(recipe=rocket set(h=152.4) name=Rocket)"],
  ["make a 3D model of a dragon", "model what=a dragon"],
  ["3D model of an eiffel tower", "model what=an eiffel tower near(recipe=tower name=Tower)"],
  ["can you make 3D models?", "abilities"],
  ["what can you make in 3D", "abilities"],
]);
// Floor plans.
is(IDLE, [
  ["make a blueprint for a 3 bedroom house 12 by 9 m", "plan rooms(Living room + Kitchen + Bedroom + Bedroom + Bedroom + Bathroom) size(w=12000 d=9000) name=House plan"],
  ["generate a floor plan for a 2 bedroom apartment with a kitchen", "plan rooms(Bedroom + Bedroom + Kitchen + Bathroom) size() name=Apartment plan"],
]);
// Projects.
is(IDLE, [
  ["create a new AR project called Office with a desk and a chair", "make asks(recipe=desk name=Desk + recipe=chair name=Chair place(how=round what=0)) project(name=Office)"],
  ["create an AR project for image tracking called Poster", "project act=new name=Poster track=image"],
  ["create a new AR project", "project act=new"],
  ["what AR projects do I have", "projects"],
  ["open the Kitchen AR project", "project act=open name=Kitchen"],
  ["open the kitchen project", "project act=open name=Kitchen"],
  ["delete the Kitchen AR project", "project act=delete name=Kitchen"],
  ["rename the AR project Kitchen to Pantry", "project act=rename name=Kitchen to=Pantry"],
]);
// Not ours, though each has a word that could be.
is(IDLE, ["what is CAD", "how do I make a 3D model in blender", "create a 3D game in javascript", "make a table of the planets", "make a table", "make a box", "write a script that draws a star", "make a note about the chair", "open the AR engine", "show the orb", "add a meeting at 3pm", "make a plan for my trip", "create a file called box.txt", "make a sign up page", "draw a chart", "what is augmented reality", "make a list of chairs", "undo", "rename it to foo", "delete the project", "make it red", "open the project", "make a table with 4 columns", "create a table comparing cats and dogs", "write a story about a castle with 4 towers", "make a box plot", "make a star chart", "add a chair and a table to my shopping list", "make a list with a table and a chair", "create a phone list", "design a logo with a star and a crown", "build me a clock app", "make a table and a chart of sales", "create a project plan", "give me a key", "make me a sandwich", "build a house price calculator", "put a chair on my calendar", "show me a cat", "find a table", "i need a phone", "tell me about gears", "add a table to the note", "make a 3D animation video", "delete it", "bigger"].map((text) => [text, ""]));
// At work here: "it" is what was just made, and a bare name is a new thing.
is(BUSY, [
  ["make it red", "change change(color=#d9432f)"],
  ["make it bigger", "change change(times=1.3)"],
  ["make it 50% bigger", "change change(times=1.5)"],
  ["make it twice as big", "change change(times=2)"],
  ["make it a bit taller", "change change(grow(dim=h times=1.12))"],
  ["make it 2 m wide", "change change(words=2 m wide)"],
  ["make the table 80 cm tall", "change what=Table change(words=80 cm tall)"],
  ["change its height to 90 cm", "change change(words=height to 90 cm)"],
  ["set the width to 2 m", "change change(words=width to 2 m)"],
  ["give it 6 legs", "change change(words=6 legs)"],
  ["make it stainless steel", "change change(color=#aab2bd look=metal)"],
  ["change the table to red", "change what=Table change(color=#d9432f)"],
  ["add 2 chairs", "make asks(recipe=chair name=Chair count=2) adds=true"],
  ["add a lamp on the table", "make asks(recipe=lamp name=Lamp place(how=on what=Table)) adds=true"],
  ["add 4 chairs around the table", "make asks(recipe=chair name=Chair count=4 place(how=round what=Table)) adds=true"],
  ["make a box", "make asks(recipe=box name=Box)"],
  ["remove the chair", "remove what=Chair"],
  ["delete it", "remove"],
  ["duplicate the chair", "copy what=Chair"],
  ["hide the chair", "change what=Chair change(hidden=true)"],
  ["rename the table to Dining table", "change what=Table change(name=Dining table)"],
  ["move it 50 cm to the left", "change change(move(way=left mm=500))"],
  ["rotate it 45 degrees", "change change(turn=-45)"],
  ["how big is it", "size"],
  ["what's in the project", "things"],
  ["undo", "undo"],
  ["show me the blueprint of the table", "blueprint what=Table"],
  ["draw a blueprint", "blueprint"],
  ["export it as stl", "export as=stl"],
  ["export the table as glb", "export as=glb what=Table"],
  ["download the blueprint as dxf", "export as=dxf"],
  ["3d print it", "export as=stl"],
  ["publish it", "project act=publish"],
  ["give me the qr code", "project act=publish"],
  ["view it in ar", "project act=view"],
  ["put this project on my phone", "project act=view"],
  ["see the living room project in my room", "project act=view name=Living room"],
  ["send it to my phone", "project act=view"],
  ["open the living room project", "project act=open name=Living room"],
  ["create a new project called Shop", "project act=new name=Shop"],
  ["rename the project to Loft", "project act=rename to=Loft"],
]);
// Several at once: a kind of thing, what was just made, everything.
const SET: Here = { ...BUSY, things: [{ name: "Table", recipe: "table" }, { name: "Chair 1", recipe: "chair" }, { name: "Chair 2", recipe: "chair" }, { name: "Lamp", recipe: "lamp" }] };
is(SET, [
  ["make the chairs red", "change what=Chair 1 many=kind change(color=#d9432f)"],
  ["change the chairs to blue", "change what=Chair 1 many=kind change(color=#3f7fd0)"],
  ["make chair 2 green", "change what=Chair 2 change(color=#4f9a4b)"],
  ["make the chair green", "change what=Chair 1 change(color=#4f9a4b)"],
  ["make them bigger", "change many=last change(times=1.3)"],
  ["remove the chairs", "remove what=Chair 1 many=kind"],
  ["delete everything", "remove many=all"],
  ["paint everything white", "change many=all change(color=#f4f4f1)"],
  ["how big is the lamp", "size what=Lamp"],
]);
is(BUSY, ["what is the weather", "make a table of the planets", "thanks", "who made you", "what time is it", "add milk to my list", "add a chimney", "move the meeting to friday", "put the dentist appointment on my phone", "send the message to my phone in an hour"].map((text) => [text, ""]));

// How things move: which, what, and how; taken off, faster, and played.
is(BUSY, [
  ["make it spin", "animate do(move=spin)"],
  ["make the table spin slowly", "animate what=Table do(move=spin speed=0.5)"],
  ["make the chair bounce twice", "animate what=Chair do(move=bounce plays=2)"],
  ["make the table float up and down", "animate what=Table do(move=float)"],
  ["have it take off after 2 seconds", "animate do(move=launch at=2)"],
  ["make it drop from the sky", "animate do(move=drop)"],
  ["make it hover 20 cm", "animate do(move=float mm=200)"],
  ["make it turn around every 6 seconds forever", "animate do(move=spin length=6 plays=0)"],
  ["add a bounce animation to the chair", "animate what=Chair do(move=bounce)"],
  ["give it a spin animation", "animate do(move=spin)"],
  ["add an animation to the table", "animate what=Table do(move=spin)"],
  ["animate the table", "animate what=Table do(move=spin)"],
  ["animate it", "animate do(move=spin)"],
  ["spin the table", "animate what=Table do(move=spin)"],
  ["rotate it slowly", "animate do(move=spin speed=0.5)"],
  ["rotate the table 90 degrees", "change what=Table change(turn=-90)"],
  ["spin it 180 degrees", "change change(turn=-180)"],
  ["make the scan grow in", "animate what=Scan do(move=grow)"],
  ["make everything shrink away", "animate many=all do(move=shrink)"],
  ["stop the animation", "still"],
  ["stop spinning", "still move=spin"],
  ["stop the table from bouncing", "still what=Table move=bounce"],
  ["make it stop", "still"],
  ["remove the animation from the chair", "still what=Chair"],
  ["remove all animations", "still many=all"],
  ["make it spin faster", "pace move=spin times=1.6"],
  ["spin it twice as fast", "pace move=spin times=2"],
  ["make it spin twice as fast", "pace move=spin times=2"],
  ["spin faster", "pace move=spin times=1.6"],
  ["faster", "pace times=1.6"],
  ["make it go a bit slower", "pace times=0.8"],
  ["make the table bounce much faster", "pace what=Table move=bounce times=2"],
  ["play the animation at half speed", "pace times=0.5"],
  ["make the animation 3 times faster", "pace times=3"],
  ["slow the spinning down", "pace move=spin times=0.63"],
  ["speed it up a lot", "pace times=2"],
  ["slow down the animation of the table", "pace what=Table times=0.63"],
  ["make it spin and bounce", "animate do(move=spin) then(move=bounce)"],
  ["make it red and spin it", "change change(color=#d9432f) then(move=spin)"],
  ["make the table grow and shrink", "animate what=Table do(move=pulse)"],
  ["make a chair and spin it", "make asks(recipe=chair name=Chair) then(move=spin)"],
  ["rename the table to spin and launch", "change what=Table change(name=Spin and launch)"],
  ["add a lamp that floats", "make asks(recipe=lamp name=Lamp) adds=true then(move=float)"],
  ["slow down the animation", "pace times=0.63"],
  ["play the animation", "play"],
  ["make it taller", "change change(grow(dim=h times=1.3))"],
]);
is(IDLE, ["make it spin", "play some music", "stop", "animate a story", "make the presentation pop", "stop talking", "spin up the server", "play the video"].map((text) => [text, ""]));
is(BUSY, ["stop talking", "play some music", "stop the music", "shake my confidence", "give me a break", "make a note", "bounce some ideas"].map((text) => [text, ""]));

// Made and set moving in one sentence, with nothing of ours open.
is(IDLE, [
  ["make a gear with 24 teeth and spin it", "make asks(recipe=gear set(n=24) name=Gear) then(move=spin)"],
  ["Make a rocket 30 cm tall that takes off", "make asks(recipe=rocket set(h=300) name=Rocket) then(move=launch)"],
  ["make a rocket and have it take off after 2 seconds", "make asks(recipe=rocket name=Rocket) then(move=launch at=2)"],
  ["make a spinning gear", "make asks(recipe=gear name=Gear) then(move=spin)"],
  ["create a slowly rotating gear with 12 teeth", "make asks(recipe=gear set(n=12) name=Gear) then(move=spin speed=0.5)"],
  ["make a cube, then make it bounce twice", "make asks(recipe=box name=Cube) then(move=bounce plays=2)"],
  ["make a ball that bounces up and down", "make asks(recipe=sphere name=Ball) then(move=bounce)"],
  ["make a robot that drops in and spins", "make asks(recipe=robot name=Robot) then(move=drop + move=spin)"],
  ["make a table with 4 chairs and make them float", "make asks(recipe=table name=Table + recipe=chair name=Chair count=4 place(how=round what=0)) then(move=float)"],
  ['make a 3D sign that says "Jump and spin"', "make asks(recipe=sign set(text=Jump and spin) name=Sign)"],
  ['make a 3D sign saying "Jump and spin" and spin it', "make asks(recipe=sign set(text=Jump and spin) name=Sign) then(move=spin)"],
  ["make a 3D gear with a spin animation", "make asks(recipe=gear name=Gear) then(move=spin)"],
  ["make a 3D model of a dragon that flies away", "model what=a dragon then(move=launch)"],
]);
is(IDLE, ["make a website with a button that spins", "make a list and shake it", "make a story about a dragon that flies away", "drive faster", "make this essay twice as fast to read", "talk faster", "speed up my laptop"].map((text) => [text, ""]));
is(BUSY, ["talk faster", "speed up the video", "type twice as fast", "slow down", "make the meeting go faster"].map((text) => [text, ""]));

assert.equal(plain("Hey Arcanus, could you please make a chair for me, thanks!"), "make a chair");
assert.deepEqual(wrong, [], `${wrong.length} read wrong:\n${wrong.join("\n")}`);
console.log("studio command: ok");
