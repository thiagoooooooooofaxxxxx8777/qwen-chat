"""Qwen Chat - server locale.

Serve il sito (cartella "public") e inoltra le richieste di chat a Ollama.
Avvio:  python server.py   ->  http://localhost:8080
"""
import http.server
import json
import os
import socket
import urllib.request
from socketserver import ThreadingMixIn

PORT = int(os.environ.get("PORT", "8080"))
OLLAMA = os.environ.get("OLLAMA_URL", "http://localhost:11434")
MODEL = os.environ.get("QWEN_MODEL", "qwen3.5:9b")
SYSTEM = (
    "Sei un assistente amichevole. Rispondi nella lingua dell'utente, in modo breve e "
    "naturale, come in una chat tra amici. A un saluto rispondi con un saluto corto. "
    "Scrivi risposte lunghe solo se l'utente chiede spiegazioni dettagliate."
)
PUBLIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "public")


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC, **kwargs)

    def log_message(self, fmt, *args):
        pass  # silenzioso

    def do_GET(self):
        if self.path == "/api/info":
            return self._json({"model": MODEL})
        return super().do_GET()

    def do_POST(self):
        if self.path != "/api/chat":
            return self.send_error(404)
        length = int(self.headers.get("Content-Length", 0))
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
            messages = [
                {"role": m["role"], "content": str(m["content"])}
                for m in body.get("messages", [])
                if m.get("role") in ("user", "assistant")
            ]
        except (ValueError, KeyError, TypeError):
            return self.send_error(400, "Richiesta non valida")

        payload = json.dumps(
            {
                "model": MODEL,
                "messages": [{"role": "system", "content": SYSTEM}] + messages,
                "stream": True,
                "think": False,
            }
        ).encode()
        req = urllib.request.Request(
            OLLAMA + "/api/chat", data=payload, headers={"Content-Type": "application/json"}
        )
        try:
            upstream = urllib.request.urlopen(req, timeout=300)
        except Exception as e:  # Ollama spento o modello mancante
            return self._json({"error": f"Ollama non risponde: {e}"}, 502)

        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        try:
            for line in upstream:
                self.wfile.write(line)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass  # l'utente ha premuto "Stop"
        finally:
            upstream.close()

    def _json(self, obj, code=200):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class Server(ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        return "?"
    finally:
        s.close()


if __name__ == "__main__":
    print(f"Qwen Chat attivo (modello: {MODEL})")
    print(f"  Su questo PC:        http://localhost:{PORT}")
    print(f"  Da altri PC/telefoni nella stessa rete: http://{lan_ip()}:{PORT}")
    Server(("0.0.0.0", PORT), Handler).serve_forever()
