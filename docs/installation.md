# Installation

## Requirements

- OpenClaw `2026.7.1` or newer;
- Node.js `22.22.3+`, `24.15+`, or a newer supported release;
- a NetBox API token with only the permissions required for the enabled workflows.

## Source checkout

```bash
git clone https://github.com/tensorsdynamics/openclaw-netbox-bridge.git
cd openclaw-netbox-bridge
npm ci
npm run check
npm run build
openclaw plugins install -l .
openclaw plugins enable netbox-bridge
```

The source directory stays linked to OpenClaw. After changing plugin code, rebuild it and restart the Gateway that serves the agent session before expecting new code to load.

## Package install

A signed package-release path will be added after the public beta gates are complete. Until then, prefer a pinned Git commit or a reviewed source checkout over an unpinned branch.

## Verify

With a sanitized configuration in place:

```bash
openclaw plugins inspect netbox-bridge --runtime --json
```

A healthy result has status `loaded` and 19 registered tools. If it does not, fix the load error before changing NetBox permissions or making an API call.
