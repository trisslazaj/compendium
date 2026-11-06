"""Static server for the design mocks that tells the browser not to cache, so edits show on reload."""
import functools, http.server, sys

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, *args):
        pass

root = sys.argv[1] if len(sys.argv) > 1 else '.'
http.server.ThreadingHTTPServer(('127.0.0.1', 4517), functools.partial(NoCache, directory=root)).serve_forever()
