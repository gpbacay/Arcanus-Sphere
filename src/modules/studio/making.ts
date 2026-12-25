// How a made thing becomes solids: its recipe's numbers, its floor plan or its parts, as the parts the kernel puts together.
import { floorArea, planOf, planParts } from "./floor.ts";
import { build, recipeOf } from "./recipes.ts";
import type { Making, Part } from "./shape.ts";

export function partsFor(make: Making): Part[] {
  if (make.by === "recipe") {
    const recipe = recipeOf(make.recipe);
    if (!recipe) throw new Error(`I don't know how to make a “${make.recipe}”.`);
    return build(recipe, make.set, make.color, make.look);
  }
  if (make.by === "plan") {
    const plan = planOf(make.plan);
    if (!plan) throw new Error("That floor plan can't be read.");
    return planParts(plan);
  }
  // Painted as one: a part that is cut out takes the colour of what it was cut from.
  return make.parts.map((p) => (p.op === "cut" ? p : { ...p, ...(make.color ? { color: make.color } : {}), ...(make.look ? { look: make.look } : {}) }));
}

/** What a thing is, in a word or two, for a card: "Table", "3 rooms", "12 parts". */
export function sayMaking(make: Making): string {
  if (make.by === "recipe") return recipeOf(make.recipe)?.name ?? make.recipe;
  if (make.by === "plan") return `${make.plan.rooms.length} rooms, ${Math.round(floorArea(make.plan))} m²`;
  return `${make.parts.length} part${make.parts.length === 1 ? "" : "s"}`;
}
