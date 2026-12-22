#!/usr/bin/env bash
# Operate the Tug of Tails server from your Mac (pm2 process `tug-mb` in ~/tug-mb, port 8798).
# The box also runs another app as `tug` (port 8797): this script never touches it.
#   scripts/server.sh deploy     upload code + env + operator key, install, (re)start pm2
#   scripts/server.sh status     pm2 process list + health
#   scripts/server.sh logs       follow the game server logs
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -f "$ROOT/.env.deploy" ]; then set -a; . "$ROOT/.env.deploy"; set +a; fi
HOST="${TUG_SERVER:?set TUG_SERVER=user@host in .env.deploy}"
KEY="${TUG_SSH_KEY:-$HOME/.ssh/tell_deploy_ed25519}"
SSH=(ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes "$HOST")
PRE='export LC_ALL=C.UTF-8 NVM_DIR=$HOME/.nvm; . $NVM_DIR/nvm.sh; mkdir -p ~/tug-mb/app; cd ~/tug-mb/app'
remote() { "${SSH[@]}" "$PRE; $1" 2>&1 | { grep -v "perl: warning" || true; }; } # an empty reply is fine

case "${1:-status}" in
  deploy)
    remote "true" # creates ~/tug-mb/app on the first run
    # build outputs, caches and local work stay on this Mac: the server needs none of them
    rsync -az --delete --exclude node_modules --exclude '.git' --exclude '.env' --exclude '.env.*' --exclude 'keys/' --exclude 'data/' \
      --exclude 'chain/target/' --exclude '.anchor/' --exclude '.tools/' \
      --exclude 'commentary/cache/' --exclude 'commentary/out/' --exclude 'video/' --exclude 'apps/web/dist/' \
      -e "ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes" "$ROOT/" "$HOST:tug-mb/app/"
    # secrets: env (minus local-only paths) + the operator key (devnet only), never in git
    "${SSH[@]}" "mkdir -p ~/tug-mb/app/keys ~/tug-mb/app/data && chmod 700 ~/tug-mb/app/keys"
    grep -v '^OPERATOR_KEYPAIR=\|^PORT=' "$ROOT/.env" | "${SSH[@]}" "cat > ~/tug-mb/app/.env"
    scp -q -i "$KEY" -o IdentitiesOnly=yes "${OPERATOR_KEY:-$HOME/.tug-mb-keys/operator.json}" "$HOST:tug-mb/app/keys/operator.json"
    # first deploy: bring the recorded oracle history along, so sigma and price changes start warm
    if [ -f "$ROOT/data/oracle-history.json" ] && ! "${SSH[@]}" "test -f ~/tug-mb/app/data/oracle-history.json"; then
      scp -q -i "$KEY" -o IdentitiesOnly=yes "$ROOT/data/oracle-history.json" "$HOST:tug-mb/app/data/oracle-history.json"
    fi
    remote "chmod 600 .env keys/operator.json && pnpm install --frozen-lockfile 2>&1 | tail -1 && pm2 startOrReload deploy/pm2.config.cjs --update-env 2>&1 | tail -2 && pm2 save >/dev/null" ;;
  status)
    remote 'pm2 jlist 2>/dev/null | node -e "let s=\"\";process.stdin.on(\"data\",d=>s+=d).on(\"end\",()=>{for(const p of JSON.parse(s))if(p.name===\"tug-mb\")console.log(p.name.padEnd(12),p.pm2_env.status.padEnd(8),\"mem=\"+Math.round((p.monit.memory||0)/1e6)+\"MB\")})"; curl -s -m 5 http://127.0.0.1:8798/api/health | head -c 300; echo' ;;
  logs)
    "${SSH[@]}" "tail -n 60 -f ~/.pm2/logs/tug-mb-out.log ~/.pm2/logs/tug-mb-error.log" ;;
  *) echo "usage: $0 deploy | status | logs"; exit 1 ;;
esac
