# Qwen Chat

Sito di chat in locale con Qwen (via [Ollama](https://ollama.com)).

- **＋ Nuova chat** per aprire una conversazione nuova
- **⋯** accanto a ogni chat: **Rinomina**, **Archivia** / **Ripristina**, **Elimina**
- Doppio clic sul nome di una chat per rinominarla
- Le chat sono salvate nel browser di chi le usa
- Per entrare serve la password **5413**, poi si sceglie un **username** (compare in basso nella barra laterale)
- In alto: **chat aperte** e stato **Online/Offline**, aggiornati ogni secondo
- Ogni chat aperta ha un **numero da 1 a 10**
- Per ogni persona che apre il sito si apre sul PC che fa da server una finestra PowerShell con: intestazione in diretta (chat aperte, online, username) e le chat numerate. **Digita il numero** (0 = chat 10) per vedere quella chat in diretta. Per disattivare le finestre: `QWEN_MONITOR=0`

## Collegamento a Roblox Studio ("fallo te")

In modalità **Giochi & 3D** o **Programmatore**, sotto ogni risposta con uno script compare
il pulsante **▶ Fai nel mio Studio**. Se invece scrivi "**fallo te**", lo script parte da solo.
Lo script viene eseguito nel gioco **aperto** in Roblox Studio (è annullabile con Ctrl+Z).

Funziona solo dal PC che fa da server (non dagli amici). Installazione una volta sola:
1. Copia `studio-plugin.lua` in `%LOCALAPPDATA%\Roblox\Plugins\QwenStudio.lua` (crea la cartella `Plugins` se manca).
2. Apri/riavvia Roblox Studio: in alto comparirà il pulsante **Qwen**.
3. In Studio: *Home > Game Settings > Security > Allow HTTP Requests* (attiva).
4. Premi il pulsante **Qwen** per collegarti. In alto nel sito comparirà "● Studio".

## Requisiti

- [Ollama](https://ollama.com) acceso
- Python 3
- Un modello Qwen, ad esempio:

```
ollama pull qwen3.5:9b
```

## Avvio

Doppio clic su `avvia.bat`, oppure:

```
python server.py
```

Poi apri http://localhost:8080. Dagli altri dispositivi della stessa rete Wi-Fi usa l'indirizzo che il server scrive all'avvio (es. `http://192.168.1.x:8080`).

Variabili opzionali: `PORT` (default 8080), `QWEN_MODEL` (default `qwen3.5:9b`), `OLLAMA_URL` (default `http://localhost:11434`).
