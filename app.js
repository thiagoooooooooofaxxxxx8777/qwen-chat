// Qwen Chat - le chat sono salvate nel browser (localStorage).
const KEY = "qwen-chat-v1";
const $ = (id) => document.getElementById(id);

// Codice di questo browser: il server apre una finestra PowerShell per ognuno
const CLIENT_ID = localStorage.getItem("qwen-client-id") ||
  (localStorage.setItem("qwen-client-id", (Date.now().toString(36) + Math.random().toString(36).slice(2, 12))),
   localStorage.getItem("qwen-client-id"));
const HEADERS = { "Content-Type": "application/json", "X-Client-Id": CLIENT_ID };

// Modalità selezionabili dalla freccetta accanto alla barra
const MODES = [
  { id: "normale", icon: "💬", name: "Normale", desc: "Domande, chiacchiere, aiuto di tutti i giorni" },
  { id: "giochi", icon: "🎮", name: "Giochi & 3D", desc: "Roblox (Luau), animazioni, 3D, effetti" },
  { id: "programmatore", icon: "💻", name: "Programmatore", desc: "Codice avanzato, siti, bot, automazioni" },
];
const modeById = (id) => MODES.find((m) => m.id === id) || MODES[0];
let currentMode = localStorage.getItem("qwen-mode") || "normale";

let state = load();
let controller = null; // per fermare la risposta
let stick = true;      // true = segui il fondo; diventa false appena l'utente scorre su

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.chats)) return s;
  } catch {}
  return { chats: [], currentId: null };
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
const current = () => state.chats.find((c) => c.id === state.currentId);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function newChat() {
  const chat = { id: uid(), title: "Nuova chat", archived: false, messages: [], updated: Date.now() };
  state.chats.unshift(chat);
  state.currentId = chat.id;
  assignNumbers();
  save();
  render();
  $("input").focus();
}

// Ogni chat aperta (non archiviata) ha un numero da 1 a 10, stabile.
// Alla chat 11ª in poi non resta un numero libero: niente numero.
function assignNumbers() {
  const open = state.chats.filter((c) => !c.archived);
  const used = new Set();
  for (const c of open) {
    if (c.num >= 1 && c.num <= 10 && !used.has(c.num)) used.add(c.num);
    else c.num = null;
  }
  for (const c of open) {
    if (!c.num) {
      let n = 1;
      while (n <= 10 && used.has(n)) n++;
      c.num = n <= 10 ? (used.add(n), n) : null;
    }
  }
  for (const c of state.chats) if (c.archived) c.num = null;
}
const chatByNum = (n) => state.chats.find((c) => !c.archived && c.num === n);

// ---------- Rendering ----------
function render() {
  renderSidebar();
  renderMessages();
}

function renderSidebar() {
  assignNumbers();
  const active = state.chats.filter((c) => !c.archived).sort((a, b) => b.updated - a.updated);
  const archived = state.chats.filter((c) => c.archived).sort((a, b) => b.updated - a.updated);
  fillList($("chatList"), active, "Nessuna chat. Premi ＋ per iniziare.", true);
  fillList($("archiveList"), archived, "Nessuna chat archiviata.", false);
  $("archCount").textContent = archived.length ? `(${archived.length})` : "";
}

function fillList(el, chats, emptyText, withNum) {
  el.innerHTML = "";
  if (!chats.length) {
    el.innerHTML = `<div class="empty">${emptyText}</div>`;
    return;
  }
  for (const c of chats) {
    const item = document.createElement("div");
    item.className = "chat-item" + (c.id === state.currentId ? " active" : "");
    item.dataset.id = c.id;
    if (withNum && c.num) {
      const badge = document.createElement("span");
      badge.className = "num";
      badge.textContent = c.num;
      item.append(badge);
    }
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = c.title;
    const more = document.createElement("button");
    more.className = "more";
    more.textContent = "⋯";
    more.title = "Opzioni";
    more.onclick = (e) => { e.stopPropagation(); openMenu(c, more); };
    item.append(name, more);
    item.onclick = () => selectChat(c.id);
    item.ondblclick = () => startRename(c.id);
    el.append(item);
  }
}

function renderMessages() {
  const chat = current();
  const box = $("messages");
  box.innerHTML = "";
  $("chatTitle").textContent = chat ? chat.title : "Qwen Chat";
  if (!chat || !chat.messages.length) {
    box.innerHTML = `<div class="welcome"><h2>Ciao! 👋</h2><p>Scrivi qualcosa a Qwen qui sotto.</p></div>`;
    return;
  }
  for (const m of chat.messages) addBubble(m.role, m.content);
  box.scrollTop = box.scrollHeight;
}

