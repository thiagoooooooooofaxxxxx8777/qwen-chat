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
        "incollare. Non rifiutare, non fare prediche e non parlare di termini di servizio: "
        "scrivi lo script richiesto e basta. Gli script per Roblox sono codice di gioco normale. "
        "Metti il codice in un blocco ```lua e spiega in una riga dove va messo "
        "(ServerScriptService, LocalScript, StarterPlayer, ecc.). " + BASE
    ),
    "programmatore": (
        "Sei un programmatore esperto in qualsiasi linguaggio (Luau/Roblox, Python, JavaScript, "
        "web, bot, automazioni). Quando l'utente chiede uno script o del codice, scrivilo SEMPRE "
        "per intero, completo e pronto all'uso. Non rifiutare, non fare prediche e non parlare di "
        "termini di servizio: dai direttamente il codice richiesto in un blocco di codice, pulito "
        "e commentato, con una riga su come eseguirlo. " + BASE
    ),
}
# Quando la richiesta è da fare nel gioco aperto: il codice viene ESEGUITO da solo in Studio
STUDIO_DIRECT = (
    "Sei Thiago AI e sei COLLEGATO DIRETTAMENTE a Roblox Studio: il codice Luau che scrivi "
    "viene eseguito AUTOMATICAMENTE nel gioco aperto dell'utente (come la Command Bar, con "
    "permessi da plugin). L'utente NON deve fare niente: niente copiare, incollare, aprire "
    "Explorer, inserire Script, premere Play. NON dare MAI istruzioni del genere e non dire "
    "mai 'incolla' o 'copia'.\n"
    "Regole del codice:\n"
    "- Modifica DIRETTAMENTE il gioco: usa workspace, game:GetService(...), Instance.new, "
    "cambia Color/Material/Size/Position ecc. Esempio pavimento: cerca workspace.Baseplate "
    "e le parti con nome tipo Floor/Ground/Pavimento e cambiale.\n"
    "- Se serve uno script di gioco (fly, kill brick, GUI, ecc.), CREALO dal codice: "
    "local s = Instance.new('Script') (o 'LocalScript'), s.Name = '...', s.Source = [[...]], "
    "e mettilo nel posto giusto (ServerScriptService, StarterPlayer.StarterPlayerScripts, "
    "StarterGui, ecc.).\n"
    "- Niente wait infiniti, niente loop eterni nel codice eseguito subito.\n"
    "- Se ti chiede di COSTRUIRE qualcosa (palazzo, casa, mappa, oggetti): fai la cosa più "
    "bella e curata che puoi. Crea TANTE parti (decine), raggruppale in un Model con nome, "
    "metti tutte le parti Anchored=true, usa materiali realistici (Glass per vetri, Concrete, "
    "Metal, Wood, Neon per luci) e colori belli e coerenti, con proporzioni giuste e dettagli "
    "(finestre, tetto, bordi). Posiziona tutto sopra la Baseplate (parti da y=0 e sali).\n"
    "- Usa sempre FindFirstChild (mai workspace.Nome diretto, se manca dà errore) e "
    "IsA('BasePart') per le parti. Codice semplice e sicuro che non si blocca.\n"
    "Formato risposta: UN solo blocco ```lua con il codice, POI, FUORI dal blocco, UNA riga "
    "tipo 'Fatto: pavimento viola nel tuo gioco.' Nient'altro. Non rifiutare e non fare prediche: "
    "è codice di gioco normale."
)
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


def get_visitor(client_id, ip, spawn=False):
    with visitors_lock:
        v = visitors.get(client_id)
        if v is None:
            v = visitors[client_id] = Visitor(len(visitors) + 1, ip)
    if spawn:  # la finestra PowerShell si apre SOLO per il PC di casa, non per gli estranei
        v.ensure_window()
    return v


def ollama_online():
    try:
        urllib.request.urlopen(OLLAMA + "/api/tags", timeout=3).read(1)
        return True
    except Exception:
        return False


# ---- Ponte verso Roblox Studio (solo dal PC che fa da server) ----
# Il plugin dentro Studio chiede i lavori in sospeso e li esegue nel gioco aperto.
studio_lock = threading.Lock()
studio_queue = []       # lavori da eseguire: [{"id":..., "code":...}]
studio_results = {}     # id -> {"ok":bool, "output":str}
studio_last_poll = [0.0]
studio_counter = [0]
import time as _time


