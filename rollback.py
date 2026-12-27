"""Checks that the live page can be put back without losing anyone's saved setup. Exits 1 if it can't.

Runs the released page and the one here in one hidden browser with one saved setup, going from the first to
the second and back. Spotify is a stand-in, so it needs no account. Run it before every big release:

    python3 rollback.py            against the last release before the redesign
    python3 rollback.py <commit>   against another one
"""
import io
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

import test

# The release to go back to. Move it on once a newer one has proved itself.
RELEASE = "f3d0b7b3f183b9d2c07e33ad474000a6f3286413"
HERE = Path(__file__).resolve().parent
PAGE = b"""<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><body><script type="module" src="/check.js"></script>"""
SCRIPTS = {"/check.js": HERE / "rollback" / "check.js", "/spotify.js": HERE / "rollback" / "spotify.js"}


def handler(old):
    folders = {"old": Path(old) / "web", "new": test.WEB}

    class RollbackHandler(test.TestHandler):
        def answer(self, body, kind):
            self.send_response(200)
            self.send_header("Content-Type", f"{kind}; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path == "/run":
                return self.answer(PAGE, "text/html")
            if path in SCRIPTS:
                return self.answer(SCRIPTS[path].read_bytes(), "text/javascript")
            version, _, rest = path[1:].partition("/")
            if version not in folders:
                return self.send_error(404)
            if not rest:  # the page itself, with the stand-in for Spotify loaded first
                html = (folders[version] / "index.html").read_text(encoding="utf-8")
                return self.answer(html.replace("<head>", '<head><script src="/spotify.js"></script>', 1).encode(), "text/html")
            self.directory = str(folders[version])
            self.path = f"/{rest}"
            super().do_GET()

    return RollbackHandler


def main():
    release = sys.argv[1] if len(sys.argv) > 1 else RELEASE
    browser = test.find_browser()
    if not browser:
        sys.exit("No Chrome, Edge or Chromium found. Install one, or set BROWSER_PATH to where it is.")
    kept = subprocess.run(["git", "archive", release, "web"], cwd=HERE, capture_output=True)
    if kept.returncode:
        sys.exit(f"Can't read release {release[:7]} from git. Run git fetch and try again.")
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="playlist-release-") as old:
        with tarfile.open(fileobj=io.BytesIO(kept.stdout)) as files:
            files.extractall(old)
        results = test.run(browser, handler(old))
    if isinstance(results, str):
        sys.exit(results)
    for r in results:
        print(f"{'PASS' if r['pass'] else 'FAIL'}  {r['name']}" + (f"\n      {r['note']}" if r["note"] else ""))
    safe = bool(results) and all(r["pass"] for r in results)
    print(f"{'Safe' if safe else 'NOT SAFE'} to go back to {release[:7]} ({time.monotonic() - started:.0f} seconds).")
    sys.exit(0 if safe else 1)


if __name__ == "__main__":
    main()
