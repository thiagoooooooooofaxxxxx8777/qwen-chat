"""Qwen Chat - server locale.

Serve il sito (cartella "public") e inoltra le richieste di chat a Ollama.
Per ogni persona che apre il sito si apre sul PC una finestra PowerShell
che mostra in diretta cosa scrive e cosa risponde Qwen.

Avvio:  python server.py   ->  http://localhost:8080
"""
import datetime
import http.server
import json
import os
import re
import socket
import subprocess
import sys
import threading
import urllib.request
from socketserver import ThreadingMixIn

PORT = int(os.environ.get("PORT", "8080"))
OLLAMA = os.environ.get("OLLAMA_URL", "http://localhost:11434")
MODEL = os.environ.get("QWEN_MODEL", "qwen3.5:9b")
MONITOR = os.environ.get("QWEN_MONITOR", "1") != "0"  # 0 = niente finestre PowerShell
BASE = (
    "Rispondi sempre nella lingua dell'utente (di solito italiano). "
    "A un saluto rispondi con un saluto corto; scrivi risposte lunghe solo quando servono."
)
# Prompt diverso per ogni modalità scelta dalla freccetta accanto alla barra
SYSTEMS = {
    "normale": (
        "Sei un assistente amichevole e naturale, come in una chat tra amici. " + BASE
    ),
    "giochi": (
        "Sei un esperto di sviluppo giochi, con specialità Roblox Studio e linguaggio Luau. "
        "Aiuti a creare giochi, script Luau, animazioni, scene ed effetti 3D. "
        "Dai codice Luau pronto da incollare e spieghi dove va messo (ServerScriptService, "
        "LocalScript, ecc.) in modo semplice, passo passo. " + BASE
    ),
    "programmatore": (
        "Sei un programmatore esperto in qualsiasi linguaggio (Python, JavaScript, web, bot, "
        "automazioni). Dai codice completo, pulito e commentato, e spieghi come eseguirlo. " + BASE
    ),
}
DEFAULT_MODE = "normale"
ROOT = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(ROOT, "public")
LOGS = os.path.join(ROOT, "logs")

# Colori per la finestra PowerShell
CYAN, GREEN, GRAY, YELLOW, RESET = "\033[96m", "\033[92m", "\033[90m", "\033[93m", "\033[0m"


class Visitor:
    """Una persona collegata al sito, con la sua finestra PowerShell."""

    def __init__(self, number, ip):
        self.number = number
        self.ip = ip
        self.log_path = os.path.join(LOGS, f"visitatore-{number}.log")
        self.lock = threading.Lock()
        self.window = None
        open(self.log_path, "w", encoding="utf-8").close()

    @property
    def title(self):
        where = "questo PC" if self.ip in ("127.0.0.1", "::1") else self.ip
        return f"Qwen - Visitatore {self.number} ({where})"

    def ensure_window(self):
        """Apre la finestra PowerShell, o la riapre se è stata chiusa."""
        if not MONITOR or sys.platform != "win32":
            return
        if self.window and self.window.poll() is None:
            return
        self.window = subprocess.Popen(
            [
                "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                "-File", os.path.join(ROOT, "monitor.ps1"),
                "-Log", self.log_path, "-Title", self.title,
            ],
            creationflags=subprocess.CREATE_NEW_CONSOLE,
        )

    def write(self, text):
        with open(self.log_path, "a", encoding="utf-8") as f:
            f.write(text)


visitors = {}
visitors_lock = threading.Lock()


def get_visitor(client_id, ip):
    with visitors_lock:
        v = visitors.get(client_id)
        if v is None:
            v = visitors[client_id] = Visitor(len(visitors) + 1, ip)
            now = datetime.datetime.now().strftime("%H:%M:%S")
            v.write(f"{YELLOW}=== {v.title} - collegato alle {now} ==={RESET}\n\n")
    v.ensure_window()
    return v


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC, **kwargs)

    def log_message(self, fmt, *args):
        pass  # silenzioso

    def visitor(self):
        cid = self.headers.get("X-Client-Id", "")
        if not re.fullmatch(r"[a-z0-9]{6,40}", cid):
            return None
        return get_visitor(cid, self.client_address[0])

    def do_GET(self):
        if self.path == "/api/info":
            return self._json({"model": MODEL})
        return super().do_GET()

    def do_POST(self):
        if self.path == "/api/hello":
            self.visitor()  # apre la finestra appena si apre il sito
            return self._json({"ok": True})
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
            chat_title = str(body.get("title", ""))[:80]
            mode = body.get("mode", DEFAULT_MODE)
            if mode not in SYSTEMS:
                mode = DEFAULT_MODE
        except (ValueError, KeyError, TypeError, AttributeError):
            return self.send_error(400, "Richiesta non valida")

        v = self.visitor()
        if v:
            v.lock.acquire()  # le risposte dello stesso visitatore non si mescolano
            now = datetime.datetime.now().strftime("%H:%M:%S")
            question = messages[-1]["content"] if messages else ""
            v.write(f"{GRAY}[{now}] chat: {chat_title}  [modalita: {mode}]{RESET}\n")
            v.write(f"{CYAN}Tu  > {question}{RESET}\n")
            v.write(f"{GREEN}Qwen> {RESET}")

        try:
            self.forward(messages, v, mode)
        finally:
            if v:
                v.write("\n\n")
                v.lock.release()

    def forward(self, messages, v, mode=DEFAULT_MODE):
        payload = json.dumps(
            {
                "model": MODEL,
                "messages": [{"role": "system", "content": SYSTEMS[mode]}] + messages,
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
            if v:
                v.write(f"{YELLOW}[errore: Ollama non risponde]{RESET}")
            return self._json({"error": f"Ollama non risponde: {e}"}, 502)

        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        try:
            for line in upstream:
                if v:
                    try:
                        v.write(json.loads(line).get("message", {}).get("content", ""))
                    except ValueError:
                        pass
                self.wfile.write(line)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            if v:
                v.write(f" {YELLOW}[fermato]{RESET}")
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
    os.makedirs(LOGS, exist_ok=True)
    print(f"Qwen Chat attivo (modello: {MODEL})")
    print(f"  Su questo PC:        http://localhost:{PORT}")
    print(f"  Da altri PC/telefoni nella stessa rete: http://{lan_ip()}:{PORT}")
    if MONITOR:
        print("  Per ogni visitatore si apre una finestra PowerShell con la sua chat.")
    Server(("0.0.0.0", PORT), Handler).serve_forever()
