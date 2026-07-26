import http from "node:http";
import https from "node:https";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { URL, URLSearchParams } from "node:url";

export type NetboxBridgeConfig = {
  baseUrl: string;
  token: string;
  verifyTls: boolean;
  defaultLimit: number;
};

export type NetboxListParams = {
  limit?: number;
  offset?: number;
  q?: string;
  name?: string;
  address?: string;
  status?: string;
  device_id?: number;
  site_id?: number;
  cluster_id?: number;
  tenant_id?: number;
  role_id?: number;
  device_type_id?: number;
  vm_role_id?: number;
  manufacturer_id?: number;
  parent?: string;
  vrf_id?: number;
};

export type NetboxDeviceDraftParams = {
  name?: string;
  vendor?: string;
  model?: string;
  site?: string;
  role?: string;
  prefix?: string;
  prefix_id?: number;
  vrf_id?: number;
  limit?: number;
};

export type NetboxDevicePresenceParams = {
  query: string;
  timeout_seconds?: number;
};

export type NetboxPowerDrawUpdateParams = {
  power_port_id: number;
  allocated_draw?: number | null;
  maximum_draw?: number | null;
  commit?: boolean;
};

export type NetboxDevicePowerDrawUpdateParams = {
  device_id?: number;
  device?: string;
  power_port_name?: string;
  allocated_draw?: number | null;
  maximum_draw?: number | null;
  strategy?: "single_port" | "split_evenly" | "set_each_port";
  commit?: boolean;
};

export type NetboxApiDescribeParams = {
  path: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  include_read_only?: boolean;
  field_limit?: number;
  max_depth?: number;
};

export type NetboxApiQueryParams = {
  path: string;
  query?: Record<string, unknown>;
};

export type NetboxApiMutateParams = {
  path: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  commit?: boolean;
};

const execFileAsync = promisify(execFile);

