# Configuration

Use the smallest possible NetBox token and keep TLS verification enabled.

```json
{
  "plugins": {
    "load": {
      "paths": ["/absolute/path/to/openclaw-netbox-bridge"]
    },
    "entries": {
      "netbox-bridge": {
        "enabled": true,
        "config": {
          "baseUrl": "https://netbox.example.com",
          "token": {
            "source": "env",
            "provider": "default",
            "id": "NETBOX_TOKEN"
          },
          "verifyTls": true,
          "defaultLimit": 20,
          "enableGenericMutations": false,
          "allowedMutationPrefixes": [],
          "enablePowerWrites": false,
          "enableReachabilityProbe": false
        }
      }
    }
  }
}
```

## Values

- `baseUrl` — required NetBox URL. It must use `https://` in normal deployments.
- `token` — an OpenClaw SecretRef. `NETBOX_TOKEN` is also supported for deployment environments that use a securely injected environment variable.
- `verifyTls` — defaults to `true`. Do not turn it off merely to make a request pass.
- `defaultLimit` — bounded default list size.
- `enableGenericMutations` — allows `commit=true` only when the request also matches `allowedMutationPrefixes`.
- `allowedMutationPrefixes` — explicit API-path families that are allowed to commit.
- `enablePowerWrites` — separately enables committed power-port changes.
- `enableReachabilityProbe` — separately enables host ICMP/TCP checks.

## Safe starting point

Leave all three `enable*` settings `false`. Verify inventory reads first. Enable one write capability only after an exact object, review process and rollback plan exist.

Never place a real token, private hostname, inventory export or API response in a repository, issue, test fixture or chat transcript.
