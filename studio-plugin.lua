--[[
  Qwen -> Roblox Studio
  Plugin che collega Qwen Chat al tuo Roblox Studio.
  Quando su Qwen (modalità Giochi/Programmatore) premi "Fai nel mio Studio" oppure
  scrivi "fallo te", questo plugin riceve lo script Luau e lo esegue nel gioco APERTO.

  INSTALLAZIONE (una volta sola):
   1. Copia questo file in:  %LOCALAPPDATA%\Roblox\Plugins\QwenStudio.lua
      (se la cartella "Plugins" non c'è, creala)
   2. Apri Roblox Studio (o riavvialo). Comparirà in alto il pulsante "Qwen".
   3. In Studio: Home > Game Settings > Security > attiva "Allow HTTP Requests".
   4. Premi il pulsante "Qwen" per collegarti (diventa verde = collegato).

  Il plugin parla solo con http://localhost:PORT, cioè il server sul tuo stesso PC.
]]

local PORT = 8080
local BASE = "http://localhost:" .. PORT

local HttpService = game:GetService("HttpService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")

-- Prova ad abilitare le richieste HTTP (se non riesce, va fatto a mano in Game Settings)
pcall(function() HttpService.HttpEnabled = true end)

local toolbar = plugin:CreateToolbar("Qwen")
local button = toolbar:CreateButton("Qwen", "Collega/scollega Qwen al gioco aperto", "rbxasset://textures/ui/common/robux.png")
button.ClickableWhenViewportHidden = true

local running = false

-- Trasforma il testo in funzione: prima loadstring, se Studio lo blocca usa un ModuleScript
local function compile(code)
    local ok, fn, err = pcall(function() return loadstring(code) end)
    if ok and type(fn) == "function" then return fn end
    local m = Instance.new("ModuleScript")
    m.Name = "ThiagoAI_Run"
    m.Source = "return function()\n" .. code .. "\nend"
    local ok2, f = pcall(require, m)
    m:Destroy()
    if ok2 and type(f) == "function" then return f end
    return nil, tostring(err or f)
end

local function runCode(code)
    local fn, err = compile(code)
    if not fn then
        return false, "Errore di compilazione: " .. tostring(err)
    end
    local ok, result
    local finished = ChangeHistoryService:TryBeginRecording("Qwen")
    ok, result = pcall(fn)
    if finished then
        ChangeHistoryService:FinishRecording(finished, Enum.FinishRecordingOperation.Commit)
    end
    if ok then
        return true, "Fatto."
    else
        return false, "Errore durante l'esecuzione: " .. tostring(result)
    end
end

local function report(id, ok, output)
    pcall(function()
        HttpService:PostAsync(
            BASE .. "/api/studio/result",
            HttpService:JSONEncode({ id = id, ok = ok, output = output }),
            Enum.HttpContentType.ApplicationJson
        )
    end)
end

local function loop()
    while running do
        local ok, body = pcall(function()
            return HttpService:GetAsync(BASE .. "/api/studio/pull")
        end)
        if ok and body and body ~= "{}" then
            local parsed
            local decoded = pcall(function() parsed = HttpService:JSONDecode(body) end)
            if decoded and parsed and parsed.code then
                print("[Qwen] Eseguo uno script ricevuto da Qwen…")
                local good, msg = runCode(parsed.code)
                if good then
                    print("[Qwen] " .. msg)
                else
                    warn("[Qwen] " .. msg)
                end
                report(parsed.id, good, msg)
            end
        end
        task.wait(1)
    end
end

local function setRunning(on)
    running = on
    button:SetActive(running)
    if running then
        print("[Qwen] Collegato. In attesa di comandi da Thiago AI…")
        task.spawn(loop)
    else
        print("[Qwen] Scollegato.")
    end
end

button.Click:Connect(function()
    setRunning(not running)
end)

-- Si collega DA SOLO appena Studio carica il plugin (non devi premere niente).
setRunning(true)