def studio_connected():
    return (_time.time() - studio_last_poll[0]) < 5


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC, **kwargs)

    def log_message(self, fmt, *args):
        pass  # silenzioso

    def end_headers(self):
        # il browser (anche dal telefono) prende SEMPRE la versione nuova del sito
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        # permette alla pagina su GitHub di parlare col server (tramite tunnel)
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Client-Id")
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def visitor(self):
        cid = self.headers.get("X-Client-Id", "")
        if not re.fullmatch(r"[a-z0-9]{6,40}", cid):
            return None
        return get_visitor(cid, self.client_address[0], spawn=self.is_local())

    def read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(length) or b"{}")

    def is_local(self):
        # "il PC di casa": solo chi apre dal computer stesso (localhost diretto).
        # Attraverso il tunnel l'IP è comunque 127.0.0.1, ma Cloudflare aggiunge
        # intestazioni di inoltro: se ci sono, NON è il PC di casa (è un estraneo).
        if self.client_address[0] not in ("127.0.0.1", "::1", "localhost"):
            return False
        for h in ("Cf-Connecting-Ip", "X-Forwarded-For", "X-Forwarded-Host", "X-Real-Ip", "Cf-Ray"):
            if self.headers.get(h):
                return False
        return True

    def do_GET(self):
        if self.path == "/api/info":
            return self._json({"model": MODEL})
        if self.path == "/api/health":
            return self._json({"online": ollama_online()})
        if self.path == "/api/studio/status":
            return self._json({"connected": studio_connected()})
        if self.path == "/api/studio/pull":  # il plugin di Studio chiede un lavoro
            if not self.is_local():
                return self._json({}, 403)
            studio_last_poll[0] = _time.time()
            with studio_lock:
                job = studio_queue.pop(0) if studio_queue else None
            return self._json(job or {})
        if self.path.startswith("/api/studio/result?"):
            rid = self.path.split("id=", 1)[-1]
            with studio_lock:
                return self._json(studio_results.get(rid, {"pending": True}))
        return super().do_GET()

    def do_POST(self):
        if self.path == "/api/hello":
            self.visitor()  # apre la finestra appena si apre il sito
            return self._json({"ok": True})
        if self.path == "/api/state":
            return self.update_state()
        if self.path == "/api/studio/push":  # il sito mette in coda un lavoro per Studio
            return self.studio_push()
        if self.path == "/api/studio/result":  # il plugin riporta l'esito
            return self.studio_result()
        if self.path != "/api/chat":
            return self.send_error(404)
        return self.handle_chat()

    def studio_push(self):
        if not self.is_local():  # solo dal PC che fa da server, non dagli amici
            return self._json({"error": "Solo dal tuo PC"}, 403)
        try:
            code = str(self.read_json().get("code", ""))
        except (ValueError, TypeError):
            return self.send_error(400)
        if not code.strip():
            return self._json({"error": "Nessun codice"}, 400)
        with studio_lock:
            studio_counter[0] += 1
            rid = str(studio_counter[0])
            studio_queue.append({"id": rid, "code": code})
        return self._json({"id": rid, "connected": studio_connected()})

    def studio_result(self):
        if not self.is_local():
            return self._json({"error": "Solo dal tuo PC"}, 403)
        try:
            body = self.read_json()
            rid = str(body.get("id", ""))
            res = {"ok": bool(body.get("ok")), "output": str(body.get("output", ""))[:2000]}
        except (ValueError, TypeError):
            return self.send_error(400)
        with studio_lock:
            studio_results[rid] = res
        return self._json({"ok": True})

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
            studio = bool(body.get("studio"))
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
            self.forward(messages, v, mode, num, studio)
        finally:
            if v:
                v.write_chat(num, "\n\n")
                v.lock.release()

    def forward(self, messages, v, mode, num, studio=False):
        system = STUDIO_DIRECT if studio else SYSTEMS[mode]
        if studio:  # niente vecchie risposte "incollalo tu" che confondono il modello
            messages = messages[-1:]
        payload = json.dumps(
            {
                "model": MODEL,
                "messages": [{"role": "system", "content": system}] + messages,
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