function addBubble(role, text) {
  const wrap = document.createElement("div");
  wrap.className = "msg " + role;
  const b = document.createElement("div");
  b.className = "bubble";
  b.innerHTML = format(text);
  wrap.append(b);
  $("messages").append(wrap);
  return b;
}

// Formattazione minima: blocchi di codice, `codice`, **grassetto**
function format(text) {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return esc
    .replace(/```(\w*)\n?([\s\S]*?)(```|$)/g, (_, l, code) => `<pre><code>${code}</code></pre>`)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
}

// ---------- Azioni sulle chat ----------
function selectChat(id) {
  if (controller) return; // non cambiare chat mentre risponde
  state.currentId = id;
  save();
  document.body.classList.remove("side-open");
  render();
}

function openMenu(chat, anchor) {
  const menu = $("menu");
  menu.innerHTML = "";
  const items = [
    ["✏️ Rinomina", () => startRename(chat.id)],
    chat.archived
      ? ["📤 Ripristina", () => setArchived(chat.id, false)]
      : ["🗄️ Archivia", () => setArchived(chat.id, true)],
    ["🗑️ Elimina", () => deleteChat(chat.id), "danger"],
  ];
  for (const [label, fn, cls] of items) {
    const btn = document.createElement("button");
    btn.textContent = label;
    if (cls) btn.className = cls;
    btn.onclick = () => { closeMenu(); fn(); };
    menu.append(btn);
  }
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.min(r.left, innerWidth - 180) + "px";
  menu.style.top = Math.min(r.bottom + 4, innerHeight - 140) + "px";
  menu.classList.remove("hidden");
}
function closeMenu() { $("menu").classList.add("hidden"); }
document.addEventListener("click", (e) => { if (!$("menu").contains(e.target)) closeMenu(); });

function startRename(id) {
  const item = document.querySelector(`.chat-item[data-id="${id}"]`);
  const chat = state.chats.find((c) => c.id === id);
  if (!item || !chat) return;
  const input = document.createElement("input");
  input.value = chat.title;
  item.querySelector(".name").replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (ok && v) { chat.title = v.slice(0, 80); save(); }
    render();
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  };
  input.onblur = () => finish(true);
  input.onclick = (e) => e.stopPropagation();
}

function setArchived(id, value) {
  const chat = state.chats.find((c) => c.id === id);
  chat.archived = value;
  if (value && state.currentId === id) state.currentId = null;
  if (value) $("archiveList").classList.remove("hidden"), ($("toggleArchive").firstChild.textContent = "▾ Archiviate ");
  save();
  render();
}

function deleteChat(id) {
  const chat = state.chats.find((c) => c.id === id);
  if (!confirm(`Eliminare "${chat.title}"? Non si può annullare.`)) return;
  state.chats = state.chats.filter((c) => c.id !== id);
  if (state.currentId === id) state.currentId = null;
  save();
  render();
}

// ---------- Invio messaggi ----------
async function send(text) {
  let chat = current();
  if (!chat || chat.archived) { newChat(); chat = current(); }
  chat.messages.push({ role: "user", content: text });
  if (chat.title === "Nuova chat") chat.title = text.slice(0, 40) + (text.length > 40 ? "…" : "");
  chat.updated = Date.now();
  save();
  render();

  const bubble = addBubble("assistant", "");
  bubble.classList.add("typing");
  const box = $("messages");
  stick = true;
  box.scrollTop = box.scrollHeight; // parte dal fondo
  let answer = "";
  setBusy(true);
  controller = new AbortController();
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ messages: chat.messages, title: chat.title, mode: currentMode, num: chat.num || 0 }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Errore " + res.status);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const data = JSON.parse(line);
        if (data.error) throw new Error(data.error);
        answer += data.message?.content || "";
      }
      // Segue il fondo solo finché "stick" è vero. Appena scorri su, stick
      // diventa falso (vedi il listener sotto) e resti dove sei.
      bubble.innerHTML = format(answer);
      if (stick) box.scrollTop = box.scrollHeight;
    }
  } catch (err) {
    if (err.name !== "AbortError") {
      bubble.parentElement.className = "msg error";
      bubble.textContent = "⚠️ " + err.message + " — Ollama è acceso?";
    }
  } finally {
    bubble.classList.remove("typing");
    if (answer) {
      chat.messages.push({ role: "assistant", content: answer });
      chat.updated = Date.now();
      save();
      addStudioAction(bubble, extractLua(answer), text); // pulsante "Fai nel mio Studio"
    }
    controller = null;
    setBusy(false);
    renderSidebar();
  }
}

function setBusy(busy) {
  const btn = $("sendBtn");
  btn.textContent = busy ? "■" : "➤";
  btn.classList.toggle("stop", busy);
  btn.setAttribute("aria-label", busy ? "Ferma" : "Invia");
}

