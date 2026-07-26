# Architecture

`openclaw-netbox-bridge` is a small OpenClaw plugin, not an inventory SDK.

## Boundaries

- The plugin exposes a compact set of typed NetBox tools.
- NetBox remains the inventory source of truth and its RBAC remains the authorization boundary.
- Guardrails reduce accidental writes; they do not grant permissions.
- The plugin never ships a token, organization hostname, deployment stack, dashboard, exporter, or secret-manager integration.

## Layers

1. **Transport and configuration** — base URL, TLS verification, a SecretRef or environment-backed token, and bounded request settings.
2. **Inventory and IP helpers** — devices, virtual machines, IPs, prefixes, availability checks and drafts.
3. **Generic REST path** — `describe → query → preview → confirm → commit → readback`.
4. **Power workflow** — safe handling of per-port power values and multi-PSU devices.
5. **Optional network probe** — disabled by default because it performs activity from the OpenClaw host.

## Safety defaults

- TLS verification is enabled.
- Generic writes, power writes and reachability probes are disabled until explicitly enabled.
- Writes use `commit=false` by default.
- Committed generic writes must match an explicit prefix allowlist.
- Ambiguous objects and uncertain writes must be read back before another action.

## Out of scope

Production exporters, dashboards, deployment stacks, CI secrets, vendor-specific credentials, private NetBox data and organization runbooks belong in separate private operations repositories.
