# Contributing

Thanks for helping improve `openclaw-netbox-bridge`.

## Development setup

Requirements:

- Node.js 22.22.3+, 24.15+, or 25.9+;
- npm;
- no live NetBox instance is required for the default test suite.

```bash
npm ci
npm run check
npm run build
npm run test:coverage
npm run pack:dry-run
```

## Pull requests

Keep changes focused and include tests for behavior changes. In particular:

- do not add organization-specific hosts, paths, tokens, registry names, or deployment credentials;
- keep write operations preview-first and fail-closed;
- do not weaken TLS verification defaults;
- mock NetBox HTTP behavior in tests instead of depending on a live service;
- document new tools and configuration fields in both `README.md` and `openclaw.plugin.json`;
- update `CHANGELOG.md` for user-visible changes.

## Live testing

Live NetBox tests must be opt-in, use a dedicated least-privilege token, and target disposable objects. Never run committed mutations from the default test command.

## Reporting security issues

Do not open a public issue for a suspected vulnerability. Follow `SECURITY.md`.