export class NetboxClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly verifyTls: boolean;
  private readonly defaultLimit: number;

  constructor(config: NetboxBridgeConfig) {
    const baseUrl = new URL(config.baseUrl);
    if (baseUrl.protocol !== "https:" && baseUrl.protocol !== "http:") {
      throw new Error("NetBox baseUrl must use http or https");
    }
    if (baseUrl.username || baseUrl.password) {
      throw new Error("NetBox baseUrl must not contain credentials");
    }
    this.baseUrl = baseUrl.toString().replace(/\/$/, "");
    this.token = config.token;
    this.verifyTls = config.verifyTls;
    this.defaultLimit = config.defaultLimit;
  }

  async listDevices(params: NetboxListParams) {
    return this.getPaginated("/api/dcim/devices/", params);
  }

  async getDevice(id: number) {
    return this.getJson(`/api/dcim/devices/${id}/`);
  }

  async describeApi(params: NetboxApiDescribeParams) {
    const path = normalizeApiPath(params.path);
    const options = await this.optionsJson(path);
    const method = params.method?.toUpperCase() as NetboxApiDescribeParams["method"] | undefined;
    const summary = summarizeOptionsDocument(options, {
      method,
      includeReadOnly: params.include_read_only ?? false,
      fieldLimit: clampFieldLimit(params.field_limit ?? 60),
      maxDepth: clampDepth(params.max_depth ?? 1),
    });
    return {
      path,
      ...summary,
    };
  }

  async queryApi(params: NetboxApiQueryParams) {
    const path = normalizeApiPath(params.path);
    const query = buildQueryString(params.query);
    const joinedPath = query ? appendQueryString(path, query) : path;
    return this.getJson(joinedPath);
  }

  async mutateApi(params: NetboxApiMutateParams) {
    const path = normalizeApiPath(params.path);
    const method = params.method.toUpperCase() as NetboxApiMutateParams["method"];
    const options = await this.optionsJson(path);
    const actionSchema = getActionSchema(options, method);
    const before = method === "POST" ? null : await this.tryGetJson(path);
    const validation = inspectRequestBody({
      method,
      body: params.body,
      actionSchema,
    });

    const preview = {
      commit: false,
      action: "preview",
      method,
      path,
      request: { body: params.body ?? null },
      validation,
      before,
      method_advertised: actionSchema !== null,
      schema: summarizeOptionsDocument(options, {
        method,
        includeReadOnly: false,
        fieldLimit: 60,
        maxDepth: 1,
      }),
      note:
        actionSchema === null
          ? `NetBox OPTIONS for this token does not advertise ${method} on ${path}. Commit will be blocked until the method is available.`
          : "No NetBox write was performed. Pass commit=true to apply this request.",
    };

    if (!params.commit) return preview;
    if (!actionSchema) {
      throw new Error(`Method ${method} is not advertised by NetBox OPTIONS for ${path}`);
    }
    if (!validation.allowed) {
      throw new Error(`Request body did not pass guardrails: ${summarizeValidationIssues(validation)}`);
    }

    const after = await this.requestJson(method, path, method === "DELETE" ? undefined : params.body);
    return {
      commit: true,
      action: method === "POST" ? "created" : method === "DELETE" ? "deleted" : "updated",
      method,
      path,
      validation,
      before,
      after,
    };
  }

  async listVirtualMachines(params: NetboxListParams) {
    return this.getPaginated("/api/virtualization/virtual-machines/", params);
  }

  async getVirtualMachine(id: number) {
    return this.getJson(`/api/virtualization/virtual-machines/${id}/`);
  }

  async listIpAddresses(params: NetboxListParams) {
    return this.getPaginated("/api/ipam/ip-addresses/", params);
  }

  async getIpAddress(id: number) {
    return this.getJson(`/api/ipam/ip-addresses/${id}/`);
  }

  async listPrefixes(params: NetboxListParams) {
    return this.getPaginated("/api/ipam/prefixes/", params);
  }

  async getPrefix(id: number) {
    return this.getJson(`/api/ipam/prefixes/${id}/`);
  }

  async listManufacturers(params: NetboxListParams) {
    return this.getPaginated("/api/dcim/manufacturers/", params);
  }

  async listDeviceTypes(params: NetboxListParams) {
    return this.getPaginated("/api/dcim/device-types/", params);
  }

  async listSites(params: NetboxListParams) {
    return this.getPaginated("/api/dcim/sites/", params);
  }

  async listDeviceRoles(params: NetboxListParams) {
    return this.getPaginated("/api/dcim/device-roles/", params);
  }

  async listPowerPorts(params: NetboxListParams & { device?: string }) {
    let deviceId = params.device_id;
    if (!deviceId && params.device) {
      const deviceResolution = await this.resolveSingleDevice({ device: params.device });
      if (!deviceResolution.ok || !deviceResolution.device || typeof deviceResolution.device.id !== "number") return deviceResolution;
      deviceId = deviceResolution.device.id;
    }

    const response = (await this.getPaginated("/api/dcim/power-ports/", {
      ...params,
      device_id: deviceId,
    })) as { results?: unknown[]; [key: string]: unknown };
    return {
      ...response,
      results: getResults(response).map(summarizePowerPort),
    };
  }

  async getPowerPort(id: number) {
    return this.getJson(`/api/dcim/power-ports/${id}/`);
  }

  async updatePowerPortDraw(params: NetboxPowerDrawUpdateParams) {
    const patch = buildPowerDrawPatch(params);
    const before = await this.getPowerPort(params.power_port_id);
    const beforeSummary = summarizePowerPort(before);

    if (!params.commit) {
      return {
        commit: false,
        action: "preview",
        power_port_id: params.power_port_id,
        patch,
        before: beforeSummary,
        after: { ...beforeSummary, ...patch },
        note: "No NetBox write was performed. Pass commit=true to apply this update.",
      };
    }

    const after = await this.patchJson(`/api/dcim/power-ports/${params.power_port_id}/`, patch);
    return {
      commit: true,
      action: "updated",
      power_port_id: params.power_port_id,
      patch,
      before: beforeSummary,
      after: summarizePowerPort(after),
    };
  }

  async updateDevicePowerDraw(params: NetboxDevicePowerDrawUpdateParams) {
    const patch = buildPowerDrawPatch(params);
    const deviceResolution = await this.resolveSingleDevice({ device_id: params.device_id, device: params.device });
    if (!deviceResolution.ok || !deviceResolution.device) return deviceResolution;

    if (typeof deviceResolution.device.id !== "number") {
      return { ok: false, reason: "resolved_device_has_no_numeric_id", device: deviceResolution.device };
    }

    const powerPortsResponse = await this.getPaginated("/api/dcim/power-ports/", { device_id: deviceResolution.device.id, limit: 200 });
    let ports = getResults(powerPortsResponse).map(summarizePowerPort);
    if (params.power_port_name) {
      const wanted = params.power_port_name.trim().toLowerCase();
      ports = ports.filter((port) => (port.name ?? "").trim().toLowerCase() === wanted);
    }

    if (ports.length === 0) {
      return {
        ok: false,
        reason: params.power_port_name ? "power_port_not_found" : "device_has_no_power_ports",
        device: deviceResolution.device,
        power_port_name: params.power_port_name ?? null,
      };
    }

    const strategy = params.strategy ?? "single_port";
    if (ports.length > 1 && strategy === "single_port") {
      return {
        ok: false,
        reason: "ambiguous_power_ports",
        note: "Device has multiple power ports. Provide power_port_name, or set strategy=split_evenly / set_each_port.",
        device: deviceResolution.device,
        power_ports: ports,
        requested_patch: patch,
      };
    }

    const perPortPatches = ports.map((port, index) => ({
      port,
      patch: strategy === "split_evenly" ? splitPowerDrawPatch(patch, ports.length, index) : patch,
    }));

    if (!params.commit) {
      return {
        ok: true,
        commit: false,
        action: "preview",
        strategy,
        device: deviceResolution.device,
        updates: perPortPatches.map(({ port, patch: portPatch }) => ({
          power_port_id: port.id,
          before: port,
          patch: portPatch,
          after: { ...port, ...portPatch },
        })),
        note: "No NetBox write was performed. Pass commit=true to apply these updates.",
      };
    }

    const updates = [] as unknown[];
    for (const { port, patch: portPatch } of perPortPatches) {
      const after = await this.patchJson(`/api/dcim/power-ports/${port.id}/`, portPatch);
      updates.push({
        power_port_id: port.id,
        before: port,
        patch: portPatch,
        after: summarizePowerPort(after),
      });
    }

    return {
      ok: true,
      commit: true,
      action: "updated",
      strategy,
      device: deviceResolution.device,
      updates,
    };
  }

  async getAvailableIpsForPrefix(prefixId: number, limit?: number) {
    const effectiveLimit = clampLimit(limit ?? this.defaultLimit);
    const prefix = await this.getPrefix(prefixId);
    const data = await this.getJson(`/api/ipam/prefixes/${prefixId}/available-ips/?limit=${Math.max(effectiveLimit * 4, effectiveLimit)}`);
    const prefixCidr = typeof (prefix as { prefix?: unknown }).prefix === "string" ? (prefix as { prefix: string }).prefix : undefined;
    const usedSet = prefixCidr ? await this.getUsedIpsSet(prefixCidr) : new Set<string>();

    let filtered = Array.isArray(data)
      ? data.filter((item) => {
          const address = (item as { address?: unknown }).address;
          if (typeof address !== "string") return false;
          const host = address.split("/")[0] ?? "";
          return isUsableHostAddress(address, prefixCidr) && !usedSet.has(host);
        }).slice(0, effectiveLimit)
      : data;

    if (Array.isArray(filtered) && filtered.length < effectiveLimit && prefixCidr) {
      const fallback = this.findFreeIpsByUsedList(prefixCidr, effectiveLimit, usedSet);
      const seen = new Set(filtered.map((item) => ((item as { address?: string }).address ?? "").split("/")[0] ?? ""));
      for (const item of fallback) {
        const host = (item.address ?? "").split("/")[0] ?? "";
        if (!seen.has(host)) {
          filtered.push(item);
          seen.add(host);
        }
        if (filtered.length >= effectiveLimit) break;
      }
    }

    return {
      prefix_id: prefixId,
      prefix: prefixCidr ?? null,
      limit: effectiveLimit,
      available_ips: filtered,
    };
  }

  async checkIpAvailability(address: string, vrfId?: number) {
    const normalized = normalizeAddress(address);
    const existing = await this.listIpAddresses({ q: normalized, limit: 20, vrf_id: vrfId });

    const results = Array.isArray((existing as { results?: unknown[] }).results)
      ? ((existing as { results?: unknown[] }).results ?? [])
      : [];

    const exactMatches = results.filter((item) => {
      if (!item || typeof item !== "object") return false;
      const candidate = (item as { address?: unknown }).address;
      return typeof candidate === "string" && normalizeAddress(candidate) === normalized;
    });

    return {
      address,
      normalized_address: normalized,
      vrf_id: vrfId ?? null,
      is_available: exactMatches.length === 0,
      exact_matches: exactMatches,
      checked_candidates: results.length,
    };
  }

  async prepareDeviceDraft(params: NetboxDeviceDraftParams) {
    const effectiveLimit = clampLimit(params.limit ?? this.defaultLimit);

    const [nameConflicts, manufacturerMatches, siteMatches, roleMatches, prefixMatches] = await Promise.all([
      params.name ? this.listDevices({ q: params.name, limit: effectiveLimit }) : Promise.resolve({ results: [] }),
      params.vendor ? this.listManufacturers({ q: params.vendor, limit: effectiveLimit }) : Promise.resolve({ results: [] }),
      params.site ? this.listSites({ q: params.site, limit: effectiveLimit }) : Promise.resolve({ results: [] }),
      params.role ? this.listDeviceRoles({ q: params.role, limit: effectiveLimit }) : Promise.resolve({ results: [] }),
      params.prefix ? this.listPrefixes({ q: params.prefix, limit: effectiveLimit, vrf_id: params.vrf_id }) : Promise.resolve({ results: [] }),
    ]);

    const exactDeviceConflicts = filterExactDeviceMatches(nameConflicts, params.name);
    const manufacturerId = firstId(manufacturerMatches);
    const deviceTypeMatches = params.model
      ? await this.listDeviceTypes({ q: params.model, limit: effectiveLimit, manufacturer_id: manufacturerId })
      : { results: [] };

    const chosenPrefix = chooseExactDisplay(prefixMatches, params.prefix);
    const chosenPrefixId = params.prefix_id ?? chosenPrefix?.id ?? firstId(prefixMatches);
    const availableIps = chosenPrefixId
      ? await this.getAvailableIpsForPrefix(chosenPrefixId, effectiveLimit)
      : { prefix_id: null, limit: effectiveLimit, available_ips: [] };

    const missing = [] as string[];
    if (!params.name) missing.push("name");
    if (!params.vendor) missing.push("vendor");
    if (!params.model) missing.push("model");
    if (!params.site) missing.push("site");
    if (!params.role) missing.push("role");
    if (!params.prefix && !params.prefix_id) missing.push("prefix");

    return {
      input: params,
      checks: {
        name_conflict: exactDeviceConflicts.length > 0,
        missing_fields: missing,
      },
      suggestions: {
        manufacturers: summarizeResults(manufacturerMatches),
        device_types: summarizeResults(deviceTypeMatches),
        sites: summarizeResults(siteMatches),
        roles: summarizeResults(roleMatches),
        prefixes: summarizeResults(prefixMatches),
        available_ips: Array.isArray((availableIps as { available_ips?: unknown[] }).available_ips)
          ? ((availableIps as { available_ips?: { address?: string }[] }).available_ips ?? []).map((x) => x.address).filter(Boolean)
          : [],
      },
      conflicts: {
        devices: exactDeviceConflicts,
      },
      draft: {
        name: params.name ?? null,
        vendor: firstDisplay(manufacturerMatches) ?? params.vendor ?? null,
        model: firstDisplay(deviceTypeMatches) ?? params.model ?? null,
        site: firstDisplay(siteMatches) ?? params.site ?? null,
        role: firstDisplay(roleMatches) ?? params.role ?? null,
        prefix: chosenPrefix?.display ?? firstDisplay(prefixMatches) ?? params.prefix ?? null,
        proposed_ip: Array.isArray((availableIps as { available_ips?: unknown[] }).available_ips)
          ? (((availableIps as { available_ips?: { address?: string }[] }).available_ips ?? [])[0] ?? {}).address ?? null
          : null,
      },
    };
  }

  async getUsedIpsSet(prefixCidr: string) {
    const used = await this.getAllPaginated("/api/ipam/ip-addresses/", { parent: prefixCidr }, 5000);
    return new Set(
      getResults(used)
        .map((item) => {
          const address = (item as { address?: unknown }).address;
          return typeof address === "string" ? address.split("/")[0] : null;
        })
        .filter((x): x is string => Boolean(x)),
    );
  }

  findFreeIpsByUsedList(prefixCidr: string, limit: number, usedSet: Set<string>) {
    const scanLimit = Math.max(4096, limit * 64);
    const candidates = enumerateUsableHosts(prefixCidr, scanLimit).filter((ip) => !usedSet.has(ip)).slice(0, limit);
    return candidates.map((ip) => ({ address: withPrefixMask(ip, prefixCidr) }));
  }

  async checkDevicePresence(params: NetboxDevicePresenceParams) {
    const query = params.query.trim();
    const timeoutSeconds = Math.max(1, Math.min(10, Math.trunc(params.timeout_seconds ?? 1)));
    const normalizedAddress = query.includes("/") ? query : normalizeAddress(query);
    const isIpQuery = ipv4ToInt(query) !== null || ipv4ToInt(query.split("/")[0] ?? "") !== null;

    const [devices, virtualMachines, ipAddresses] = await Promise.all([
      isIpQuery ? Promise.resolve({ results: [] }) : this.listDevices({ q: query, limit: this.defaultLimit }),
      isIpQuery ? Promise.resolve({ results: [] }) : this.listVirtualMachines({ q: query, limit: this.defaultLimit }),
      this.listIpAddresses(isIpQuery ? { address: query.includes("/") ? query.split("/")[0] ?? query : query, limit: this.defaultLimit } : { q: query, limit: this.defaultLimit }),
    ]);

    const deviceMatches = getResults(devices);
    const virtualMachineMatches = getResults(virtualMachines);
    const ipMatches = getResults(ipAddresses);

    const exactIpMatches = isIpQuery
      ? ipMatches.filter((item) => {
          const address = (item as { address?: unknown }).address;
          return typeof address === "string" && normalizeAddress(address) === normalizedAddress;
        })
      : [];

    const bestIp = firstReachableIpCandidate(exactIpMatches.length > 0 ? exactIpMatches : ipMatches, deviceMatches, virtualMachineMatches);
    const reachability = bestIp ? await probeAddress(bestIp, timeoutSeconds) : { checked_address: null, ping: { ok: false, reason: "no_ip" }, tcp_22: { ok: false, reason: "no_ip" } };

    return {
      query,
      lookup: {
        is_ip_query: isIpQuery,
        normalized_address: isIpQuery ? normalizedAddress : null,
      },
      found: {
        devices: summarizeAssetMatches(deviceMatches),
        virtual_machines: summarizeAssetMatches(virtualMachineMatches),
        ip_addresses: summarizeIpMatches(exactIpMatches.length > 0 ? exactIpMatches : ipMatches),
      },
      summary: {
        found_in_netbox: deviceMatches.length > 0 || virtualMachineMatches.length > 0 || ipMatches.length > 0,
        checked_address: reachability.checked_address,
        ping_ok: reachability.ping.ok,
        tcp_22_ok: reachability.tcp_22.ok,
      },
      reachability,
    };
  }

  async searchAll(q: string, limit?: number) {
    const effectiveLimit = clampLimit(limit ?? this.defaultLimit);
    const [devices, virtualMachines, ipAddresses, prefixes] = await Promise.all([
      this.listDevices({ q, limit: effectiveLimit }),
      this.listVirtualMachines({ q, limit: effectiveLimit }),
      this.listIpAddresses({ q, limit: effectiveLimit }),
      this.listPrefixes({ q, limit: effectiveLimit }),
    ]);
    return { query: q, devices, virtual_machines: virtualMachines, ip_addresses: ipAddresses, prefixes };
  }

  private async getPaginated(path: string, params: NetboxListParams) {
    const query = new URLSearchParams();
    query.set("limit", String(clampLimit(params.limit ?? this.defaultLimit)));
    query.set("offset", String(Math.max(0, params.offset ?? 0)));

    if (params.q) query.set("q", params.q);
    if (params.status) query.set("status", params.status);
    for (const [key, value] of Object.entries(params)) {
      if (["limit", "offset", "q", "status", "device"].includes(key)) continue;
      if (typeof value === "number" && Number.isFinite(value)) {
        query.set(key, String(value));
        continue;
      }
      if (typeof value === "string" && value.trim() !== "") {
        query.set(key, value);
      }
    }

    return this.getJson(`${path}?${query.toString()}`);
  }

  private async getAllPaginated(path: string, params: NetboxListParams, maxItems: number) {
    const results: unknown[] = [];
    let offset = 0;
    const pageSize = Math.min(200, maxItems);

    while (results.length < maxItems) {
      const page = await this.getPaginated(path, { ...params, limit: pageSize, offset });
      const pageResults = getResults(page);
      results.push(...pageResults.slice(0, maxItems - results.length));
      if (pageResults.length < pageSize) break;
      offset += pageResults.length;
    }

    return { count: results.length, next: null, previous: null, results };
  }

  private async resolveSingleDevice(params: { device_id?: number; device?: string }) {
    if (params.device_id) {
      const device = await this.getDevice(params.device_id);
      return { ok: true, reason: null, device: summarizeDevice(device) };
    }

    const wanted = params.device?.trim();
    if (!wanted) {
      return { ok: false, reason: "missing_device", note: "Provide device_id or device name." };
    }

    const matches = getResults(await this.listDevices({ q: wanted, limit: 20 }));
    const exact = matches
      .map(summarizeDevice)
      .filter((item) => [item.name, item.display].some((candidate) => typeof candidate === "string" && candidate.trim().toLowerCase() === wanted.toLowerCase()));

    if (exact.length === 1) return { ok: true, reason: null, device: exact[0] };
    if (exact.length > 1) return { ok: false, reason: "ambiguous_device", candidates: exact };

    return {
      ok: false,
      reason: "device_not_found",
      candidates: matches.map(summarizeDevice),
    };
  }

  private async getJson(path: string) {
    return this.requestJson("GET", path);
  }

  private async optionsJson(path: string) {
    return this.requestJson("OPTIONS", path);
  }

  private async patchJson(path: string, body: unknown) {
    return this.requestJson("PATCH", path, body);
  }

  private async tryGetJson(path: string) {
    try {
      return await this.getJson(path);
    } catch {
      return null;
    }
  }

  private async requestJson(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS", path: string, body?: unknown) {
    const url = new URL(path, this.baseUrl);
    const transport = url.protocol === "https:" ? https : url.protocol === "http:" ? http : null;
    if (!transport) throw new Error(`Unsupported NetBox URL protocol: ${url.protocol}`);
    const agent = url.protocol === "https:" ? new https.Agent({ rejectUnauthorized: this.verifyTls }) : undefined;
    const requestBody = body === undefined ? undefined : Buffer.from(JSON.stringify(body));

    const responseBody = await new Promise<string>((resolve, reject) => {
      const req = transport.request(
        url,
        {
          method,
          agent,
          headers: {
            Accept: "application/json",
            ...(requestBody ? { "Content-Type": "application/json", "Content-Length": String(requestBody.length) } : {}),
            Authorization: `Token ${this.token}`,
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            const status = res.statusCode ?? 0;
            if (status < 200 || status >= 300) {
              reject(new Error(`NetBox API ${status}: ${truncate(text)}`));
              return;
            }
            if (text.trim() === "") {
              resolve("null");
              return;
            }
            resolve(text);
          });
        },
      );
      req.on("error", reject);
      req.setTimeout(30000, () => req.destroy(new Error("NetBox request timed out after 30s")));
      if (requestBody) req.write(requestBody);
      req.end();
    });

    try {
      return JSON.parse(responseBody) as unknown;
    } catch (error) {
      throw new Error(`NetBox returned invalid JSON: ${String(error)}`);
    }
  }
}

