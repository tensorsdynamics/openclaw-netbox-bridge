# IP planning

An address returned as available is a candidate, not a reservation. Another process can take it before a write is committed.

1. Find the exact prefix with `netbox_list_prefixes`.
2. Request candidates with `netbox_get_available_ips`.
3. Immediately before use, run `netbox_check_ip_availability` for the selected address.
4. Keep the VRF context. The same address can be valid in different VRFs.

`netbox_prepare_device_draft` only prepares a draft. It does not create a device, reserve an address or prove that a free address will remain free.

The current helper has explicit IPv4 behavior. IPv6 availability behavior is a documented public-beta limitation until a compatibility contract and tests are added.