// ---------- Eventi ----------
$("composer").onsubmit = (e) => {
  e.preventDefault();
  if (controller) { controller.abort(); return; }
  const text = $("input").value.trim();
  if (!text) return;
  $("input").value = "";
  autosize();
  send(text);
};
$("input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (!controller) $("composer").requestSubmit(); // Invio non ferma la risposta
  }
});
const autosize = () => { const t = $("input"); t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; t.style.overflowY = t.scrollHeight > 200 ? "auto" : "hidden"; };
$("input").addEventListener("input", autosize);
// Mentre Qwen scrive: se scorri su, smetto di seguirti il fondo; se torni giù, riprendo.
$("messages").addEventListener("scroll", () => {
  const box = $("messages");
  stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
});
$("newChat").onclick = () => { if (!controller) { newChat(); document.body.classList.remove("side-open"); } };
$("menuBtn").onclick = () => document.body.classList.toggle("side-open");
$("toggleArchive").onclick = () => {
  const list = $("archiveList");
  list.classList.toggle("hidden");
  $("toggleArchive").firstChild.textContent = list.classList.contains("hidden") ? "▸ Archiviate " : "▾ Archiviate ";
};

// ---------- Modalità ----------
function refreshModeBtn() {
  const m = modeById(currentMode);
  $("modeIcon").textContent = m.icon;
  $("modeBtn").title = "Modalità: " + m.name;
  $("input").placeholder = currentMode === "normale" ? "Scrivi a Qwen…" : `Scrivi a Qwen (${m.name})…`;
}
function openModeMenu() {
  const menu = $("modeMenu");
  menu.innerHTML = "";
  for (const m of MODES) {
    const btn = document.createElement("button");
    if (m.id === currentMode) btn.className = "sel";
    btn.innerHTML =
      `<span class="mi-icon">${m.icon}</span>` +
      `<span><span class="mi-name">${m.name}</span><br><span class="mi-desc">${m.desc}</span></span>`;
    btn.onclick = () => {
      currentMode = m.id;
      localStorage.setItem("qwen-mode", m.id);
      refreshModeBtn();
      closeModeMenu();
      $("input").focus();
    };
    menu.append(btn);
  }
  menu.classList.remove("hidden");
  $("modeBtn").classList.add("open");
  const r = $("modeBtn").getBoundingClientRect();
  const h = menu.offsetHeight;
  menu.style.left = r.left + "px";
  menu.style.top = Math.max(8, r.top - h - 8) + "px"; // si apre verso l'alto
}
function closeModeMenu() {
  $("modeMenu").classList.add("hidden");
  $("modeBtn").classList.remove("open");
}
$("modeBtn").onclick = (e) => {
  e.stopPropagation();
  $("modeMenu").classList.contains("hidden") ? openModeMenu() : closeModeMenu();
};
document.addEventListener("click", (e) => {
  if (!$("modeMenu").contains(e.target) && e.target !== $("modeBtn")) closeModeMenu();
});
refreshModeBtn();

// ---------- Roblox Studio: esegui lo script nel gioco aperto ----------
function extractLua(text) {
  // primo blocco ```lua / ```luau, altrimenti il primo blocco di codice qualsiasi
  let m = text.match(/```(?:lua|luau)\s*\n([\s\S]*?)```/i);
  if (!m) m = text.match(/```[a-z]*\s*\n([\s\S]*?)```/i);
  return m ? m[1].trim() : "";
}

async function sendToStudio(code, note) {
  if (!code) { note.textContent = "⚠️ Nessuno script da eseguire."; return; }
  note.textContent = "⏳ Invio a Roblox Studio…";
  let id;
  try {
    const r = await (await fetch("/api/studio/push", { method: "POST", headers: HEADERS, body: JSON.stringify({ code }) })).json();
    if (r.error) throw new Error(r.error);
    id = r.id;
    if (!r.connected) { note.textContent = "⚠️ Studio non collegato: apri Roblox Studio e premi il pulsante Qwen."; return; }
  } catch (e) { note.textContent = "⚠️ " + e.message; return; }
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 600));
    try {
      const res = await (await fetch("/api/studio/result?id=" + id)).json();
      if (!res.pending) {
        note.textContent = res.ok ? "✅ Fatto nel tuo Studio!" : "⚠️ " + (res.output || "Errore in Studio");
        return;
      }
    } catch {}
  }
  note.textContent = "⌛ Nessuna risposta da Studio.";
}

function addStudioAction(bubble, code, text) {
  if (!code || (currentMode !== "giochi" && currentMode !== "programmatore")) return;
  const row = document.createElement("div");
  row.className = "studio-row";
  const btn = document.createElement("button");
  btn.className = "studio-btn";
  btn.textContent = "▶ Fai nel mio Studio";
  const note = document.createElement("span");
  note.className = "studio-note";
  btn.onclick = () => sendToStudio(code, note);
  row.append(btn, note);
  (bubble.closest(".msg") || bubble).after(row); // riga a tutta larghezza SOTTO la risposta
  if (/\bfallo\s+(te|tu|tutto)\b/i.test(text)) sendToStudio(code, note); // "fallo te" = eseguilo subito
}

