// The guard for the routes that give Arcanus hands on this computer (/api/device, /api/source): only a request from
// this machine may drive them. Host and x-arcanus are checked too: a site in the user's browser can't send that header
// without a CORS preflight these routes never answer, and DNS rebinding arrives with a foreign Host.
import { isIP } from "node:net";
import type { NextApiRequest } from "next";

const LOOPBACK = /^(?:127\.|::1$|::ffff:127\.)/;
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

/** True when `req` came from this machine, to localhost, with the header only Arcanus's own page sends for `service`. */
export function fromThisMachine(req: NextApiRequest, service: string) {
  return LOOPBACK.test(req.socket.remoteAddress ?? "") && LOCAL_HOST.test(req.headers.host ?? "") && req.headers["x-arcanus"] === service;
}

/** This machine, the network it is on (10.x, 192.168.x, 172.16–31.x, 100.64/10 as Tailscale uses, link-local), or no real address. */
export function privateAddress(ip: string): boolean {
  const v4 = ip.replace(/^::ffff:/i, "");
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  return v6 === "::" || v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

/**
 * True when `req` came from this machine or a device on its network (a phone, a headset, this computer at its
 * network address), with the header only Arcanus's own page sends for `service`. The Host must be localhost or an IP
 * address: DNS rebinding needs a name, so a site can't pass for Arcanus this way.
 * ponytail: anyone on the network who can reach the port passes, as with the relay (/api/web). Keep `npm run dev:https`
 * to networks you trust; add sign-in on the server before opening it wider (a tunnel, a public address).
 */
export function fromOwnNetwork(req: NextApiRequest, service: string) {
  const host = (req.headers.host ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  const remote = req.socket.remoteAddress ?? "";
  return isIP(remote) > 0 && privateAddress(remote) && (host.toLowerCase() === "localhost" || isIP(host) > 0) && req.headers["x-arcanus"] === service;
}
