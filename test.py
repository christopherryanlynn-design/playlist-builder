"""Runs every test in a hidden browser and exits 1 if any fail. Needs Chrome, Edge or Chromium, and nothing else.

Set BROWSER_PATH to use a particular browser. --all lists the tests that pass too.
"""
import json
import os
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from serve import Handler

LIMIT_SECONDS = 120
WEB = Path(__file__).resolve().parent / "web"
# Importing tests.js waits for every test to finish. A script that can't load is reported rather than timing out.
PAGE = b"""<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><pre id="out"></pre><script type="module">
let results;
try {
  await import('./tests.js');
  results = window.testResults ?? [];
} catch (err) {
  results = [{ name: 'tests.js runs', pass: false, note: String(err) }];
}
await fetch('/results', { method: 'POST', body: JSON.stringify(results) });
</script>"""


class TestHandler(Handler):
    def __init__(self, *args, results, **kwargs):
        self.results = results
        super().__init__(*args, **kwargs)

    def do_GET(self):
        if self.path != "/run":
            return super().do_GET()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(PAGE)))
        self.end_headers()
        self.wfile.write(PAGE)

    def do_POST(self):
        self.results.put(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        self.send_response(204)
        self.end_headers()


def find_browser():
    if os.environ.get("BROWSER_PATH"):
        return os.environ["BROWSER_PATH"]
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "msedge"):
        if shutil.which(name):
            return shutil.which(name)
    places = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/opt/pw-browsers/chromium",  # Claude Code cloud sessions
    ]
    for root in filter(None, map(os.environ.get, ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"))):
        places += [f"{root}/Google/Chrome/Application/chrome.exe", f"{root}/Microsoft/Edge/Application/msedge.exe"]
    return next((p for p in places if os.path.isfile(p)), None)


def run(browser, handler=TestHandler):
    """The tests' results, or a sentence saying why there are none."""
    results = queue.Queue()
    # Any free port, so the app can stay open meanwhile.
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(handler, directory=str(WEB), results=results))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    profile = tempfile.mkdtemp(prefix="playlist-tests-")
    command = [browser, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
               "--disable-background-networking", "--disable-component-update",
               f"--user-data-dir={profile}"]
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        command.append("--no-sandbox")  # as root, Chrome only starts with its sandbox off
    process = None
    try:
        process = subprocess.Popen([*command, f"http://127.0.0.1:{server.server_port}/run"],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.monotonic() + LIMIT_SECONDS
        while time.monotonic() < deadline:
            try:
                return results.get(timeout=0.5)
            except queue.Empty:
                if process.poll():
                    return f"The browser stopped early (exit code {process.returncode}): {browser}"
        return f"The tests didn't finish in {LIMIT_SECONDS} seconds."
    except OSError as err:
        return f"Couldn't start the browser: {err}"
    finally:
        if process:
            process.terminate()
            try:
                process.wait(10)
            except subprocess.TimeoutExpired:
                process.kill()
        server.shutdown()
        server.server_close()
        shutil.rmtree(profile, ignore_errors=True)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")  # an older Windows console can't print every song name
    browser = find_browser()
    if not browser:
        sys.exit("No Chrome, Edge or Chromium found. Install one, or set BROWSER_PATH to where it is.")
    started = time.monotonic()
    results = run(browser)
    if isinstance(results, str):
        sys.exit(results)
    if not results:
        sys.exit("No tests ran.")
    failed = [r for r in results if not r["pass"]]
    for r in results if "--all" in sys.argv else failed:
        print(f"{'PASS' if r['pass'] else 'FAIL'}  {r['name']}" + (f"  ({r['note']})" if r["note"] else ""))
    print(f"{len(results) - len(failed)} of {len(results)} tests passed in {time.monotonic() - started:.0f} seconds.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
