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
  save();
  render();
  $("input").focus();
}

// ---------- Rendering ----------
function render() {
  renderSidebar();
  renderMessages();
}

function renderSidebar() {
  const active = state.chats.filter((c) => !c.archived).sort((a, b) => b.updated - a.updated);
  const archived = state.chats.filter((c) => c.archived).sort((a, b) => b.updated - a.updated);
  fillList($("chatList"), active, "Nessuna chat. Premi ＋ per iniziare.");
  fillList($("archiveList"), archived, "Nessuna chat archiviata.");
  $("archCount").textContent = archived.length ? `(${archived.length})` : "";
}

function fillList(el, chats, emptyText) {
  el.innerHTML = "";
  if (!chats.length) {
    el.innerHTML = `<div class="empty">${emptyText}</div>`;
    return;
  }
  for (const c of chats) {
    const item = document.createElement("div");
    item.className = "chat-item" + (c.id === state.currentId ? " active" : "");
    item.dataset.id = c.id;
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
  box.scrollTop = box.scrollHeight; // parte dal fondo
  let answer = "";
  setBusy(true);
  controller = new AbortController();
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ messages: chat.messages, title: chat.title, mode: currentMode }),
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
      // Scorri in basso solo se l'utente è già vicino al fondo:
      // così può salire a leggere uno script senza essere riportato giù.
      const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
      bubble.innerHTML = format(answer);
      if (nearBottom) box.scrollTop = box.scrollHeight;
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

fetch("/api/hello", { method: "POST", headers: HEADERS }).catch(() => {});
fetch("/api/info").then((r) => r.json()).then((i) => ($("modelTag").textContent = i.model)).catch(() => {});
render();
