#!/usr/bin/env bash
# Operate the Tug of Tails server from your Mac.
#   scripts/server.sh deploy     build the web app, upload code + env + referee key, install, (re)start pm2
#   scripts/server.sh status     pm2 process list + health
#   scripts/server.sh logs       follow the game server logs
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -f "$ROOT/.env.deploy" ]; then set -a; . "$ROOT/.env.deploy"; set +a; fi
HOST="${TUG_SERVER:?set TUG_SERVER=user@host in .env.deploy}"
KEY="${TUG_SSH_KEY:-$HOME/.ssh/tell_deploy_ed25519}"
SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes "$HOST")
PRE='export LC_ALL=C.UTF-8 NVM_DIR=$HOME/.nvm; . $NVM_DIR/nvm.sh; mkdir -p ~/tug/app; cd ~/tug/app'
remote() { "${SSH[@]}" "$PRE; $1" 2>&1 | { grep -v "perl: warning" || true; }; } # an empty reply is fine

case "${1:-status}" in
  deploy)
    (cd "$ROOT" && pnpm --filter @tug/web build >/dev/null) || { echo "web build failed"; exit 1; }
    remote "true" # creates ~/tug/app on the first run
    # the commentary tools' caches (over a GB) and the demo video project stay on this Mac: the server needs neither
    rsync -az --delete --exclude node_modules --exclude '.git' --exclude '.env' --exclude '.env.*' --exclude 'keys/' --exclude 'data/' \
      --exclude 'programs/escrow/target/' --exclude '.tools/' \
      --exclude 'commentary/cache/' --exclude 'commentary/out/' --exclude 'video/' \
      -e "ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes" "$ROOT/" "$HOST:tug/app/"
    # secrets: env + referee key (devnet only), never in git
    "${SSH[@]}" "mkdir -p ~/tug/app/keys && chmod 700 ~/tug/app/keys"
    scp -q -i "$KEY" -o IdentitiesOnly=yes "$ROOT/.env" "$HOST:tug/app/.env"
    scp -q -i "$KEY" -o IdentitiesOnly=yes "$ROOT/keys/referee.json" "$HOST:tug/app/keys/referee.json"
    remote "chmod 600 .env keys/referee.json && pnpm install --frozen-lockfile 2>&1 | tail -1 && pm2 startOrReload deploy/pm2.config.cjs --update-env 2>&1 | tail -2 && pm2 save >/dev/null" ;;
  status)
    remote 'pm2 jlist 2>/dev/null | node -e "let s=\"\";process.stdin.on(\"data\",d=>s+=d).on(\"end\",()=>{for(const p of JSON.parse(s))if(p.name.startsWith(\"tug\"))console.log(p.name.padEnd(12),p.pm2_env.status.padEnd(8),\"mem=\"+Math.round((p.monit.memory||0)/1e6)+\"MB\")})"; curl -s -m 5 http://127.0.0.1:8797/api/health | head -c 300; echo' ;;
  logs)
    "${SSH[@]}" "tail -n 60 -f ~/.pm2/logs/tug-out.log ~/.pm2/logs/tug-error.log" ;;
  *) echo "usage: $0 deploy | status | logs"; exit 1 ;;
esac