function clampLimit(limit: number) {
  return Math.max(1, Math.min(200, Math.trunc(limit)));
}

function clampFieldLimit(limit: number) {
  return Math.max(1, Math.min(500, Math.trunc(limit)));
}

function clampDepth(depth: number) {
  return Math.max(0, Math.min(3, Math.trunc(depth)));
}

export function normalizeApiPath(path: string) {
  const raw = path.trim();
  if (!raw) throw new Error("path must not be empty");

  if (/^https?:\/\//i.test(raw)) {
    const parsed = new URL(raw);
    if (!parsed.pathname.startsWith("/api/")) {
      throw new Error("Only NetBox /api/ endpoints are allowed");
    }
    const pathname = parsed.pathname.endsWith("/") ? parsed.pathname : `${parsed.pathname}/`;
    return `${pathname}${parsed.search}`;
  }

  const [pathnameRaw, search = ""] = raw.split("?", 2);
  const pathnameWithLeadingSlash = pathnameRaw.startsWith("/") ? pathnameRaw : `/${pathnameRaw}`;
  const apiPath = pathnameWithLeadingSlash.startsWith("/api/")
    ? pathnameWithLeadingSlash
    : `/api/${pathnameWithLeadingSlash.replace(/^\/+/, "")}`;
  const normalizedPath = apiPath.endsWith("/") ? apiPath : `${apiPath}/`;
  return search ? `${normalizedPath}?${search}` : normalizedPath;
}