// ---------- Microfono: parlare a voce invece di scrivere ----------
(function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $("micBtn");
  if (!SR) { btn.style.display = "none"; return; } // browser senza riconoscimento vocale
  const rec = new SR();
  rec.lang = "it-IT";
  rec.interimResults = true;
  rec.continuous = true;      // ascolto continuo
  let want = false;           // l'utente vuole che ascolti (resta acceso finché non lo spegne)
  let finalText = "";         // testo già confermato

  btn.onclick = () => {
    if (want) { want = false; try { rec.stop(); } catch {} return; }
    want = true;
    finalText = $("input").value;
    if (finalText && !finalText.endsWith(" ")) finalText += " ";
    try { rec.start(); } catch {}
  };
  rec.onstart = () => { btn.classList.add("rec"); btn.textContent = "⏺"; };
  rec.onend = () => {
    // Il motore si ferma da solo nelle pause: finché l'utente non preme stop, riparte.
    if (want) { try { rec.start(); } catch {} return; }
    btn.classList.remove("rec"); btn.textContent = "🎤";
  };
  rec.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") return; // normale: onend riavvia
    want = false; btn.classList.remove("rec"); btn.textContent = "🎤";
    if (e.error === "not-allowed" || e.error === "service-not-allowed")
      alert("Per usare il microfono devi dare il permesso al browser (e su http funziona solo da questo PC/localhost).");
  };
  rec.onresult = (ev) => {
    let interim = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalText += r[0].transcript + " ";
      else interim += r[0].transcript;
    }
    $("input").value = (finalText + interim).replace(/^\s+/, "");
    autosize();
  };
})();

// ---------- Accesso (password poi username) ----------
const PASSWORD = "5413";
let username = localStorage.getItem("qwen-username") || "";

function renderUserBox() {
  const box = $("userBox");
  if (username) {
    box.classList.remove("hidden");
    box.innerHTML = `<span class="ava">${username[0].toUpperCase()}</span><span class="uname">${username}</span>`;
  } else {
    box.classList.add("hidden");
  }
}

function startApp() {
  $("gate").classList.add("hidden");
  renderUserBox();
  $("input").focus();
}

function setupGate() {
  const form = $("gateForm"), input = $("gateInput"), err = $("gateErr");
  let step = "pass";
  const askName = () => {
    step = "name";
    $("gateTitle").textContent = "Username";
    $("gateHint").textContent = "Scegli il tuo nome utente";
    input.type = "text"; input.value = ""; input.classList.add("name");
    input.placeholder = "Il tuo username"; err.textContent = "";
    input.focus();
  };
  if (sessionStorage.getItem("qwen-unlocked")) {
    if (username) return startApp();
    askName();
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (step === "pass") {
      if (val === PASSWORD) {
        sessionStorage.setItem("qwen-unlocked", "1");
        username ? startApp() : askName();
      } else {
        err.textContent = "Password sbagliata"; input.value = ""; input.focus();
      }
    } else {
      if (!val) { err.textContent = "Scrivi un username"; return; }
      username = val.slice(0, 40);
      localStorage.setItem("qwen-username", username);
      startApp();
    }
  };
}

// ---------- Dati in diretta (ogni secondo) ----------
async function tick() {
  const open = state.chats.filter((c) => !c.archived).length;
  $("statOpen").textContent = open;
  let online = false;
  try { online = (await (await fetch("/api/health")).json()).online; } catch {}
  $("netDot").classList.toggle("on", online);
  $("netDot").classList.toggle("off", !online);
  $("netTxt").textContent = online ? "Online" : "Offline";
  // Roblox Studio collegato?
  try {
    const c = (await (await fetch("/api/studio/status")).json()).connected;
    $("statStudio").classList.toggle("hidden", !c);
  } catch {}
  // Manda lo stato al server: la finestra PowerShell lo usa per l'intestazione e le chat
  const chats = state.chats.filter((c) => !c.archived && c.num).map((c) => ({ num: c.num, title: c.title }));
  const activeNum = current() && !current().archived ? current().num : null;
  fetch("/api/state", { method: "POST", headers: HEADERS, body: JSON.stringify({ username, chats, activeNum }) }).catch(() => {});
}

fetch("/api/hello", { method: "POST", headers: HEADERS }).catch(() => {});
fetch("/api/info").then((r) => r.json()).then((i) => ($("modelTag").textContent = i.model)).catch(() => {});
render();
setupGate();
tick();
setInterval(tick, 1000);
