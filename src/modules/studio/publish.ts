// A project on your phone: packed into one .glb and saved on this computer, where the AR page (/ar?e=<id>) finds it.
// Saving again after a change is the same link, so a code already scanned shows the new version when it is opened again.
import { deleteSavedExperience, publishExperience } from "@/modules/sphere";
import { modeller } from "./maker";
import { MAX_FILE, HOME, type Project } from "./shape";
import { livePrint, projectBy, setLive, sources, targetOf } from "./store";

/** Arcanus's own project in your room needs no saving: the AR page is that, without being told more. */
export const alwaysLive = (project: Project) => project.id === HOME && project.track === "world" && project.things.every((t) => t.kind === "orb");

export const isLive = (project: Project): "yes" | "older" | "no" => (alwaysLive(project) ? "yes" : !project.live ? "no" : project.live.print === livePrint(project) ? "yes" : "older");

export async function publish(id: string) {
  const project = projectBy(id);
  if (!project) throw new Error("That project isn't here any more.");
  const shown = project.things.filter((t) => !t.hidden);
  if (!shown.length) throw new Error("There is nothing in this project yet. Put something in it first.");
  const target = project.track === "image" ? await targetOf(project) : null;
  if (project.track === "image" && !target) throw new Error("Choose the picture your phone should look for first.");
  const print = livePrint(project);
  const orb = shown.some((t) => t.kind === "orb");
  const solid = shown.some((t) => t.kind !== "orb");
  const model = solid ? await modeller("pack", { things: await sources(project, shown), name: project.name }) : null;
  if (model && model.byteLength > MAX_FILE) throw new Error(`This project is ${Math.round(model.byteLength / 1e6)} MB, more than the ${MAX_FILE / 1e6} MB a phone can take. Take out what it doesn't need.`);
  await publishExperience(id, { name: project.name, type: project.track, orb, ...(target ? { image: new Blob([target.slice()]) } : {}), ...(model ? { model: new Blob([model], { type: "model/gltf-binary" }) } : {}) });
  setLive(id, { at: Date.now(), print });
}

export async function unpublish(id: string) {
  await deleteSavedExperience(id);
  setLive(id, undefined);
}
