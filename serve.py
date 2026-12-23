"""Serves Playlist Builder on this computer only, at http://127.0.0.1:8888/."""
import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

URL = "http://127.0.0.1:8888/"


class Handler(SimpleHTTPRequestHandler):
    # Windows can map .js to text/plain in the registry, which browsers refuse to run.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript"}

    def do_GET(self):
        # Spotify returns here after sign-in; the page itself reads the rest of the address.
        if self.path.split("?", 1)[0] == "/callback":
            self.path = "/index.html"
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_request(self, code="-", size="-"):
        pass  # the sign-in code is in the /callback address; keep it out of the log


class Server(ThreadingHTTPServer):
    allow_reuse_address = False  # on Windows, reuse would let two copies share the port


if __name__ == "__main__":
    handler = partial(Handler, directory=str(Path(__file__).parent / "web"))
    try:
        server = Server(("127.0.0.1", 8888), handler)
    except OSError:
        sys.exit(f"Port 8888 is busy. Playlist Builder may already be running: open {URL}")
    print(f"Playlist Builder is running at {URL}\nClose this window to stop it.", flush=True)
    if "--no-browser" not in sys.argv:
        webbrowser.open(URL)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