function appendQueryString(path: string, query: string) {
  return path.includes("?") ? `${path}&${query}` : `${path}?${query}`;
}

function buildQueryString(query: Record<string, unknown> | undefined) {
  if (!query || typeof query !== "object") return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    appendQueryParam(params, key, value);
  }
  return params.toString();
}

function appendQueryParam(params: URLSearchParams, key: string, value: unknown) {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    for (const item of value) appendQueryParam(params, key, item);
    return;
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    params.append(key, String(value));
    return;
  }
  params.append(key, JSON.stringify(value));
}

export function isApiPathAllowed(path: string, allowedPrefixes: string[]) {
  const normalizedPath = normalizeApiPath(path).split("?", 1)[0] ?? "";
  return allowedPrefixes.some((prefix) => {
    const normalizedPrefix = normalizeApiPath(prefix).split("?", 1)[0] ?? "";
    return normalizedPath.startsWith(normalizedPrefix);
  });
}

export function normalizeAddress(address: string) {
  return address.includes("/") ? address : `${address}/32`;
}

function isUsableHostAddress(address: string, prefix?: string) {
  if (!prefix) return true;
  const host = address.split("/")[0] ?? "";
  const parsed = parsePrefix(prefix);
  if (!parsed || parsed.mask >= 31) return true;
  const hostInt = ipv4ToInt(host);
  if (hostInt === null) return true;
  const broadcastInt = parsed.networkInt + parsed.size - 1;
  return hostInt !== parsed.networkInt && hostInt !== broadcastInt;
}

