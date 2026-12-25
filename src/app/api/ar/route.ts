// The AR projects saved on this computer for phones.
//   GET  /api/ar   -> { experiences }
// eslint-disable-next-line no-restricted-imports -- the public API also carries the browser client; the server needs only this pure part
import { listExperiences } from "@/modules/sphere/experience-store";
import { arAllowed, arFail, arJson } from "./http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!arAllowed(request)) return arJson({ error: "Not available to other sites." }, 403);
  try {
    return arJson({ experiences: await listExperiences() });
  } catch (err) {
    return arFail(err);
  }
}
