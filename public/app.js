// Qwen Chat - le chat sono salvate nel browser (localStorage).
const KEY = "qwen-chat-v1";
const $ = (id) => document.getElementById(id);

// Codice di questo browser: il server apre una finestra PowerShell per ognuno
const CLIENT_ID = localStorage.getItem("qwen-client-id") ||
  (localStorage.setItem("qwen-client-id", (Date.now().toString(36) + Math.random().toString(36).slice(2, 12))),
   localStorage.getItem("qwen-client-id"));
const HEADERS = { "Content-Type": "application/json", "X-Client-Id": CLIENT_ID };

// Indirizzo del PC che fa girare l'AI. Vuoto = stesso sito (quando apri da localhost).
// Sulla pagina pubblica su GitHub va messo l'indirizzo del tunnel del tuo PC.
let BACKEND = (localStorage.getItem("thiago-backend") || "").replace(/\/+$/, "");
const U = (path) => BACKEND + path;
const isLocalHost = () => ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const needsBackend = () => !BACKEND && !isLocalHost();
function setBackend(url) {
  url = (url || "").trim().replace(/\/+$/, "");
  if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
  BACKEND = url;
  localStorage.setItem("thiago-backend", url);
}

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
  $("chatTitle").textContent = chat ? chat.title : "Thiago AI";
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

  // Strutture pronte (palazzo, casa, torre): costruite giuste e belle, senza il modello.
  const build = wantsStudio(text) ? parseStudioBuild(text) : null;
  if (build) { await runStudioDirect(build.code, build.msg); return; }
  // Richiesta semplice (es. "pavimento viola")? La faccio subito e giusta, senza il modello.
  const direct = wantsStudio(text) ? parseStudioFloor(text) : null;
  if (direct) { await runStudioDirect(direct, "Fatto nel tuo gioco. ✅"); return; }

  const isStudio = wantsStudio(text); // modalità gioco: costruisce, NON mostra lo script
  const bubble = addBubble("assistant", isStudio ? "🔨 Sto costruendo nel tuo gioco…" : "");
  bubble.classList.add("typing");
  const box = $("messages");
  stick = true;
  box.scrollTop = box.scrollHeight; // parte dal fondo
  let answer = "";
  setBusy(true);
  controller = new AbortController();
  try {
    const res = await fetch(U("/api/chat"), {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ messages: chat.messages, title: chat.title, mode: currentMode, num: chat.num || 0, studio: wantsStudio(text) }),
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
      if (!isStudio) bubble.innerHTML = format(answer); // in gioco non mostro il codice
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
      if (isStudio) {
        // In gioco: eseguo nel gioco e mostro solo l'esito, mai il codice.
        const code = extractLua(answer);
        if (code) {
          const short = "🔨 Fatto nel tuo gioco. ✅";
          chat.messages.push({ role: "assistant", content: short });
          chat.updated = Date.now(); save();
          bubble.innerHTML = format(short);
          const row = document.createElement("div"); row.className = "studio-row";
          const note = document.createElement("span"); note.className = "studio-note";
          row.append(note); (bubble.closest(".msg") || bubble).after(row);
          await sendToStudio(code, note);
        } else {
          // Nessun codice da eseguire: mostro la risposta normale.
          chat.messages.push({ role: "assistant", content: answer });
          chat.updated = Date.now(); save();
          bubble.innerHTML = format(answer);
        }
      } else {
        chat.messages.push({ role: "assistant", content: answer });
        chat.updated = Date.now();
        save();
      }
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
  if (!m) return "";
  // toglie righe che sono solo una frase tra virgolette (es. "Fatto: ...") che in Luau danno errore
  let code = m[1].split("\n").filter((l) => !/^\s*(["'`]).*\1\s*$/.test(l)).join("\n").trim();
  return fixLua(code);
}

// Corregge gli errori più comuni che il modello 9B fa scrivendo Luau
function fixLua(code) {
  return code
    .replace(/Enum\.Material([A-Z]\w*)/g, "Enum.Material.$1")          // Enum.MaterialNeon -> Enum.Material.Neon
    .replace(/\bworkspace\.BasePlate\b/g, 'workspace:FindFirstChild("Baseplate")')
    .replace(/\bbasepart\b(?=\s*[.:])/g, "baseplate");                 // typo frequente di "baseplate"
}

async function sendToStudio(code, note) {
  if (!code) { note.textContent = "⚠️ Nessuno script da eseguire."; return; }
  note.textContent = "⏳ Invio a Roblox Studio…";
  let id;
  try {
    const r = await (await fetch(U("/api/studio/push"), { method: "POST", headers: HEADERS, body: JSON.stringify({ code }) })).json();
    if (r.error) throw new Error(r.error);
    id = r.id;
    if (!r.connected) note.textContent = "⏳ In attesa di Roblox Studio… (lo applico appena si collega)";
  } catch (e) { note.textContent = "⚠️ " + e.message; return; }
  for (let i = 0; i < 300; i++) { // fino a 3 minuti: se Studio si collega dopo, lo applica comunque
    await new Promise((r) => setTimeout(r, 600));
    try {
      const res = await (await fetch(U("/api/studio/result?id=") + id)).json();
      if (!res.pending) {
        note.textContent = res.ok ? "✅ Fatto nel tuo Studio!" : "⚠️ " + (res.output || "Errore in Studio");
        return;
      }
    } catch {}
  }
  note.textContent = "⌛ Nessuna risposta da Studio.";
}

// Richiesta da fare DIRETTAMENTE nel gioco aperto? (Giochi = sempre; altrimenti se parla di Roblox/gioco)
const STUDIO_RX = /roblox|studio|fall[oa]\s+(te|tu)|mettil[oa]|fai\s+tu|fallo|incoll|nel\s+gioco|sul\s+gioco|al\s+gioco|pavimento|baseplate|mappa|part[ei]?\b/i;
function wantsStudio(text) {
  return currentMode === "giochi" || STUDIO_RX.test(text || "");
}

// ----- Comandi Studio sicuri e SEMPRE corretti (non passano dal modello) -----
const COLORS = {
  viola: [140,60,200], purple: [140,60,200], rosso: [200,40,40], red: [200,40,40],
  blu: [40,80,220], blue: [40,80,220], azzurro: [80,180,240], celeste: [80,180,240],
  verde: [40,180,70], green: [40,180,70], giallo: [240,220,40], yellow: [240,220,40],
  rosa: [240,100,180], pink: [240,100,180], arancione: [240,140,30], arancio: [240,140,30], orange: [240,140,30],
  nero: [20,20,20], black: [20,20,20], bianco: [245,245,245], white: [245,245,245],
  grigio: [130,130,130], gray: [130,130,130], grey: [130,130,130],
  marrone: [120,70,40], brown: [120,70,40], oro: [230,190,60], gold: [230,190,60],
};
function findColor(t) { t = " " + t.toLowerCase() + " "; for (const k in COLORS) if (t.includes(k)) return COLORS[k]; return null; }
// Se la richiesta è "pavimento <colore>" genera Luau corretto al 100%. Altrimenti null (usa il modello).
function parseStudioFloor(text) {
  const t = (text || "").toLowerCase();
  if (!/pavimento|\bfloor\b|terreno|suolo|\bground\b|baseplate|\bbase\b|mappa/.test(t)) return null;
  const c = findColor(t);
  if (!c) return null;
  return `local col = Color3.fromRGB(${c[0]}, ${c[1]}, ${c[2]})
local n = 0
local function paint(p) if p:IsA("BasePart") then p.Color = col p.Material = Enum.Material.SmoothPlastic n = n + 1 end end
local bp = workspace:FindFirstChild("Baseplate")
if bp then paint(bp) end
for _, d in ipairs(workspace:GetDescendants()) do
  local nm = string.lower(d.Name)
  if d ~= bp and d:IsA("BasePart") and (string.find(nm,"floor") or string.find(nm,"pavimento") or string.find(nm,"ground") or string.find(nm,"terreno") or string.find(nm,"suolo") or string.find(nm,"base")) then paint(d) end
end
print("[Thiago AI] pavimento colorato: " .. n .. " parti")`;
}
async function runStudioDirect(code, msg) {
  const chat = current();
  const bubble = addBubble("assistant", msg);
  chat.messages.push({ role: "assistant", content: msg });
  chat.updated = Date.now(); save();
  const row = document.createElement("div"); row.className = "studio-row";
  const note = document.createElement("span"); note.className = "studio-note";
  row.append(note); (bubble.closest(".msg") || bubble).after(row);
  await sendToStudio(code, note);
}

// ----- Costruttori di strutture: Luau sempre corretto e bello, niente modello -----
function buildTower(name, floors, col, W, D, FH) {
  const g = col || [150, 200, 235];
  return `local M = Instance.new("Model"); M.Name = "${name}"; M.Parent = workspace
local FLOORS, FH, W, D = ${floors}, ${FH}, ${W}, ${D}
local glassCol = Color3.fromRGB(${g[0]}, ${g[1]}, ${g[2]})
local frameCol = Color3.fromRGB(58, 62, 70)
local slabCol = Color3.fromRGB(92, 94, 98)
local baseY = 0
local bp = workspace:FindFirstChild("Baseplate")
if bp then baseY = bp.Position.Y + bp.Size.Y / 2 end
local function mk(size, pos, color, mat, trans, refl)
	local p = Instance.new("Part")
	p.Anchored = true; p.Size = size; p.Position = pos; p.Color = color; p.Material = mat
	p.Transparency = trans or 0; p.Reflectance = refl or 0
	p.TopSurface = Enum.SurfaceType.Smooth; p.BottomSurface = Enum.SurfaceType.Smooth
	p.Parent = M
	return p
end
mk(Vector3.new(W + 4, 2, D + 4), Vector3.new(0, baseY + 1, 0), slabCol, Enum.Material.Concrete)
for f = 0, FLOORS - 1 do
	local y = baseY + 2 + f * FH
	mk(Vector3.new(W, 1, D), Vector3.new(0, y + FH, 0), slabCol, Enum.Material.Concrete)
	mk(Vector3.new(W - 6, FH - 3, 1), Vector3.new(0, y + FH / 2 + 0.5, D / 2), glassCol, Enum.Material.Glass, 0.45, 0.25)
	mk(Vector3.new(W - 6, FH - 3, 1), Vector3.new(0, y + FH / 2 + 0.5, -D / 2), glassCol, Enum.Material.Glass, 0.45, 0.25)
	mk(Vector3.new(1, FH - 3, D - 6), Vector3.new(W / 2, y + FH / 2 + 0.5, 0), glassCol, Enum.Material.Glass, 0.45, 0.25)
	mk(Vector3.new(1, FH - 3, D - 6), Vector3.new(-W / 2, y + FH / 2 + 0.5, 0), glassCol, Enum.Material.Glass, 0.45, 0.25)
	mk(Vector3.new(W + 1, 2, D + 1), Vector3.new(0, y + 1, 0), frameCol, Enum.Material.SmoothPlastic)
end
local H = FLOORS * FH + 2
for _, cx in ipairs({ -1, 1 }) do
	for _, cz in ipairs({ -1, 1 }) do
		mk(Vector3.new(2.5, H, 2.5), Vector3.new(cx * W / 2, baseY + 2 + H / 2, cz * D / 2), frameCol, Enum.Material.Concrete)
	end
end
local roofY = baseY + 2 + FLOORS * FH
mk(Vector3.new(W, 1, D), Vector3.new(0, roofY + 1, 0), slabCol, Enum.Material.Concrete)
for _, s in ipairs({ { W, 3, 1, 0, D / 2 }, { W, 3, 1, 0, -D / 2 }, { 1, 3, D, W / 2, 0 }, { 1, 3, D, -W / 2, 0 } }) do
	mk(Vector3.new(s[1], s[2], s[3]), Vector3.new(s[4], roofY + 2.5, s[5]), frameCol, Enum.Material.SmoothPlastic)
end
mk(Vector3.new(14, 10, 1.2), Vector3.new(0, baseY + 2 + 5, D / 2 + 0.2), Color3.fromRGB(30, 33, 38), Enum.Material.SmoothPlastic, 0.1, 0.3)
mk(Vector3.new(14, 7, 12), Vector3.new(-W / 4, roofY + 1 + 3.5, 0), frameCol, Enum.Material.Concrete)
print("[Thiago AI] ${name}: " .. #M:GetDescendants() .. " parti, " .. FLOORS .. " piani")`;
}

function buildCasa(col) {
  const w = col || [228, 208, 172];
  return `local M = Instance.new("Model"); M.Name = "Casa"; M.Parent = workspace
local W, D, H = 32, 26, 14
local wallCol = Color3.fromRGB(${w[0]}, ${w[1]}, ${w[2]})
local roofCol = Color3.fromRGB(122, 46, 40)
local glass = Color3.fromRGB(150, 200, 235)
local baseY = 0
local bp = workspace:FindFirstChild("Baseplate")
if bp then baseY = bp.Position.Y + bp.Size.Y / 2 end
local function mk(cls, size, cf, color, mat, trans, refl)
	local p = Instance.new(cls)
	p.Anchored = true; p.Size = size; p.CFrame = cf; p.Color = color; p.Material = mat
	p.Transparency = trans or 0; p.Reflectance = refl or 0
	p.Parent = M
	return p
end
local fy = baseY
mk("Part", Vector3.new(W + 2, 1, D + 2), CFrame.new(0, fy + 0.5, 0), Color3.fromRGB(110, 110, 115), Enum.Material.Concrete)
local wy = fy + 1 + H / 2
mk("Part", Vector3.new(W, H, 1), CFrame.new(0, wy, -D / 2), wallCol, Enum.Material.Brick)
mk("Part", Vector3.new(1, H, D), CFrame.new(-W / 2, wy, 0), wallCol, Enum.Material.Brick)
mk("Part", Vector3.new(1, H, D), CFrame.new(W / 2, wy, 0), wallCol, Enum.Material.Brick)
local dW = 8
mk("Part", Vector3.new((W - dW) / 2, H, 1), CFrame.new(-(dW / 2 + (W - dW) / 4), wy, D / 2), wallCol, Enum.Material.Brick)
mk("Part", Vector3.new((W - dW) / 2, H, 1), CFrame.new(dW / 2 + (W - dW) / 4, wy, D / 2), wallCol, Enum.Material.Brick)
mk("Part", Vector3.new(dW, H - 9, 1), CFrame.new(0, fy + 1 + 9 + (H - 9) / 2, D / 2), wallCol, Enum.Material.Brick)
mk("Part", Vector3.new(dW - 1, 9, 0.6), CFrame.new(0, fy + 1 + 4.5, D / 2 + 0.2), Color3.fromRGB(82, 52, 32), Enum.Material.Wood, 0, 0.1)
mk("Part", Vector3.new(8, 6, 0.6), CFrame.new(-8, wy + 1, -D / 2 - 0.1), glass, Enum.Material.Glass, 0.4, 0.3)
mk("Part", Vector3.new(8, 6, 0.6), CFrame.new(8, wy + 1, -D / 2 - 0.1), glass, Enum.Material.Glass, 0.4, 0.3)
mk("Part", Vector3.new(0.6, 6, 8), CFrame.new(-W / 2 - 0.1, wy + 1, 0), glass, Enum.Material.Glass, 0.4, 0.3)
mk("Part", Vector3.new(0.6, 6, 8), CFrame.new(W / 2 + 0.1, wy + 1, 0), glass, Enum.Material.Glass, 0.4, 0.3)
local rTop = fy + 1 + H
local rz = D / 2 + 1.5
mk("WedgePart", Vector3.new(W + 3, 9, rz), CFrame.new(0, rTop + 4.5, rz / 2), roofCol, Enum.Material.Slate)
mk("WedgePart", Vector3.new(W + 3, 9, rz), CFrame.new(0, rTop + 4.5, -rz / 2) * CFrame.Angles(0, math.rad(180), 0), roofCol, Enum.Material.Slate)
print("[Thiago AI] Casa: " .. #M:GetDescendants() .. " parti")`;
}

// Helper: incapsula un Model con un costruttore mk(cls,size,pos|cf,color,mat,trans,refl)
function luaModel(name, body) {
  return `local M = Instance.new("Model"); M.Name = "${name}"; M.Parent = workspace
local baseY = 0
local bp = workspace:FindFirstChild("Baseplate")
if bp then baseY = bp.Position.Y + bp.Size.Y / 2 end
local function mk(cls, size, cf, color, mat, trans, refl)
	local p = Instance.new(cls)
	p.Anchored = true; p.Size = size
	if typeof(cf) == "Vector3" then p.Position = cf else p.CFrame = cf end
	p.Color = color; p.Material = mat; p.Transparency = trans or 0; p.Reflectance = refl or 0
	p.Parent = M
	return p
end
${body}
print("[Thiago AI] ${name}: " .. #M:GetDescendants() .. " parti")`;
}

function buildCitta() {
  return luaModel("Citta", `local function col(r, g, b) return Color3.fromRGB(r, g, b) end
-- piazza di sabbia (stile Dubai)
mk("Part", Vector3.new(680, 1, 680), Vector3.new(0, baseY + 0.5, 0), col(210, 198, 170), Enum.Material.Sand)

-- ===== Burj Khalifa (torre a scalare + guglia) =====
local y = baseY + 1
for t = 1, 16 do
	local th = 30
	local tw = math.max(6, 48 * (1 - (t - 1) / 16 * 0.85))
	mk("Part", Vector3.new(tw, th, tw), Vector3.new(0, y + th / 2, 0), col(150, 160, 170), Enum.Material.Concrete)
	mk("Part", Vector3.new(tw + 0.4, th - 2, 0.5), Vector3.new(0, y + th / 2, tw / 2 + 0.2), col(185, 212, 230), Enum.Material.Glass, 0.25, 0.35)
	mk("Part", Vector3.new(tw + 0.4, th - 2, 0.5), Vector3.new(0, y + th / 2, -tw / 2 - 0.2), col(185, 212, 230), Enum.Material.Glass, 0.25, 0.35)
	mk("Part", Vector3.new(0.5, th - 2, tw + 0.4), Vector3.new(tw / 2 + 0.2, y + th / 2, 0), col(185, 212, 230), Enum.Material.Glass, 0.25, 0.35)
	mk("Part", Vector3.new(0.5, th - 2, tw + 0.4), Vector3.new(-tw / 2 - 0.2, y + th / 2, 0), col(185, 212, 230), Enum.Material.Glass, 0.25, 0.35)
	y = y + th
end
for s = 1, 14 do
	local sw = math.max(0.6, 8 - s * 0.55)
	mk("Part", Vector3.new(sw, 9, sw), Vector3.new(0, y + 4.5, 0), col(195, 200, 205), Enum.Material.Metal, 0, 0.3)
	y = y + 9
end

-- ===== grattacieli attorno =====
local glassc = { col(150, 200, 235), col(120, 170, 210), col(190, 205, 215), col(160, 210, 195), col(205, 190, 165) }
local function sky(cx, cz, floors, glass)
	local W, D, FH = 30, 30, 10
	mk("Part", Vector3.new(W, floors * FH, D), Vector3.new(cx, baseY + 1 + floors * FH / 2, cz), col(78, 82, 92), Enum.Material.Concrete)
	for f = 0, floors - 1 do
		local yy = baseY + 1 + f * FH
		mk("Part", Vector3.new(W + 0.5, FH - 3, 0.5), Vector3.new(cx, yy + FH / 2, cz + D / 2 + 0.2), glass, Enum.Material.Glass, 0.3, 0.3)
		mk("Part", Vector3.new(W + 0.5, FH - 3, 0.5), Vector3.new(cx, yy + FH / 2, cz - D / 2 - 0.2), glass, Enum.Material.Glass, 0.3, 0.3)
		mk("Part", Vector3.new(0.5, FH - 3, D + 0.5), Vector3.new(cx + W / 2 + 0.2, yy + FH / 2, cz), glass, Enum.Material.Glass, 0.3, 0.3)
		mk("Part", Vector3.new(0.5, FH - 3, D + 0.5), Vector3.new(cx - W / 2 - 0.2, yy + FH / 2, cz), glass, Enum.Material.Glass, 0.3, 0.3)
	end
end
local spots = { {-140,-140},{140,-140},{-140,140},{140,140},{-150,0},{150,0},{0,-160},{0,160},{-240,-80},{240,80},{-80,240},{80,-240} }
for _, s in ipairs(spots) do sky(s[1], s[2], math.random(7, 20), glassc[math.random(1, #glassc)]) end

-- ===== strade + marciapiedi (croce) =====
for _, x in ipairs({ -95, 95 }) do
	mk("Part", Vector3.new(26, 0.4, 620), Vector3.new(x, baseY + 0.9, 0), col(45, 47, 52), Enum.Material.Asphalt)
	mk("Part", Vector3.new(8, 1.2, 620), Vector3.new(x + 17, baseY + 1.1, 0), col(190, 185, 175), Enum.Material.Concrete)
	mk("Part", Vector3.new(8, 1.2, 620), Vector3.new(x - 17, baseY + 1.1, 0), col(190, 185, 175), Enum.Material.Concrete)
	for i = -14, 14 do mk("Part", Vector3.new(0.8, 0.45, 7), Vector3.new(x, baseY + 1.05, i * 20), col(240, 220, 60), Enum.Material.SmoothPlastic) end
end
for _, z in ipairs({ -95, 95 }) do
	mk("Part", Vector3.new(620, 0.4, 26), Vector3.new(0, baseY + 0.9, z), col(45, 47, 52), Enum.Material.Asphalt)
	mk("Part", Vector3.new(620, 1.2, 8), Vector3.new(0, baseY + 1.1, z + 17), col(190, 185, 175), Enum.Material.Concrete)
	mk("Part", Vector3.new(620, 1.2, 8), Vector3.new(0, baseY + 1.1, z - 17), col(190, 185, 175), Enum.Material.Concrete)
	for i = -14, 14 do mk("Part", Vector3.new(7, 0.45, 0.8), Vector3.new(i * 20, baseY + 1.05, z), col(240, 220, 60), Enum.Material.SmoothPlastic) end
end

-- ===== palme =====
local function palm(x, z)
	local pm = Instance.new("Model"); pm.Name = "Palma"; pm.Parent = M
	for i = 0, 5 do
		local p = Instance.new("Part"); p.Anchored = true; p.Size = Vector3.new(2 - i * 0.15, 4, 2 - i * 0.15)
		p.CFrame = CFrame.new(x, baseY + 3 + i * 3.6, z) * CFrame.Angles(math.rad(i * 2), 0, math.rad(i * 1.5))
		p.Color = col(120, 85, 50); p.Material = Enum.Material.Wood; p.Parent = pm
	end
	local topY = baseY + 3 + 6 * 3.6
	for a = 0, 6 do
		local f = Instance.new("Part"); f.Anchored = true; f.Size = Vector3.new(1, 0.5, 14)
		f.CFrame = CFrame.new(x, topY, z) * CFrame.Angles(math.rad(-22), math.rad(a * 51), 0) * CFrame.new(0, 0, -6)
		f.Color = col(40, 130, 55); f.Material = Enum.Material.Grass; f.Parent = pm
	end
end
for i = 1, 3 do palm(112, (i - 2) * 130); palm(-112, (i - 2) * 130); palm((i - 2) * 130, 112); palm((i - 2) * 130, -112) end

-- ===== pedoni che camminano (premi Play) =====
local shirt = { col(220, 60, 60), col(60, 110, 220), col(240, 210, 70), col(80, 190, 90), col(230, 230, 230), col(150, 80, 200) }
local function pedone(px, pz, dir)
	local pm = Instance.new("Model"); pm.Name = "Pedone"; pm.Parent = M
	local yy = baseY + 1.2 + 1.6
	local body = Instance.new("Part"); body.Anchored = true; body.Size = Vector3.new(1.6, 3.2, 1)
	body.Position = Vector3.new(px, yy, pz); body.Color = shirt[math.random(1, #shirt)]; body.Material = Enum.Material.SmoothPlastic; body.Parent = pm
	local head = Instance.new("Part"); head.Anchored = true; head.Shape = Enum.PartType.Ball; head.Size = Vector3.new(1.3, 1.3, 1.3)
	head.Position = Vector3.new(px, yy + 2.4, pz); head.Color = col(240, 205, 170); head.Material = Enum.Material.SmoothPlastic; head.Parent = pm
	pm.PrimaryPart = body
	local sc = Instance.new("Script")
	sc.Source = string.format([[
local m = script.Parent
local base = m:GetPivot().Position
local dir = %d
local half = 75
local t = math.random() * 6
while true do
	t = t + 0.14
	local off = math.sin(t) * half
	local fwd = math.cos(t)
	local pos, yaw
	if dir == 0 then
		pos = Vector3.new(base.X, base.Y, base.Z + off)
		yaw = fwd >= 0 and 0 or math.pi
	else
		pos = Vector3.new(base.X + off, base.Y, base.Z)
		yaw = fwd >= 0 and math.rad(90) or math.rad(-90)
	end
	m:PivotTo(CFrame.new(pos) * CFrame.Angles(0, yaw, 0))
	task.wait(0.03)
end
]], dir)
	sc.Parent = pm
end
for i = 1, 3 do pedone(112, (i - 2) * 90, 0); pedone(-112, (i - 2) * 90, 0); pedone((i - 2) * 90, 112, 1); pedone((i - 2) * 90, -112, 1) end

-- ===== macchine che corrono (premi Play) =====
local carcol = { col(210, 50, 50), col(40, 90, 210), col(235, 235, 235), col(30, 30, 35), col(240, 200, 60) }
local function auto(ax, az, dir)
	local cm = Instance.new("Model"); cm.Name = "Auto"; cm.Parent = M
	local c = carcol[math.random(1, #carcol)]
	local yy = baseY + 1.2 + 1.7
	local function cp(size, pos, cc, mat, tr, rf)
		local p = Instance.new("Part"); p.Anchored = true; p.Size = size; p.Position = pos; p.Color = cc; p.Material = mat
		p.Transparency = tr or 0; p.Reflectance = rf or 0; p.Parent = cm; return p
	end
	local body = cp(Vector3.new(7, 2.2, 15), Vector3.new(ax, yy, az), c, Enum.Material.SmoothPlastic, 0, 0.1)
	cp(Vector3.new(6, 2.6, 7), Vector3.new(ax, yy + 2.4, az - 0.5), c, Enum.Material.SmoothPlastic, 0, 0.1)
	cp(Vector3.new(5.4, 2.2, 6), Vector3.new(ax, yy + 2.5, az - 0.5), col(150, 200, 235), Enum.Material.Glass, 0.3, 0.3)
	cp(Vector3.new(1.4, 1, 0.5), Vector3.new(ax + 2, yy, az + 7.6), col(255, 245, 200), Enum.Material.Neon)
	cp(Vector3.new(1.4, 1, 0.5), Vector3.new(ax - 2, yy, az + 7.6), col(255, 245, 200), Enum.Material.Neon)
	local function wheel(wx, wz) local w = cp(Vector3.new(2, 3, 3), Vector3.new(wx, baseY + 1.2 + 1.5, wz), col(25, 25, 28), Enum.Material.SmoothPlastic); w.Shape = Enum.PartType.Cylinder end
	wheel(ax + 3.6, az + 5); wheel(ax - 3.6, az + 5); wheel(ax + 3.6, az - 5); wheel(ax - 3.6, az - 5)
	cm.PrimaryPart = body
	local sc = Instance.new("Script")
	sc.Source = string.format([[
local m = script.Parent
local base = m:GetPivot().Position
local dir = %d
local p = (dir == 0) and base.Z or base.X
local fixed = (dir == 0) and base.X or base.Z
local yy = base.Y
while true do
	p = p + 1.3
	if p > 300 then p = -300 end
	local cf
	if dir == 0 then cf = CFrame.new(fixed, yy, p) else cf = CFrame.new(p, yy, fixed) * CFrame.Angles(0, math.rad(90), 0) end
	m:PivotTo(cf)
	task.wait(0.03)
end
]], dir)
	sc.Parent = cm
end
auto(95, -120, 0); auto(95, 70, 0); auto(-95, 10, 0); auto(-95, -210, 0)
auto(-120, 95, 1); auto(70, -95, 1)`);
}

function buildStrada() {
  return luaModel("Strada", `local L, W = 220, 24
mk("Part", Vector3.new(W, 0.4, L), Vector3.new(0, baseY + 0.2, 0), Color3.fromRGB(45, 47, 52), Enum.Material.Asphalt)
for i = -10, 10 do mk("Part", Vector3.new(0.8, 0.45, 6), Vector3.new(0, baseY + 0.25, i * 10), Color3.fromRGB(240, 220, 60), Enum.Material.SmoothPlastic) end
mk("Part", Vector3.new(0.6, 0.5, L), Vector3.new(W / 2 - 0.5, baseY + 0.3, 0), Color3.fromRGB(235, 235, 235), Enum.Material.SmoothPlastic)
mk("Part", Vector3.new(0.6, 0.5, L), Vector3.new(-W / 2 + 0.5, baseY + 0.3, 0), Color3.fromRGB(235, 235, 235), Enum.Material.SmoothPlastic)`);
}

function buildMuro(col) {
  const c = col || [150, 150, 155];
  return luaModel("Muro", `local wc = Color3.fromRGB(${c[0]}, ${c[1]}, ${c[2]})
mk("Part", Vector3.new(80, 20, 3), Vector3.new(0, baseY + 10, 0), wc, Enum.Material.Brick)
mk("Part", Vector3.new(82, 2, 4), Vector3.new(0, baseY + 21, 0), wc, Enum.Material.Concrete)
for i = -3, 3 do mk("Part", Vector3.new(4, 4, 4), Vector3.new(i * 12, baseY + 23, 0), wc, Enum.Material.Brick) end`);
}

function buildScale(col) {
  const c = col || [150, 150, 155];
  return luaModel("Scale", `local w, sh, sd = 14, 1.6, 2.2
for i = 0, 13 do mk("Part", Vector3.new(w, sh, sd), Vector3.new(0, baseY + sh / 2 + i * sh, i * sd), Color3.fromRGB(${c[0]}, ${c[1]}, ${c[2]}), Enum.Material.Concrete) end`);
}

function buildAlbero() {
  return luaModel("Albero", `mk("Part", Vector3.new(2.6, 16, 2.6), Vector3.new(0, baseY + 8, 0), Color3.fromRGB(95, 60, 35), Enum.Material.Wood)
local leaf = Color3.fromRGB(45, 135, 55)
local function ball(s, p) local b = mk("Part", Vector3.new(s, s, s), p, leaf, Enum.Material.Grass); b.Shape = Enum.PartType.Ball end
ball(13, Vector3.new(0, baseY + 18, 0))
ball(10, Vector3.new(5, baseY + 15, 2))
ball(10, Vector3.new(-5, baseY + 16, -2))
ball(9, Vector3.new(2, baseY + 21, -3))
ball(8, Vector3.new(-3, baseY + 21, 3))`);
}

function buildLampione() {
  return luaModel("Lampione", `mk("Part", Vector3.new(1, 18, 1), Vector3.new(0, baseY + 9, 0), Color3.fromRGB(40, 42, 46), Enum.Material.Metal)
mk("Part", Vector3.new(6, 1, 1), Vector3.new(2.5, baseY + 18, 0), Color3.fromRGB(40, 42, 46), Enum.Material.Metal)
local lamp = mk("Part", Vector3.new(2, 1.5, 2), Vector3.new(5, baseY + 17.5, 0), Color3.fromRGB(255, 240, 180), Enum.Material.Neon)
local pl = Instance.new("PointLight"); pl.Color = Color3.fromRGB(255, 240, 180); pl.Range = 32; pl.Brightness = 3; pl.Parent = lamp`);
}

function buildPiscina() {
  return luaModel("Piscina", `mk("Part", Vector3.new(44, 4, 34), Vector3.new(0, baseY + 2, 0), Color3.fromRGB(225, 225, 230), Enum.Material.Concrete)
mk("Part", Vector3.new(36, 3.5, 26), Vector3.new(0, baseY + 2.4, 0), Color3.fromRGB(45, 150, 220), Enum.Material.Glass, 0.3, 0.25)`);
}

function buildAuto(col) {
  const c = col || [200, 40, 40];
  return luaModel("Macchina", `local body = Color3.fromRGB(${c[0]}, ${c[1]}, ${c[2]})
mk("Part", Vector3.new(9, 2.4, 20), Vector3.new(0, baseY + 3, 0), body, Enum.Material.SmoothPlastic, 0, 0.12)
mk("Part", Vector3.new(7.6, 3, 9), Vector3.new(0, baseY + 5.6, -1), body, Enum.Material.SmoothPlastic, 0, 0.12)
mk("Part", Vector3.new(7, 2.4, 8), Vector3.new(0, baseY + 5.7, -1), Color3.fromRGB(150, 200, 235), Enum.Material.Glass, 0.3, 0.3)
mk("Part", Vector3.new(1.4, 1, 0.5), Vector3.new(2.6, baseY + 3, 10), Color3.fromRGB(255, 245, 200), Enum.Material.Neon)
mk("Part", Vector3.new(1.4, 1, 0.5), Vector3.new(-2.6, baseY + 3, 10), Color3.fromRGB(255, 245, 200), Enum.Material.Neon)
mk("Part", Vector3.new(1.4, 1, 0.5), Vector3.new(2.6, baseY + 3, -10), Color3.fromRGB(220, 40, 40), Enum.Material.Neon)
mk("Part", Vector3.new(1.4, 1, 0.5), Vector3.new(-2.6, baseY + 3, -10), Color3.fromRGB(220, 40, 40), Enum.Material.Neon)
local function wheel(x, z) local w = mk("Part", Vector3.new(2, 3.4, 3.4), Vector3.new(x, baseY + 1.7, z), Color3.fromRGB(25, 25, 28), Enum.Material.SmoothPlastic); w.Shape = Enum.PartType.Cylinder end
wheel(4.8, 6); wheel(-4.8, 6); wheel(4.8, -6); wheel(-4.8, -6)`);
}

function buildMoto(col) {
  const c = col || [30, 90, 200];
  return luaModel("Moto", `local body = Color3.fromRGB(${c[0]}, ${c[1]}, ${c[2]})
local function wheel(z) local w = mk("Part", Vector3.new(2, 6.5, 6.5), Vector3.new(0, baseY + 3.3, z), Color3.fromRGB(25, 25, 28), Enum.Material.SmoothPlastic); w.Shape = Enum.PartType.Cylinder end
wheel(7.5); wheel(-7.5)
mk("Part", Vector3.new(2.6, 2.2, 14), Vector3.new(0, baseY + 5.2, 0), body, Enum.Material.Metal, 0, 0.2)
mk("Part", Vector3.new(3, 1.6, 6), Vector3.new(0, baseY + 6.4, -2.5), Color3.fromRGB(28, 28, 30), Enum.Material.SmoothPlastic)
mk("Part", Vector3.new(6, 0.6, 0.6), Vector3.new(0, baseY + 7.2, 6), Color3.fromRGB(28, 28, 30), Enum.Material.Metal)
local f = mk("Part", Vector3.new(1.6, 1.3, 1), Vector3.new(0, baseY + 6, 7.8), Color3.fromRGB(255, 245, 200), Enum.Material.Neon)
local pl = Instance.new("PointLight"); pl.Color = Color3.fromRGB(255, 245, 200); pl.Range = 20; pl.Brightness = 2; pl.Parent = f`);
}

function parseStudioBuild(text) {
  const t = (text || "").toLowerCase();
  const fm = t.match(/(\d+)\s*(piani|piano|floors?|stor)/);
  const floors = fm ? Math.max(1, Math.min(40, parseInt(fm[1], 10))) : null;
  const col = findColor(t);
  if (/citt[aà]|\bcity\b|metropoli|dubai|burj/.test(t))
    return { code: buildCitta(), msg: "Città costruita nel tuo gioco. 🏙️ (premi ▶ Play per veder camminare la gente e correre le macchine)" };
  if (/palazz|grattaciel|edificio|building|skyscraper/.test(t))
    return { code: buildTower("Palazzo", floors || 8, col, 48, 36, 14), msg: "Palazzo creato nel tuo gioco. 🏢" };
  if (/\btorre\b|\btower\b/.test(t))
    return { code: buildTower("Torre", floors || 14, col, 30, 30, 12), msg: "Torre creata nel tuo gioco. 🗼" };
  if (/\bcasa\b|\bvilla\b|\bhouse\b|cottage|villetta/.test(t))
    return { code: buildCasa(col), msg: "Casa creata nel tuo gioco. 🏠" };
  if (/\bmoto\b|motocicl|\bscooter\b|\bbike\b/.test(t))
    return { code: buildMoto(col), msg: "Moto creata nel tuo gioco. 🏍️" };
  if (/macchin|\bauto\b|\bcar\b|automobile/.test(t))
    return { code: buildAuto(col), msg: "Macchina creata nel tuo gioco. 🚗" };
  if (/piscina|\bpool\b/.test(t))
    return { code: buildPiscina(), msg: "Piscina creata nel tuo gioco. 🏊" };
  if (/strad|\broad\b|\bstreet\b/.test(t))
    return { code: buildStrada(), msg: "Strada creata nel tuo gioco. 🛣️" };
  if (/\bmuro\b|\bmura\b|\bwall\b|recinto/.test(t))
    return { code: buildMuro(col), msg: "Muro creato nel tuo gioco. 🧱" };
  if (/scal[ae]|\bstairs\b|gradin/.test(t))
    return { code: buildScale(col), msg: "Scale create nel tuo gioco. 🪜" };
  if (/alber|\btree\b|pianta/.test(t))
    return { code: buildAlbero(), msg: "Albero creato nel tuo gioco. 🌳" };
  if (/lampion|lampad|\blamp\b|streetlight/.test(t))
    return { code: buildLampione(), msg: "Lampione creato nel tuo gioco. 💡" };
  return null;
}

function addStudioAction(bubble, code, text) {
  const auto = wantsStudio(text);
  if (!code || (!auto && currentMode !== "programmatore")) return;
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
  if (auto) sendToStudio(code, note); // lo mette SUBITO nel gioco, senza toccare niente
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
  setupPc();
  if (needsBackend()) showPc(true);
  $("input").focus();
}

// ---------- Collega il PC (indirizzo del server tramite tunnel) ----------
function showPc(on) {
  $("pcBanner").classList.toggle("hidden", !on);
  if (on) { $("pcInput").value = BACKEND; $("pcInput").focus(); }
}
function setupPc() {
  $("pcBtn").onclick = () => showPc($("pcBanner").classList.contains("hidden"));
  $("pcSave").onclick = () => {
    setBackend($("pcInput").value);
    showPc(false);
    fetch(U("/api/hello"), { method: "POST", headers: HEADERS }).catch(() => {});
    tick();
  };
  $("pcInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("pcSave").click(); } });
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
  if (needsBackend()) {
    $("netDot").classList.remove("on"); $("netDot").classList.add("off");
    $("netTxt").textContent = "Collega il PC";
    $("statStudio").classList.add("hidden");
    return;
  }
  let online = false;
  try { online = (await (await fetch(U("/api/health"))).json()).online; } catch {}
  $("netDot").classList.toggle("on", online);
  $("netDot").classList.toggle("off", !online);
  $("netTxt").textContent = online ? "Online" : "Offline";
  // Roblox Studio collegato?
  try {
    const c = (await (await fetch(U("/api/studio/status"))).json()).connected;
    $("statStudio").classList.toggle("hidden", !c);
  } catch {}
  // Manda lo stato al server: la finestra PowerShell lo usa per l'intestazione e le chat
  const chats = state.chats.filter((c) => !c.archived && c.num).map((c) => ({ num: c.num, title: c.title }));
  const activeNum = current() && !current().archived ? current().num : null;
  fetch(U("/api/state"), { method: "POST", headers: HEADERS, body: JSON.stringify({ username, chats, activeNum }) }).catch(() => {});
}

fetch(U("/api/hello"), { method: "POST", headers: HEADERS }).catch(() => {});
fetch(U("/api/info")).then((r) => r.json()).then((i) => ($("modelTag").textContent = i.model)).catch(() => {});
render();
setupGate();
tick();
setInterval(tick, 1000);