export function parsePrefix(prefix: string) {
  const [inputIp, maskText] = prefix.split("/");
  const mask = Number(maskText);
  if (!inputIp || !Number.isInteger(mask) || mask < 0 || mask > 32) return null;
  const inputInt = ipv4ToInt(inputIp);
  if (inputInt === null) return null;
  const maskBits = mask === 0 ? 0 : (0xffffffff << (32 - mask)) >>> 0;
  const networkInt = (inputInt & maskBits) >>> 0;
  const networkIp = intToIpv4(networkInt);
  const size = 2 ** (32 - mask);
  return { networkIp, mask, networkInt, size };
}

function withPrefixMask(ip: string, prefix: string) {
  const parsed = parsePrefix(prefix);
  return parsed ? `${ip}/${parsed.mask}` : ip;
}

export function enumerateUsableHosts(prefix: string, maxCount = 4096) {
  const parsed = parsePrefix(prefix);
  if (!parsed || !Number.isFinite(maxCount) || maxCount < 1) return [];
  const result: string[] = [];
  const start = parsed.mask === 32 ? parsed.networkInt : parsed.mask === 31 ? parsed.networkInt : parsed.networkInt + 1;
  const end = parsed.mask === 32 ? parsed.networkInt : parsed.mask === 31 ? parsed.networkInt + 1 : parsed.networkInt + parsed.size - 2;
  for (let value = start; value <= end && result.length < maxCount; value += 1) {
    result.push(intToIpv4(value));
  }
  return result;
}

