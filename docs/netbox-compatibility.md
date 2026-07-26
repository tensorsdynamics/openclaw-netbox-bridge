# NetBox compatibility

The public beta has been exercised against the NetBox 4.x REST API shape.

The plugin uses NetBox `OPTIONS` metadata before generic writes. A server may advertise a `PUT` schema while accepting a compatible `PATCH`; the plugin treats this only as a compatibility fallback and still requires a clean preview and readback.

Known limits:

- a full version matrix is not published yet;
- IPv6 normalization and available-address behavior are not yet part of the public contract;
- large IPv4 prefix fallback enumeration is deliberately bounded;
- a failed ICMP/TCP reachability probe does not prove that an inventory object is absent.

Please include the NetBox version and a sanitized API response shape in compatibility reports.
