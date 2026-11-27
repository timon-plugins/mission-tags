#!/bin/sh
# Separate Timon instance to develop and test this plugin. NOT shipped.
#
# It never touches the main instance: everything lives under its own
# TIMON_HOME and listens on its own port. Paths are resolved at run time from
# the `timon` CLI on PATH; nothing machine-specific is written in this file.
#
#   scripts/dev-instance.sh init     create the data folder and its timon.config.json
#   scripts/dev-instance.sh env      print the variables to export in a terminal
#   scripts/dev-instance.sh start    run the dev daemon in the foreground (Ctrl-C stops it);
#                                    exits 75 without starting it when a Timon update awaits `approve`
#   scripts/dev-instance.sh approve  approve the installed Timon to update the dev data (and only them)
#   scripts/dev-instance.sh check    `timon plugin check` against the dev instance
#   scripts/dev-instance.sh install  `timon plugin add` of this folder into the dev instance
#
# After a Timon update, the dev data must be approved once before the new
# version opens them: use `approve`, NEVER `timon update apply` / `timon update
# approve`, which target the main Timon (and `apply` restarts its service).
#
# Override with MISSION_TAGS_DEV_HOME, MISSION_TAGS_DEV_PORT and MISSION_TAGS_DEV_APP_PORT.
set -eu

DEV_HOME="${MISSION_TAGS_DEV_HOME:-$HOME/.timon-dev/mission-tags}"
DEV_PORT="${MISSION_TAGS_DEV_PORT:-3210}"
APP_PORT="${MISSION_TAGS_DEV_APP_PORT:-3220}"
PLUGIN_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

# Physical path of $1, even when it does not exist yet: its nearest existing
# ancestor with links resolved, the missing part appended.
physical() {
  p="$1"; rest=""
  while [ ! -d "$p" ]; do
    rest="/$(basename -- "$p")$rest"
    p="$(dirname -- "$p")"
  done
  printf '%s%s\n' "$(CDPATH= cd -P -- "$p" && pwd -P)" "$rest"
}