function ipv4ToInt(ip: string) {
  const parts = ip.split(".").map((x) => Number(x));
  if (parts.length !== 4 || parts.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null;
  return (((parts[0] * 256 + parts[1]) * 256 + parts[2]) * 256 + parts[3]) >>> 0;
}

function intToIpv4(value: number) {
  return [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join(".");
}

function getResults(data: unknown) {
  return Array.isArray((data as { results?: unknown[] })?.results) ? ((data as { results?: unknown[] }).results ?? []) : [];
}

function firstId(data: unknown) {
  const first = getResults(data)[0] as { id?: unknown } | undefined;
  return typeof first?.id === "number" ? first.id : undefined;
}

function firstDisplay(data: unknown) {
  const first = getResults(data)[0] as { display?: unknown; name?: unknown } | undefined;
  if (typeof first?.display === "string" && first.display) return first.display;
  if (typeof first?.name === "string" && first.name) return first.name;
  return undefined;
}

function summarizeResults(data: unknown) {
  return getResults(data).map((item) => {
    const row = item as { id?: unknown; display?: unknown; name?: unknown };
    return {
      id: typeof row.id === "number" ? row.id : null,
      display: typeof row.display === "string" ? row.display : typeof row.name === "string" ? row.name : null,
    };
  });
}

export function buildPowerDrawPatch(params: { allocated_draw?: number | null; maximum_draw?: number | null }) {
  const patch: { allocated_draw?: number | null; maximum_draw?: number | null } = {};
  if (Object.prototype.hasOwnProperty.call(params, "allocated_draw")) patch.allocated_draw = params.allocated_draw ?? null;
  if (Object.prototype.hasOwnProperty.call(params, "maximum_draw")) patch.maximum_draw = params.maximum_draw ?? null;
  if (!Object.prototype.hasOwnProperty.call(patch, "allocated_draw") && !Object.prototype.hasOwnProperty.call(patch, "maximum_draw")) {
    throw new Error("At least one of allocated_draw or maximum_draw must be provided");
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value !== null && (!Number.isFinite(value) || value < 0 || !Number.isInteger(value))) {
      throw new Error(`${key} must be a non-negative integer watt value or null`);
    }
  }
  return patch;
}

export function splitPowerDrawPatch(patch: { allocated_draw?: number | null; maximum_draw?: number | null }, count: number, index: number) {
  const result: { allocated_draw?: number | null; maximum_draw?: number | null } = {};
  if (Object.prototype.hasOwnProperty.call(patch, "allocated_draw")) result.allocated_draw = splitNullableWatts(patch.allocated_draw, count, index);
  if (Object.prototype.hasOwnProperty.call(patch, "maximum_draw")) result.maximum_draw = splitNullableWatts(patch.maximum_draw, count, index);
  return result;
}

function splitNullableWatts(value: number | null | undefined, count: number, index: number) {
  if (value === null || value === undefined) return value ?? null;
  const base = Math.floor(value / count);
  const remainder = value % count;
  return base + (index < remainder ? 1 : 0);
}

function summarizePowerPort(item: unknown) {
  const row = item as {
    id?: unknown;
    name?: unknown;
    display?: unknown;
    device?: { id?: unknown; name?: unknown; display?: unknown } | unknown;
    allocated_draw?: unknown;
    maximum_draw?: unknown;
    type?: { value?: unknown; label?: unknown } | string | null;
    url?: unknown;
  };
  const device = row.device as { id?: unknown; name?: unknown; display?: unknown } | undefined;
  return {
    id: typeof row.id === "number" ? row.id : null,
    name: typeof row.name === "string" ? row.name : typeof row.display === "string" ? row.display : null,
    device: {
      id: typeof device?.id === "number" ? device.id : null,
      name: typeof device?.name === "string" ? device.name : typeof device?.display === "string" ? device.display : null,
    },
    allocated_draw: typeof row.allocated_draw === "number" ? row.allocated_draw : null,
    maximum_draw: typeof row.maximum_draw === "number" ? row.maximum_draw : null,
    type: typeof row.type === "string" ? row.type : nestedLabel(row.type),
    url: typeof row.url === "string" ? row.url : null,
  };
}

function summarizeOptionsDocument(
  options: unknown,
  params: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; includeReadOnly: boolean; fieldLimit: number; maxDepth: number },
) {
  const row = isRecord(options) ? options : {};
  const actions = isRecord(row.actions) ? row.actions : {};
  const actionNames = Object.keys(actions).sort();
  const chosenActionSource = params.method ? resolveActionSchemaSource(actions, params.method) : null;
  const chosenAction = chosenActionSource ? actions[chosenActionSource] : undefined;
  return {
    name: typeof row.name === "string" ? row.name : null,
    description: typeof row.description === "string" ? row.description : null,
    renders: Array.isArray(row.renders) ? row.renders : [],
    parses: Array.isArray(row.parses) ? row.parses : [],
    available_methods: actionNames,
    selected_method: params.method ?? null,
    selected_method_schema_source: chosenActionSource,
    selected_method_fields: params.method
      ? summarizeActionFields(chosenAction, {
          includeReadOnly: params.includeReadOnly,
          fieldLimit: params.fieldLimit,
          maxDepth: params.maxDepth,
        })
      : null,
  };
}

