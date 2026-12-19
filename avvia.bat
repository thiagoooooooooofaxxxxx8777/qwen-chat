@echo off
title Thiago AI - server
cd /d "%~dp0"
echo ============================================
echo   THIAGO AI - avvio
echo ============================================
echo.
echo  Sul TUO PC apri:            http://localhost:8080
echo  Pagina pubblica (sempre):   https://thiagoooooooooofaxxxxx8777.github.io/qwen-chat/
echo.
echo  Per usare la pagina pubblica da fuori casa / dal telefono:
echo  guarda la finestra "indirizzo da condividere" che si apre ora,
echo  copia il link https://....trycloudflare.com e incollalo nel
echo  sito col pulsante a forma di ingranaggio.
echo.

rem apre il sito sul tuo PC (funziona subito, senza tunnel)
start "" http://localhost:8080

rem apre il tunnel in una finestra a parte: li' dentro c'e' il link da condividere
start "Thiago AI - indirizzo da condividere" cmd /k %LOCALAPPDATA%\cloudflared\cloudflared.exe tunnel --url http://localhost:8080 --no-autoupdate

rem avvia il server (questa finestra deve restare aperta)
python server.py
pause