refuse_home() { echo "refused: $DEV_HOME is the main Timon home" >&2; exit 64; }
case "/$DEV_HOME/" in */../*) echo "refused: $DEV_HOME contains '..'" >&2; exit 64 ;; esac
MAIN_REAL="$(physical "$HOME/.timon")"
for h in "$DEV_HOME" "$(physical "$DEV_HOME")"; do
  case "$h" in
    "$HOME/.timon"|"$HOME/.timon/"*|"$MAIN_REAL"|"$MAIN_REAL/"*) refuse_home ;;
  esac
done
# 3010 and 3110 are the main instance's daemon and app ports (daemon.listen.port, app.listen.port).
for p in "$DEV_PORT" "$APP_PORT"; do
  case "$p" in 3010|3110) echo "refused: $p is a port of the main Timon instance" >&2; exit 64 ;; esac
done

# Packaged Timon: <app>/Contents/cli/timon → <app>/Contents/Resources/{node/node,orchestrator}
resolve_runtime() {
  cli="$(command -v timon || true)"
  [ -n "$cli" ] || { echo "timon CLI not found on PATH" >&2; exit 69; }
  while [ -L "$cli" ]; do
    target="$(readlink "$cli")"
    case "$target" in /*) cli="$target" ;; *) cli="$(dirname -- "$cli")/$target" ;; esac
  done
  contents="$(CDPATH= cd -- "$(dirname -- "$cli")/.." && pwd)"
  TIMON_NODE="$contents/Resources/node/node"
  ORCH="$contents/Resources/orchestrator"
  [ -x "$TIMON_NODE" ] && [ -f "$ORCH/dist/index.js" ] || { echo "packaged Timon runtime not found next to $cli" >&2; exit 69; }
}

# Data update approval, as Timon reads it (orchestrator `data-version.ts`,
# `updateNeedsApproval` / `approveDataUpdate`): an existing timon.db whose
# `data-version` is older than the installed Timon (or missing) opens only
# once `update-approval.json` names the installed version. At its next start
# Timon copies the data to backups/pre-<version>/, then migrates them.
#   check    exit 0, or explain and exit 75 when an approval is missing; writes nothing
#   approve  print both versions, write the approval only when the installed one is newer
# Run with Timon's own Node: argv = mode, dev home, orchestrator package.json, script name.
DATA_UPDATE_JS='
const fs = require("node:fs");
const path = require("node:path");
const [mode, home, pkgPath, self] = process.argv.slice(1);
const parse = (v) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(v.trim());
  return m ? { core: [+m[1], +m[2], +m[3]], pre: m[4] ?? null } : null;
};
const comparePre = (a, b) => {
  const l = a.split("."), r = b.split(".");
  for (let i = 0; i < Math.max(l.length, r.length); i++) {
    const x = l[i], y = r[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) < Number(y) ? -1 : 1;
    if (xn !== yn) return xn ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
};
const compare = (a, b) => {
  const l = parse(a), r = parse(b);
  if (!l || !r) return null;
  for (let i = 0; i < 3; i++) if (l.core[i] !== r.core[i]) return l.core[i] < r.core[i] ? -1 : 1;
  if (l.pre === r.pre) return 0;
  if (l.pre === null) return 1;
  if (r.pre === null) return -1;
  return comparePre(l.pre, r.pre);
};
const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
let installed = null;
try { installed = JSON.parse(read(pkgPath)).version; } catch {}
if (typeof installed !== "string") {
  console.error(`cannot read the installed Timon version from ${pkgPath}`);
  process.exit(69);
}
if (!fs.existsSync(path.join(home, "timon.db"))) {
  if (mode === "approve") console.log(`nothing to approve: ${home} has no timon.db yet (Timon ${installed} creates it at its first start)`);
  process.exit(0);
}
const recorded = (read(path.join(home, "data-version")) ?? "").trim() || null;
const shown = recorded ?? "an earlier Timon (no data-version file)";
const order = recorded === null ? 1 : compare(installed, recorded);
const approvalFile = path.join(home, "update-approval.json");
let approved = null;
try { approved = JSON.parse(read(approvalFile)).version; } catch {}
if (mode === "check") {
  if (recorded !== null && (order ?? 1) <= 0) process.exit(0);
  if (approved === installed) process.exit(0);
  console.error([
    `Timon ${installed} is installed, but the dev data in ${home} were last used by ${recorded ? `Timon ${recorded}` : shown}.`,
    `Timon will not open them before this update is approved. Once approved, its next start copies them`,
    `to ${path.join(home, "backups", `pre-${installed}`)}/, then migrates them. Nothing was started or written.`,
    ``,
    `Approve it for this dev instance only, then start again:`,
    `  sh ${self} approve`,
    ``,
    `Do NOT run timon update apply / timon update approve: they target the main Timon.`,
  ].join("\n"));
  process.exit(75);
}
console.log(`installed Timon:  ${installed}`);
console.log(`dev data version: ${shown} (${path.join(home, "data-version")})`);
if (order === null) {
  console.error(`refused: cannot compare ${installed} with ${recorded}; nothing written`);
  process.exit(65);
}
if (order <= 0) {
  console.log(`nothing to approve: Timon ${installed} is not newer than the dev data`);
  process.exit(0);
}
if (approved === installed) {
  console.log(`already approved: ${approvalFile} names Timon ${installed}`);
  process.exit(0);
}
const temp = `${approvalFile}.tmp-${process.pid}`;
fs.writeFileSync(temp, `${JSON.stringify({ version: installed, approvedAt: Date.now() })}\n`, { mode: 0o600 });
fs.renameSync(temp, approvalFile);
console.log(`wrote ${approvalFile} (Timon ${installed})`);
console.log(`next start copies the data to ${path.join(home, "backups", `pre-${installed}`)}/, then migrates them`);
'
data_update() { "$TIMON_NODE" -e "$DATA_UPDATE_JS" "$1" "$DEV_HOME" "$ORCH/package.json" "$0"; }

cmd="${1:-env}"
case "$cmd" in
  init)
    mkdir -p "$DEV_HOME"
    if [ -f "$DEV_HOME/timon.config.json" ]; then
      echo "kept existing $DEV_HOME/timon.config.json"
      # Without app.enabled the dev daemon serves no web interface ("[web-app] disabled").
      grep -q '"enabled"[[:space:]]*:[[:space:]]*true' "$DEV_HOME/timon.config.json" ||
        echo "warning: set \"app\": { \"enabled\": true, ... } in it, or the interface on $APP_PORT stays off" >&2
    else
      printf '{\n  "daemon": { "listen": { "host": "127.0.0.1", "port": %s } },\n  "app": { "enabled": true, "listen": { "host": "127.0.0.1", "port": %s } },\n  "developer": { "unsignedPlugins": true }\n}\n' "$DEV_PORT" "$APP_PORT" > "$DEV_HOME/timon.config.json"
      echo "wrote $DEV_HOME/timon.config.json (daemon $DEV_PORT, app $APP_PORT enabled, unsigned plugins allowed)"
    fi
    echo "Timon 0.1.9 loads this unsigned plugin without a licence when developer.unsignedPlugins is true"
    echo "(0.1.7 needed a licence). Next: '$0 start', then open http://127.0.0.1:$APP_PORT."
    ;;
  env)
    echo "export TIMON_HOME=\"$DEV_HOME\""
    echo "export TIMON_API=\"http://127.0.0.1:$DEV_PORT\""
    ;;
  start)
    resolve_runtime
    [ -f "$DEV_HOME/timon.config.json" ] || { echo "run '$0 init' first" >&2; exit 64; }
    data_update check || exit $?
    cd "$ORCH"
    TIMON_HOME="$DEV_HOME" PORT="$DEV_PORT" TIMON_APP_PORT="$APP_PORT" exec "$TIMON_NODE" dist/index.js
    ;;
  approve)
    resolve_runtime
    data_update approve
    ;;
  check)
    shift
    TIMON_HOME="$DEV_HOME" TIMON_API="http://127.0.0.1:$DEV_PORT" timon plugin check "$PLUGIN_DIR" "$@"
    ;;
  install)
    TIMON_HOME="$DEV_HOME" TIMON_API="http://127.0.0.1:$DEV_PORT" timon plugin add "$PLUGIN_DIR" --yes
    ;;
  *)
    echo "usage: $0 init|env|start|approve|check|install" >&2
    exit 64
    ;;
esac