type NetboxActionFieldSummary = {
  field: string;
  type: string | null;
  label: string | null;
  required: boolean;
  read_only: boolean;
  nullable: boolean;
  max_length: number | null;
  choices_count: number;
  children: NetboxActionFieldSummaryResult | null;
};

type NetboxActionFieldSummaryResult = {
  available: boolean;
  total_fields: number;
  returned_fields: number;
  truncated: boolean;
  fields: NetboxActionFieldSummary[];
};

function summarizeActionFields(
  action: unknown,
  params: { includeReadOnly: boolean; fieldLimit: number; maxDepth: number },
): NetboxActionFieldSummaryResult {
  if (!isRecord(action)) {
    return {
      available: false,
      total_fields: 0,
      returned_fields: 0,
      truncated: false,
      fields: [],
    };
  }

  const entries = Object.entries(action).filter(([, value]) => {
    if (params.includeReadOnly) return true;
    return !isRecord(value) || value.read_only !== true;
  });
  const sliced = entries.slice(0, params.fieldLimit);

  return {
    available: true,
    total_fields: entries.length,
    returned_fields: sliced.length,
    truncated: entries.length > sliced.length,
    fields: sliced.map(([field, schema]) => summarizeFieldSchema(field, schema, params.maxDepth)),
  };
}

function summarizeFieldSchema(field: string, schema: unknown, depth: number): NetboxActionFieldSummary {
  const row = isRecord(schema) ? schema : {};
  const choices = Array.isArray(row.choices) ? row.choices : [];
  const children = isRecord(row.children) ? row.children : null;
  return {
    field,
    type: typeof row.type === "string" ? row.type : null,
    label: typeof row.label === "string" ? row.label : null,
    required: row.required === true,
    read_only: row.read_only === true,
    nullable: row.nullable === true,
    max_length: typeof row.max_length === "number" ? row.max_length : null,
    choices_count: choices.length,
    children: depth > 0 && children
      ? summarizeActionFields(children, {
          includeReadOnly: true,
          fieldLimit: 25,
          maxDepth: depth - 1,
        })
      : null,
  };
}

export function inspectRequestBody(params: { method: "POST" | "PUT" | "PATCH" | "DELETE"; body: unknown; actionSchema: unknown }) {
  const actionSchema = isRecord(params.actionSchema) ? params.actionSchema : null;
  const body = params.body;
  const topLevelKeys = isRecord(body) ? Object.keys(body) : [];
  const unknownFields = actionSchema ? topLevelKeys.filter((key) => !Object.prototype.hasOwnProperty.call(actionSchema, key)) : [];
  const readOnlyFields = actionSchema
    ? topLevelKeys.filter((key) => isRecord(actionSchema[key]) && actionSchema[key].read_only === true)
    : [];
  const requiredMissing = actionSchema && isRecord(body) && (params.method === "POST" || params.method === "PUT")
    ? Object.entries(actionSchema)
        .filter(([, value]) => isRecord(value) && value.required === true && value.read_only !== true)
        .map(([key]) => key)
        .filter((key) => !Object.prototype.hasOwnProperty.call(body, key))
    : [];

  const bodyType = body === undefined ? "undefined" : body === null ? "null" : Array.isArray(body) ? "array" : typeof body;
  const bodyShapeAllowed = params.method === "DELETE" ? body === undefined || body === null : isRecord(body);

  return {
    has_schema: Boolean(actionSchema),
    body_type: bodyType,
    top_level_keys: topLevelKeys,
    unknown_fields: unknownFields,
    read_only_fields: readOnlyFields,
    required_missing: requiredMissing,
    allowed:
      Boolean(actionSchema) &&
      bodyShapeAllowed &&
      unknownFields.length === 0 &&
      readOnlyFields.length === 0 &&
      requiredMissing.length === 0,
  };
}

function summarizeValidationIssues(validation: {
  unknown_fields?: string[];
  read_only_fields?: string[];
  required_missing?: string[];
}) {
  const chunks = [] as string[];
  if (validation.unknown_fields && validation.unknown_fields.length > 0) {
    chunks.push(`unknown_fields=${validation.unknown_fields.join(",")}`);
  }
  if (validation.read_only_fields && validation.read_only_fields.length > 0) {
    chunks.push(`read_only_fields=${validation.read_only_fields.join(",")}`);
  }
  if (validation.required_missing && validation.required_missing.length > 0) {
    chunks.push(`required_missing=${validation.required_missing.join(",")}`);
  }
  return chunks.join("; ") || "unknown validation error";
}

function getActionSchema(options: unknown, method: "POST" | "PUT" | "PATCH" | "DELETE") {
  if (!isRecord(options) || !isRecord(options.actions)) return null;
  const actions = options.actions;
  if (method === "DELETE") return actions.DELETE ? {} : null;
  const sourceMethod = resolveActionSchemaSource(actions, method);
  return sourceMethod ? actions[sourceMethod] ?? null : null;
}

