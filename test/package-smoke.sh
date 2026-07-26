#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
smoke_root="$(mktemp -d "${TMPDIR:-/tmp}/openclaw-netbox-package-smoke.XXXXXX")"
trap 'rm -rf "$smoke_root"' EXIT

mkdir -p "$smoke_root/home" "$smoke_root/state"
cd "$repo_root"

tarball="$(npm pack --pack-destination "$smoke_root" --silent | tail -n 1)"
export HOME="$smoke_root/home"
export OPENCLAW_STATE_DIR="$smoke_root/state"
export NETBOX_BASE_URL="https://netbox.example.invalid"
export NETBOX_TOKEN="package-smoke-placeholder"

./node_modules/.bin/openclaw plugins install "npm-pack:$smoke_root/$tarball" --force >/dev/null
./node_modules/.bin/openclaw plugins inspect netbox-bridge --runtime --json > "$smoke_root/inspect.json"

node - "$smoke_root/inspect.json" <<'JS'
const fs = require("node:fs");
const path = process.argv[2];
const result = JSON.parse(fs.readFileSync(path, "utf8"));
if (result.plugin?.id !== "netbox-bridge") throw new Error("unexpected plugin id");
if (result.plugin?.status !== "loaded") throw new Error(`plugin status is ${result.plugin?.status}`);
if (!Array.isArray(result.plugin?.toolNames) || result.plugin.toolNames.length !== 19) {
  throw new Error(`unexpected tool count: ${result.plugin?.toolNames?.length}`);
}
console.log(`package smoke passed: ${result.plugin.id}, ${result.plugin.toolNames.length} tools`);
JS
