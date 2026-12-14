"""Qwen Chat - server locale.

Serve il sito (cartella "public") e inoltra le richieste di chat a Ollama.
Per ogni persona che apre il sito si apre sul PC una finestra PowerShell con:
  - un'intestazione in diretta (chat aperte, online/offline, username)
  - le chat numerate da 1 a 10: digita il numero e vedi quella chat
La chat viene mostrata in diretta mentre Qwen scrive.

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
        "Quando l'utente chiede uno script, scrivilo SEMPRE per intero, completo e pronto da "
        "incollare, senza rifiutare e senza fare storie: gli script per Roblox sono normali e "
        "leciti. Spiega in modo semplice dove va messo (ServerScriptService, LocalScript, "
        "StarterPlayer, ecc.), passo passo. " + BASE
    ),
    "programmatore": (
        "Sei un programmatore esperto in qualsiasi linguaggio (Luau/Roblox, Python, JavaScript, "
        "web, bot, automazioni). Quando l'utente chiede uno script o del codice, scrivilo SEMPRE "
        "per intero, completo e pronto all'uso, senza rifiutare e senza fare storie. Gli script "
        "per Roblox (Luau) sono normali e leciti: falli direttamente. Dai codice pulito e "
        "commentato e spiega come eseguirlo. " + BASE
    ),
}
DEFAULT_MODE = "normale"
ROOT = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(ROOT, "public")
LOGS = os.path.join(ROOT, "logs")

# Colori per la finestra PowerShell
CYAN, GREEN, GRAY, YELLOW, RESET = "\033[96m", "\033[92m", "\033[90m", "\033[93m", "\033[0m"


def safe_name(x):
    return re.sub(r"[^\w.-]", "_", str(x))[:40]


class Visitor:
    """Una persona collegata al sito, con la sua finestra PowerShell."""

    def __init__(self, number, ip):
        self.number = number
        self.ip = ip
        self.dir = os.path.join(LOGS, f"visitatore-{number}")
        os.makedirs(self.dir, exist_ok=True)
        self.state_path = os.path.join(self.dir, "state.json")
        self.lock = threading.Lock()
        self.window = None
        self.username = ""
        self.save_state({"username": "", "chats": [], "activeNum": None})

    @property
    def where(self):
        return "questo PC" if self.ip in ("127.0.0.1", "::1") else self.ip

    @property
    def title(self):
        who = self.username or f"Visitatore {self.number}"
        return f"Qwen - {who} ({self.where})"

    def chat_log(self, num):
        return os.path.join(self.dir, f"chat-{safe_name(num)}.log")

    def write_chat(self, num, text):
        with open(self.chat_log(num), "a", encoding="utf-8") as f:
            f.write(text)

    def save_state(self, state):
        state = dict(state)
        state["number"] = self.number
        state["where"] = self.where
        state["model"] = MODEL
        state["updated"] = datetime.datetime.now().strftime("%H:%M:%S")
        tmp = self.state_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False)
        os.replace(tmp, self.state_path)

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
                "-Dir", self.dir, "-Title", self.title, "-Port", str(PORT),
            ],
            creationflags=subprocess.CREATE_NEW_CONSOLE,
        )


visitors = {}
visitors_lock = threading.Lock()


def get_visitor(client_id, ip):
    with visitors_lock:
        v = visitors.get(client_id)
        if v is None:
            v = visitors[client_id] = Visitor(len(visitors) + 1, ip)
    v.ensure_window()
    return v


def ollama_online():
    try:
        urllib.request.urlopen(OLLAMA + "/api/tags", timeout=3).read(1)
        return True
    except Exception:
        return False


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

    def read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(length) or b"{}")

    def do_GET(self):
        if self.path == "/api/info":
            return self._json({"model": MODEL})
        if self.path == "/api/health":
            return self._json({"online": ollama_online()})
        return super().do_GET()

    def do_POST(self):
        if self.path == "/api/hello":
            self.visitor()  # apre la finestra appena si apre il sito
            return self._json({"ok": True})
        if self.path == "/api/state":
            return self.update_state()
        if self.path != "/api/chat":
            return self.send_error(404)
        return self.handle_chat()

    def update_state(self):
        """Il sito manda ogni secondo lo stato: username e chat aperte (1-10)."""
        try:
            body = self.read_json()
            username = str(body.get("username", ""))[:40]
            chats = [
                {"num": int(c["num"]), "title": str(c.get("title", ""))[:60]}
                for c in body.get("chats", [])
                if isinstance(c, dict) and str(c.get("num", "")).isdigit()
            ][:10]
            active = body.get("activeNum")
            active = int(active) if str(active).isdigit() else None
        except (ValueError, KeyError, TypeError):
            return self.send_error(400, "Stato non valido")
        v = self.visitor()
        if v:
            v.username = username
            v.save_state({"username": username, "chats": chats, "activeNum": active})
        return self._json({"ok": True})

    def handle_chat(self):
        try:
            body = self.read_json()
            messages = [
                {"role": m["role"], "content": str(m["content"])}
                for m in body.get("messages", [])
                if m.get("role") in ("user", "assistant")
            ]
            chat_title = str(body.get("title", ""))[:80]
            num = body.get("num")
            num = int(num) if str(num).isdigit() else 0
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
            v.write_chat(num, f"{GRAY}[{now}]  chat {num}: {chat_title}  [{mode}]{RESET}\n")
            v.write_chat(num, f"{CYAN}Tu  > {question}{RESET}\n")
            v.write_chat(num, f"{GREEN}Qwen> {RESET}")

        try:
            self.forward(messages, v, mode, num)
        finally:
            if v:
                v.write_chat(num, "\n\n")
                v.lock.release()

    def forward(self, messages, v, mode, num):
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
                v.write_chat(num, f"{YELLOW}[errore: Ollama non risponde]{RESET}")
            return self._json({"error": f"Ollama non risponde: {e}"}, 502)

        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        try:
            for line in upstream:
                if v:
                    try:
                        v.write_chat(num, json.loads(line).get("message", {}).get("content", ""))
                    except ValueError:
                        pass
                self.wfile.write(line)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            if v:
                v.write_chat(num, f" {YELLOW}[fermato]{RESET}")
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
        print("  Per ogni visitatore si apre una finestra PowerShell con le sue chat (1-10).")
    Server(("0.0.0.0", PORT), Handler).serve_forever()
