#!/bin/sh
# Separate Timon instance to develop and test this plugin. NOT shipped.
#
# It never touches the main instance: everything lives under its own
# TIMON_HOME and listens on its own port. Paths are resolved at run time from
# the `timon` CLI on PATH; nothing machine-specific is written in this file.
#
#   scripts/dev-instance.sh init     create the data folder and its timon.config.json
#   scripts/dev-instance.sh env      print the variables to export in a terminal
#   scripts/dev-instance.sh start    run the dev daemon in the foreground (Ctrl-C stops it)
#   scripts/dev-instance.sh check    `timon plugin check` against the dev instance
#   scripts/dev-instance.sh install  `timon plugin add` of this folder into the dev instance
#
# Override with MISSION_TAGS_DEV_HOME and MISSION_TAGS_DEV_PORT.
set -eu

DEV_HOME="${MISSION_TAGS_DEV_HOME:-$HOME/.timon-dev/mission-tags}"
DEV_PORT="${MISSION_TAGS_DEV_PORT:-3210}"
APP_PORT="${MISSION_TAGS_DEV_APP_PORT:-3220}"
PLUGIN_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

case "$DEV_HOME" in
  "$HOME/.timon"|"$HOME/.timon/"*) echo "refused: $DEV_HOME is the main Timon home" >&2; exit 64 ;;
esac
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
    cd "$ORCH"
    TIMON_HOME="$DEV_HOME" PORT="$DEV_PORT" TIMON_APP_PORT="$APP_PORT" exec "$TIMON_NODE" dist/index.js
    ;;
  check)
    shift
    TIMON_HOME="$DEV_HOME" TIMON_API="http://127.0.0.1:$DEV_PORT" timon plugin check "$PLUGIN_DIR" "$@"
    ;;
  install)
    TIMON_HOME="$DEV_HOME" TIMON_API="http://127.0.0.1:$DEV_PORT" timon plugin add "$PLUGIN_DIR" --yes
    ;;
  *)
    echo "usage: $0 init|env|start|check|install" >&2
    exit 64
    ;;
esac
