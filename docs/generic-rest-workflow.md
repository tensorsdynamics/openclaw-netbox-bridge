# Generic REST workflow

Use generic REST only when the focused tools do not cover the object you need.

1. Inspect the endpoint and method:

   ```text
   netbox_describe_api(path="dcim/devices/", method="POST")
   ```

2. Read the exact current object:

   ```text
   netbox_query_api(path="dcim/devices/42")
   ```

3. Prepare a preview:

   ```text
   netbox_mutate_api(
     path="dcim/devices/42",
     method="PATCH",
     body={"description":"Reviewed update"},
     commit=false
   )
   ```

4. Review the target, requested fields and proposed difference. Obtain confirmation for this exact change.

5. Run the same request with `commit=true` only if generic writes are enabled and the path is in the configured allowlist.

6. Read the object again and compare the expected fields.

A timeout, `409`, validation error or `403` is a reason to read the object again. It is not a reason to retry blindly or broaden token permissions.
