// Installs Arcanus's own SearXNG into .searxng/ (no Docker): its source, and a Python virtual environment with what it
// needs. Run: npm run searxng     Run it again to update. Needs Python 3.10+. The web relay starts it (searxng/run.py)
// on the first search; nothing else to do.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", ".searxng");
const src = join(root, "src");
const venv = join(root, "venv");
const py = join(venv, process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit" });

const res = await fetch("https://codeload.github.com/searxng/searxng/tar.gz/refs/heads/master");
if (!res.ok) throw new Error(`GitHub answered ${res.status} for SearXNG's source.`);
mkdirSync(root, { recursive: true });
writeFileSync(join(root, "src.tar.gz"), Buffer.from(await res.arrayBuffer()));
rmSync(src, { recursive: true, force: true });
mkdirSync(src);
// Relative paths: a tar on PATH may be GNU tar, which reads "C:\…" as a remote host. A few server templates have ":"
// in their names, which Windows can't hold; SearXNG doesn't need them to run.
run("tar", ["-xzf", "../src.tar.gz", "--strip-components=1", "--exclude=*/utils/templates*"], src);
rmSync(join(root, "src.tar.gz"));
if (!existsSync(py)) run(process.platform === "win32" ? "python" : "python3", ["-m", "venv", venv]);
run(py, ["-m", "pip", "install", "-q", "-U", "pip"]);
run(py, ["-m", "pip", "install", "-q", "-r", join(src, "requirements.txt")]);
console.log("SearXNG is installed. Arcanus starts it on its first web search (http://127.0.0.1:8888).");
