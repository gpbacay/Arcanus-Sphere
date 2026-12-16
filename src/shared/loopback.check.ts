// Run: node src/shared/loopback.check.ts
import assert from "node:assert/strict";
import type { NextApiRequest } from "next";
import { fromOwnNetwork, fromThisMachine } from "./loopback.ts";

const req = (remoteAddress: string, host: string, header = "browser") => ({ socket: { remoteAddress }, headers: { host, "x-arcanus": header } }) as unknown as NextApiRequest;

// This computer at localhost: both.
assert.ok(fromThisMachine(req("127.0.0.1", "localhost:3000"), "browser"));
assert.ok(fromOwnNetwork(req("::1", "[::1]:3000"), "browser"));
// This computer at its network address, a phone on the network, a Tailscale device: the network only.
assert.ok(!fromThisMachine(req("192.168.1.5", "192.168.1.5:3000"), "browser"));
assert.ok(fromOwnNetwork(req("192.168.1.5", "192.168.1.5:3000"), "browser"));
assert.ok(fromOwnNetwork(req("::ffff:10.0.0.7", "10.0.0.2:3000"), "browser"));
assert.ok(fromOwnNetwork(req("100.101.1.2", "100.64.0.9:3000"), "browser"));
// A public address, a name (DNS rebinding), no header or another route's: neither.
assert.ok(!fromOwnNetwork(req("8.8.8.8", "192.168.1.5:3000"), "browser"));
assert.ok(!fromOwnNetwork(req("192.168.1.9", "evil.example:3000"), "browser"));
assert.ok(!fromOwnNetwork(req("192.168.1.9", "192.168.1.5:3000", ""), "browser"));
assert.ok(!fromOwnNetwork(req("192.168.1.9", "192.168.1.5:3000", "device"), "browser"));

console.log("loopback ok");
