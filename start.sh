#!/data/data/com.termux/files/usr/bin/bash
# Uso: ./start.sh [start|stop|restart|status|logs|install|update]
# Depois de rodar "./start.sh install" uma vez, use de qualquer pasta: Lucitaaabot [start|stop|restart|status|logs|update]
cd "$(dirname "$0")" || exit 1
SESSION="lucitabot"
LOG="$PWD/bot.log"

alive(){ tmux has-session -t "$SESSION" 2>/dev/null; }

# loop de auto-reinício (roda dentro do tmux)
loop(){
  local wait=5 s code
  while true; do
    s=$(date +%s)
    node bot.js >>"$LOG" 2>&1
    code=$?
    if [ "$code" -eq 78 ]; then
      echo "[start.sh] erro de configuração (código 78). Não vou reiniciar. Corrija e rode ./start.sh start" >>"$LOG"
      break
    fi
    # caiu rápido = espera cada vez mais (5s, 10s, 20s... até 120s); rodou bem = volta a 5s
    if [ $(( $(date +%s) - s )) -ge 30 ]; then wait=5; else wait=$(( wait * 2 > 120 ? 120 : wait * 2 )); fi
    echo "[start.sh] bot caiu (código $code), reiniciando em ${wait}s..." >>"$LOG"
    sleep "$wait"
  done
}

start(){
  if alive; then echo "já está rodando (tmux: $SESSION)"; return 0; fi
  [ -f bot.js ] || { echo "faltou o bot.js nesta pasta ($PWD)"; return 1; }
  [ -f .env ] || { echo "faltou o .env (copie de .env.example e preencha)"; return 1; }
  if [ ! -d node_modules ] || [ ! -f node_modules/.package-lock.json ] || [ package.json -nt node_modules/.package-lock.json ]; then
    echo "instalando/atualizando dependências..."
    npm install --no-audit --no-fund || return 1
  fi
  [ -f "$LOG" ] && [ "$(stat -c %s "$LOG" 2>/dev/null || echo 0)" -gt 5000000 ] && mv -f "$LOG" "$LOG.old"
  command -v termux-wake-lock >/dev/null 2>&1 && timeout 2 termux-wake-lock >/dev/null 2>&1
  tmux new-session -d -s "$SESSION" "'$PWD/start.sh' _loop"
  sleep 4
  if alive; then echo "bot iniciado. Logs: ./start.sh logs"; else echo "parou logo ao iniciar, veja os logs:"; tail -n 15 "$LOG"; fi
}
install(){   # cria o comando Lucitaaabot no Termux (e lucitaaabot, em minúsculas)
  local bin="${PREFIX:-/data/data/com.termux/files/usr}/bin" me; me="$PWD/start.sh"
  chmod +x "$me"
  printf '#!/data/data/com.termux/files/usr/bin/bash\nexec "%s" "${@:-start}"\n' "$me" > "$bin/Lucitaaabot" && chmod +x "$bin/Lucitaaabot" \
    && ln -sf "$bin/Lucitaaabot" "$bin/lucitaaabot" \
    && echo "pronto! agora é só digitar: Lucitaaabot   (também: Lucitaaabot stop | restart | status | logs | update)" \
    || echo "não consegui criar o comando em $bin"
}
stop(){ alive && tmux kill-session -t "$SESSION" && echo "parado" || echo "não estava rodando"; }

update(){
  command -v git >/dev/null 2>&1 || { echo "git não está instalado no Termux"; return 1; }
  git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "esta pasta não é um clone Git; atualização automática indisponível"; return 1; }
  local branch remote dirty backup_root backup_dir
  branch=$(git branch --show-current)
  [ "$branch" = "main" ] || { echo "atualização bloqueada: esta cópia está na branch '$branch', não em main"; return 1; }
  remote=$(git remote get-url origin 2>/dev/null)
  case "$remote" in
    *LucyLeak/Bot-Lucita*) ;;
    *) echo "remote origin não corresponde a LucyLeak/Bot-Lucita"; return 1 ;;
  esac
  git ls-files --error-unmatch .env >/dev/null 2>&1 && { echo ".env está versionado; atualização bloqueada para proteger credenciais"; return 1; }
  dirty=$(git status --porcelain --untracked-files=no)
  [ -z "$dirty" ] || { echo "há alterações locais em arquivos versionados; faça backup/commit antes de atualizar"; return 1; }

  backup_root="${HOME:-$PWD}/.lucitabot-backups"
  backup_dir="$backup_root/$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$backup_dir" || return 1
  [ -f .env ] && cp -p .env "$backup_dir/.env"
  echo "backup de .env: $backup_dir"

  stop
  git fetch origin main || { echo "fetch falhou; tentando iniciar a versão atual"; start; return 1; }
  git merge --ff-only origin/main || { echo "merge fast-forward falhou; tentando iniciar a versão atual"; start; return 1; }
  npm install --no-audit --no-fund || { echo "dependências não foram instaladas; bot permanece parado para evitar inicialização incompleta"; return 1; }
  echo "atualização concluída; iniciando o bot..."
  start
}

case "${1:-start}" in
  start)   start ;;
  stop)    stop ;;
  restart) stop; sleep 1; start ;;
  status)  alive && echo "🟢 rodando" || echo "🔴 parado"; tail -n 8 "$LOG" 2>/dev/null ;;
  logs)    tail -n 50 -f "$LOG" ;;
  install) install ;;
  update)  update ;;
  _loop)   loop ;;
  *)       echo "uso: $0 [start|stop|restart|status|logs|install|update]" ;;
esac
