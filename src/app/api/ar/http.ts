// Shared by the AR experience routes. The phone that scans the QR is this same app, so it may call them;
// another site in the browser may not (it cannot set this header without a preflight these routes never answer).
// eslint-disable-next-line no-restricted-imports -- the public API also carries the browser client; the server needs only this pure part
import { MAX_IMAGE_BYTES, MAX_MODEL_BYTES } from "@/modules/sphere/experience";

const HEADERS = { "cache-control": "no-store" };

export function arJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: HEADERS });
}

export function arAllowed(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  return (!site || site === "same-origin") && request.headers.get("x-arcanus") === "ar";
}

export function arFail(err: unknown) {
  const status = err && typeof err === "object" && "status" in err && typeof err.status === "number" ? err.status : 500;
  const error = err instanceof Error ? err.message : "Could not save the experience.";
  return arJson({ error }, status >= 400 && status < 600 ? status : 500);
}

/** An optional file of the form. Empty means "none". */
export async function arFile(form: FormData, field: "image" | "model"): Promise<Buffer | undefined> {
  const value = form.get(field);
  if (!(value instanceof Blob) || value.size === 0) return undefined;
  if (field === "image" && value.size > MAX_IMAGE_BYTES) throw Object.assign(new Error("That image is over 6 MB."), { status: 413 });
  if (field === "model" && value.size > MAX_MODEL_BYTES) throw Object.assign(new Error("That project is over 24 MB, too much for a phone."), { status: 413 });
  return Buffer.from(await value.arrayBuffer());
}
