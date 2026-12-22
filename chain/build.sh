#!/usr/bin/env bash
# Build tug-arena. Devnet only accepts new deployments as SBPF v3, which needs platform-tools v1.58+;
# the IDL comes from Anchor 1.0.2.
set -euo pipefail
cd "$(dirname "$0")"
ANCHOR="${ANCHOR:-$HOME/.avm/bin/anchor-1.0.2}"
"$ANCHOR" idl build -p tug-arena -o target/idl/tug_arena.json
cargo build-sbf --tools-version v1.58 --arch v3 --manifest-path programs/tug-arena/Cargo.toml --sbf-out-dir target/deploy
printf 'built: %s bytes, sbpf e_flags=%s\n' "$(stat -f%z target/deploy/tug_arena.so 2>/dev/null || stat -c%s target/deploy/tug_arena.so)" "$(xxd -s 0x30 -l 1 -p target/deploy/tug_arena.so)"
