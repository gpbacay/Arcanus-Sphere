# Starts Arcanus's own SearXNG on http://127.0.0.1:8888, without Docker. The web relay (src/app/api/web/route.ts)
# runs this on the first search once `npm run searxng` has installed it into .searxng/.
import os, runpy, secrets, sys, types

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(here, "..", ".searxng", "src"))
os.environ.setdefault("SEARXNG_SETTINGS_PATH", os.path.join(here, "settings.yml"))
os.environ.setdefault("SEARXNG_SECRET", secrets.token_hex(32))  # signs its own cookies; a new one each start is fine
# SearXNG imports the Unix-only `pwd` module only to log a Valkey error, and Arcanus runs it without Valkey: on Windows
# that import was the one thing that stopped it.
sys.modules.setdefault("pwd", types.ModuleType("pwd"))
runpy.run_module("searx.webapp", run_name="__main__")
