# Power workflows

NetBox stores `allocated_draw` and `maximum_draw` on power ports, not directly on devices.

Before a committed change:

1. Resolve the exact device.
2. Read all its power ports.
3. Decide whether the requested watts are the total for the device or the value for each PSU.
4. Run a preview.
5. Commit only after confirming the exact target and expected split.

Supported strategies:

- `single_port` — update one explicitly selected port;
- `split_evenly` — split a device total across selected ports;
- `set_each_port` — put the same value on every selected port.

Do not use `set_each_port` for a device total. It multiplies the reported draw.

Committed power changes require `enablePowerWrites: true` and the relevant NetBox permission.
