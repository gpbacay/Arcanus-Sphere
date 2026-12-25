// The things of an AR project, as one .glb: what the AR page stands on the floor (GET /api/ar/:id/model).
// eslint-disable-next-line no-restricted-imports -- the public API also carries the browser client; the server needs only this pure part
import { readModel } from "@/modules/sphere/experience-store";
import { arAllowed, arFail, arJson } from "../../http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!arAllowed(request)) return arJson({ error: "Not available to other sites." }, 403);
  try {
    return new Response(new Uint8Array(await readModel((await ctx.params).id)), { headers: { "content-type": "model/gltf-binary", "cache-control": "no-store" } });
  } catch (err) {
    return arFail(err);
  }
}
