// One AR project, as a phone gets it.
//   GET    /api/ar/:id         -> it, with its target image (a data URL) when it has one
//   GET    /api/ar/:id/model   -> its things, as one .glb (./model/route.ts)
//   PUT    /api/ar/:id  form: name, type, orb, image?, model?  -> it, made or replaced
//   DELETE /api/ar/:id
// eslint-disable-next-line no-restricted-imports -- the public API also carries the browser client; the server needs only this pure part
import { deleteExperience, readExperience, saveExperience } from "@/modules/sphere/experience-store";
import { arAllowed, arFail, arFile, arJson } from "../http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  if (!arAllowed(request)) return arJson({ error: "Not available to other sites." }, 403);
  try {
    return arJson(await readExperience((await ctx.params).id));
  } catch (err) {
    return arFail(err);
  }
}

export async function PUT(request: Request, ctx: Ctx) {
  if (!arAllowed(request)) return arJson({ error: "Not available to other sites." }, 403);
  try {
    const form = await request.formData();
    const type = form.get("type");
    if (type !== "world" && type !== "image") return arJson({ error: "Choose world tracking or image tracking." }, 400);
    return arJson(await saveExperience((await ctx.params).id, { name: String(form.get("name") ?? ""), type, orb: form.get("orb") === "1", image: await arFile(form, "image"), model: await arFile(form, "model") }));
  } catch (err) {
    return arFail(err);
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  if (!arAllowed(request)) return arJson({ error: "Not available to other sites." }, 403);
  try {
    await deleteExperience((await ctx.params).id);
    return arJson({ ok: true });
  } catch (err) {
    return arFail(err);
  }
}
