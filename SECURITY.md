# Security policy

## Supported versions

Security fixes target the latest `main` branch and the current public beta release.

## Reporting a vulnerability

Do not disclose a suspected vulnerability in a public issue, discussion, pull request, example, or log.

Use GitHub's **Report a vulnerability** control on this repository to send a private report to the maintainers. Please include:

- affected version or commit;
- impact and preconditions;
- minimal reproduction steps;
- whether the issue involves writes, token exposure, SSRF, TLS, command execution, or unsafe NetBox data rendering.

Do not include a real API token, private hostname, inventory export, or production data.

## Security defaults

- TLS verification is enabled by default.
- Generic mutations, power writes, and reachability probes are disabled by default.
- Write tools are preview-first.
- NetBox RBAC remains the final authorization boundary.
