# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Until `1.0.0`, public releases may make incompatible changes when required for safety or correctness.

## 0.1.0-beta.1 — 2026-07-26

### Added

- public OpenClaw NetBox Bridge package with a clean Git history;
- typed inventory, IP planning, generic REST and power-port tools;
- safe defaults for TLS, writes and host reachability checks;
- unit tests, build and package-install smoke test; the prepared CI workflow will be enabled after the repository credential receives GitHub `workflow` scope;
- public installation, architecture, security and agent-operation documentation.

### Security

- no organization hostname, deployment stack, secret-manager fallback, dashboard, exporter or private inventory data is shipped in the public repository;
- committed generic changes require an explicit setting and a resource-prefix allowlist;
- power writes and reachability probes require separate explicit settings.

## Unreleased

### Changed

- plugin labels and model-facing tool descriptions are now consistently in English.

See [docs/release-roadmap.md](docs/release-roadmap.md) for planned compatibility, timeout, redaction and release work.