function resolveActionSchemaSource(actions: Record<string, any>, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE") {
  if (actions[method]) return method;
  if (method === "PATCH" && actions.PUT) return "PUT";
  return null;
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function summarizeDevice(item: unknown) {
  const row = item as {
    id?: unknown;
    name?: unknown;
    display?: unknown;
    site?: { name?: unknown; display?: unknown } | unknown;
    rack?: { name?: unknown; display?: unknown } | unknown;
    location?: { name?: unknown; display?: unknown } | unknown;
    status?: { label?: unknown } | unknown;
    device_type?: { model?: unknown; display?: unknown } | unknown;
    role?: { name?: unknown; display?: unknown } | unknown;
    url?: unknown;
  };
  return {
    id: typeof row.id === "number" ? row.id : null,
    name: typeof row.name === "string" ? row.name : null,
    display: typeof row.display === "string" ? row.display : typeof row.name === "string" ? row.name : null,
    site: nestedName(row.site),
    location: nestedName(row.location),
    rack: nestedName(row.rack),
    status: nestedLabel(row.status),
    role: nestedName(row.role),
    model: nestedModel(row.device_type),
    url: typeof row.url === "string" ? row.url : null,
  };
}

function summarizeAssetMatches(items: unknown[]) {
  return items.map((item) => {
    const row = item as {
      id?: unknown;
      name?: unknown;
      display?: unknown;
      status?: { label?: unknown } | unknown;
      site?: { name?: unknown; display?: unknown } | unknown;
      device_type?: { model?: unknown; display?: unknown } | unknown;
      role?: { name?: unknown; display?: unknown } | unknown;
      primary_ip4?: { address?: unknown } | unknown;
      primary_ip?: { address?: unknown } | unknown;
      cluster?: { name?: unknown; display?: unknown } | unknown;
    };
    return {
      id: typeof row.id === "number" ? row.id : null,
      name: typeof row.name === "string" ? row.name : typeof row.display === "string" ? row.display : null,
      status: nestedLabel(row.status),
      site: nestedName(row.site),
      role: nestedName(row.role),
      model: nestedModel(row.device_type),
      cluster: nestedName(row.cluster),
      primary_ip: nestedAddress(row.primary_ip4) ?? nestedAddress(row.primary_ip),
    };
  });
}

function summarizeIpMatches(items: unknown[]) {
  return items.map((item) => {
    const row = item as {
      id?: unknown;
      address?: unknown;
      display?: unknown;
      status?: { label?: unknown } | unknown;
      assigned_object?: { display?: unknown; name?: unknown; device?: { name?: unknown } } | unknown;
      dns_name?: unknown;
    };
    return {
      id: typeof row.id === "number" ? row.id : null,
      address: typeof row.address === "string" ? row.address : typeof row.display === "string" ? row.display : null,
      status: nestedLabel(row.status),
      dns_name: typeof row.dns_name === "string" ? row.dns_name : null,
      assigned_object: nestedAssigned(row.assigned_object),
    };
  });
}

function firstReachableIpCandidate(ipMatches: unknown[], deviceMatches: unknown[], virtualMachineMatches: unknown[]) {
  for (const item of ipMatches) {
    const row = item as { address?: unknown };
    if (typeof row.address === "string") return row.address.split("/")[0] ?? null;
  }
  for (const item of [...deviceMatches, ...virtualMachineMatches]) {
    const row = item as { primary_ip4?: unknown; primary_ip?: unknown };
    const candidate = nestedAddress(row.primary_ip4) ?? nestedAddress(row.primary_ip);
    if (candidate) return candidate.split("/")[0] ?? null;
  }
  return null;
}

async function probeAddress(address: string, timeoutSeconds: number) {
  const pingArgs = ["-c", "1", "-W", String(timeoutSeconds), address];
  const ncArgs = ["-zvw", String(timeoutSeconds), address, "22"];
  const [ping, tcp22] = await Promise.all([
    runCommand("ping", pingArgs),
    runCommand("nc", ncArgs),
  ]);
  return {
    checked_address: address,
    ping,
    tcp_22: tcp22,
  };
}

async function runCommand(command: string, args: string[]) {
  try {
    await execFileAsync(command, args, { timeout: 15000 });
    return { ok: true, reason: null };
  } catch (error) {
    const err = error as { code?: string | number; killed?: boolean };
    if (err.code === "ENOENT") return { ok: false, reason: "command_missing" };
    if (err.killed) return { ok: false, reason: "timeout" };
    return { ok: false, reason: typeof err.code === "number" || typeof err.code === "string" ? String(err.code) : "failed" };
  }
}

function nestedLabel(value: unknown) {
  const row = value as { label?: unknown } | undefined;
  return typeof row?.label === "string" ? row.label : null;
}

function nestedName(value: unknown) {
  const row = value as { name?: unknown; display?: unknown } | undefined;
  if (typeof row?.name === "string") return row.name;
  if (typeof row?.display === "string") return row.display;
  return null;
}

function nestedModel(value: unknown) {
  const row = value as { model?: unknown; display?: unknown } | undefined;
  if (typeof row?.model === "string") return row.model;
  if (typeof row?.display === "string") return row.display;
  return null;
}

function nestedAddress(value: unknown) {
  const row = value as { address?: unknown } | undefined;
  return typeof row?.address === "string" ? row.address : null;
}

function nestedAssigned(value: unknown) {
  const row = value as { display?: unknown; name?: unknown; device?: { name?: unknown } } | undefined;
  if (typeof row?.display === "string") return row.display;
  if (typeof row?.name === "string") return row.name;
  if (typeof row?.device?.name === "string") return row.device.name;
  return null;
}

function chooseExactDisplay(data: unknown, wanted?: string) {
  if (!wanted) return undefined;
  const normalizedWanted = wanted.trim().toLowerCase();
  return summarizeResults(data).find((row) => (row.display ?? "").trim().toLowerCase() === normalizedWanted);
}

function filterExactDeviceMatches(data: unknown, name?: string) {
  if (!name) return [];
  const wanted = name.trim().toLowerCase();
  return getResults(data)
    .filter((item) => {
      const row = item as { name?: unknown; display?: unknown };
      const candidate = typeof row.name === "string" ? row.name : typeof row.display === "string" ? row.display : "";
      return candidate.trim().toLowerCase() === wanted;
    })
    .map((item) => {
      const row = item as { id?: unknown; display?: unknown; name?: unknown };
      return {
        id: typeof row.id === "number" ? row.id : null,
        display: typeof row.display === "string" ? row.display : typeof row.name === "string" ? row.name : null,
      };
    });
}

function truncate(text: string, max = 500) {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}
