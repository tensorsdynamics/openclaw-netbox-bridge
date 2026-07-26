import { Type } from "typebox";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { resolveConfiguredSecretInputString } from "openclaw/plugin-sdk/config-runtime";
import type { SecretInput } from "openclaw/plugin-sdk/secret-input";
import {
  NetboxClient,
  isApiPathAllowed,
  type NetboxApiDescribeParams,
  type NetboxApiMutateParams,
  type NetboxApiQueryParams,
  type NetboxBridgeConfig,
  type NetboxDeviceDraftParams,
  type NetboxDevicePresenceParams,
  type NetboxDevicePowerDrawUpdateParams,
  type NetboxListParams,
  type NetboxPowerDrawUpdateParams,
} from "./src/client.js";

function format(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    details: data,
  };
}

const ListParams = Type.Object({
  limit: Type.Optional(Type.Number({ minimum: 1, maximum: 200 })),
  offset: Type.Optional(Type.Number({ minimum: 0 })),
  q: Type.Optional(Type.String({ minLength: 1 })),
  status: Type.Optional(Type.String({ minLength: 1 })),
  site_id: Type.Optional(Type.Number({ minimum: 1 })),
  cluster_id: Type.Optional(Type.Number({ minimum: 1 })),
  tenant_id: Type.Optional(Type.Number({ minimum: 1 })),
  role_id: Type.Optional(Type.Number({ minimum: 1 })),
  device_type_id: Type.Optional(Type.Number({ minimum: 1 })),
  vm_role_id: Type.Optional(Type.Number({ minimum: 1 })),
  parent: Type.Optional(Type.String({ minLength: 1 })),
  vrf_id: Type.Optional(Type.Number({ minimum: 1 })),
}, { additionalProperties: false });

const IdParam = Type.Object({
  id: Type.Number({ minimum: 1 }),
}, { additionalProperties: false });

const PrefixAvailableParam = Type.Object({
  prefix_id: Type.Number({ minimum: 1 }),
  limit: Type.Optional(Type.Number({ minimum: 1, maximum: 200 })),
}, { additionalProperties: false });

const IpAvailabilityParam = Type.Object({
  address: Type.String({ minLength: 1 }),
  vrf_id: Type.Optional(Type.Number({ minimum: 1 })),
}, { additionalProperties: false });

const DeviceDraftParam = Type.Object({
  name: Type.Optional(Type.String({ minLength: 1 })),
  vendor: Type.Optional(Type.String({ minLength: 1 })),
  model: Type.Optional(Type.String({ minLength: 1 })),
  site: Type.Optional(Type.String({ minLength: 1 })),
  role: Type.Optional(Type.String({ minLength: 1 })),
  prefix: Type.Optional(Type.String({ minLength: 1 })),
  prefix_id: Type.Optional(Type.Number({ minimum: 1 })),
  vrf_id: Type.Optional(Type.Number({ minimum: 1 })),
  limit: Type.Optional(Type.Number({ minimum: 1, maximum: 200 })),
}, { additionalProperties: false });

const DevicePresenceParam = Type.Object({
  query: Type.String({ minLength: 1 }),
  timeout_seconds: Type.Optional(Type.Number({ minimum: 1, maximum: 10 })),
}, { additionalProperties: false });

const NullableWatts = Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]);

const PowerPortListParam = Type.Object({
  limit: Type.Optional(Type.Number({ minimum: 1, maximum: 200 })),
  offset: Type.Optional(Type.Number({ minimum: 0 })),
  q: Type.Optional(Type.String({ minLength: 1 })),
  name: Type.Optional(Type.String({ minLength: 1 })),
  device_id: Type.Optional(Type.Number({ minimum: 1 })),
  device: Type.Optional(Type.String({ minLength: 1 })),
}, { additionalProperties: false });

const PowerPortDrawUpdateParam = Type.Object({
  power_port_id: Type.Number({ minimum: 1 }),
  allocated_draw: Type.Optional(NullableWatts),
  maximum_draw: Type.Optional(NullableWatts),
  commit: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });

const DevicePowerDrawUpdateParam = Type.Object({
  device_id: Type.Optional(Type.Number({ minimum: 1 })),
  device: Type.Optional(Type.String({ minLength: 1 })),
  power_port_name: Type.Optional(Type.String({ minLength: 1 })),
  allocated_draw: Type.Optional(NullableWatts),
  maximum_draw: Type.Optional(NullableWatts),
  strategy: Type.Optional(Type.Union([Type.Literal("single_port"), Type.Literal("split_evenly"), Type.Literal("set_each_port")])),
  commit: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });

const NetboxApiPath = Type.String({ minLength: 1 });
const NetboxApiMethod = Type.Union([
  Type.Literal("GET"),
  Type.Literal("POST"),
  Type.Literal("PUT"),
  Type.Literal("PATCH"),
  Type.Literal("DELETE"),
]);

const NetboxApiDescribeParam = Type.Object({
  path: NetboxApiPath,
  method: Type.Optional(NetboxApiMethod),
  include_read_only: Type.Optional(Type.Boolean()),
  field_limit: Type.Optional(Type.Number({ minimum: 1, maximum: 500 })),
  max_depth: Type.Optional(Type.Number({ minimum: 0, maximum: 3 })),
}, { additionalProperties: false });

const NetboxApiQueryParam = Type.Object({
  path: NetboxApiPath,
  query: Type.Optional(Type.Record(Type.String(), Type.Any())),
}, { additionalProperties: false });

const NetboxApiMutateParam = Type.Object({
  path: NetboxApiPath,
  method: Type.Union([Type.Literal("POST"), Type.Literal("PUT"), Type.Literal("PATCH"), Type.Literal("DELETE")]),
  body: Type.Optional(Type.Unknown()),
  commit: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });

type NetboxPluginConfig = Partial<NetboxBridgeConfig> & {
  token?: SecretInput;
  enableGenericMutations?: boolean;
  allowedMutationPrefixes?: string[];
  enablePowerWrites?: boolean;
  enableReachabilityProbe?: boolean;
};

export default definePluginEntry({
  id: "netbox-bridge",
  name: "NetBox Bridge",
  description: "Bridge для NetBox в OpenClaw: read inventory, generic REST API surface и guarded write tools для power draw",
  register(api) {
    const cfg = api.pluginConfig as NetboxPluginConfig | undefined;
    const baseUrl = cfg?.baseUrl ?? process.env.NETBOX_BASE_URL;
    const verifyTls = cfg?.verifyTls ?? true;
    const defaultLimit = cfg?.defaultLimit ?? 20;
    const enableGenericMutations = cfg?.enableGenericMutations ?? false;
    const allowedMutationPrefixes = cfg?.allowedMutationPrefixes ?? [];
    const enablePowerWrites = cfg?.enablePowerWrites ?? false;
    const enableReachabilityProbe = cfg?.enableReachabilityProbe ?? false;

    if (!baseUrl) {
      api.logger.warn("netbox-bridge: baseUrl is missing; tools were not registered");
      return;
    }

    const configuredBaseUrl = baseUrl;

    async function getClient() {
      const tokenResolution = await resolveConfiguredSecretInputString({
        config: api.config,
        env: process.env,
        value: cfg?.token,
        path: "plugins.entries.netbox-bridge.config.token",
        unresolvedReasonStyle: "detailed",
      });
      const token = tokenResolution.value || process.env.NETBOX_TOKEN;
      if (!token) {
        throw new Error(
          `NetBox token is unavailable: ${tokenResolution.unresolvedRefReason || "configure token or NETBOX_TOKEN"}`,
        );
      }
      return new NetboxClient({
        baseUrl: configuredBaseUrl,
        token,
        verifyTls,
        defaultLimit,
      });
    }

    api.registerTool({
      name: "netbox_search_all",
      label: "NetBox, общий поиск",
      description: "Ищет по NetBox сразу устройства, ВМ и IP-адреса по строке q",
      parameters: Type.Object({
        q: Type.String({ minLength: 1 }),
        limit: Type.Optional(Type.Number({ minimum: 1, maximum: 200 })),
      }, { additionalProperties: false }),
      async execute(_id, params) {
        const input = params as { q: string; limit?: number };
        return format(await (await getClient()).searchAll(input.q, input.limit));
      },
    });

    api.registerTool({
      name: "netbox_describe_api",
      label: "NetBox, describe API endpoint",
      description: "Показывает, что NetBox разрешает на конкретном REST endpoint через OPTIONS: методы, поля, required/read-only и shape payload.",
      parameters: NetboxApiDescribeParam,
      async execute(_id, params) {
        return format(await (await getClient()).describeApi(params as NetboxApiDescribeParams));
      },
    });

    api.registerTool({
      name: "netbox_query_api",
      label: "NetBox, универсальный GET",
      description: "Универсальный read-only доступ к NetBox REST API. Работает по path вроде /api/dcim/devices/ или dcim/devices/646 с optional query object.",
      parameters: NetboxApiQueryParam,
      async execute(_id, params) {
        return format(await (await getClient()).queryApi(params as NetboxApiQueryParams));
      },
    });

    api.registerTool({
      name: "netbox_mutate_api",
      label: "NetBox, универсальный mutate",
      description: "Универсальный POST/PUT/PATCH/DELETE для NetBox REST API с guardrails и preview-first режимом. По умолчанию commit=false.",
      parameters: NetboxApiMutateParam,
      async execute(_id, params) {
        const input = params as NetboxApiMutateParams;
        if (input.commit && !enableGenericMutations) {
          throw new Error("Generic NetBox mutations are disabled. Set enableGenericMutations=true to allow committed writes.");
        }
        if (input.commit && !isApiPathAllowed(input.path, allowedMutationPrefixes)) {
          throw new Error("Mutation path is outside allowedMutationPrefixes.");
        }
        return format(await (await getClient()).mutateApi(input));
      },
    });

    api.registerTool({
      name: "netbox_list_devices",
      label: "NetBox, список устройств",
      description: "Список и поиск устройств NetBox по q/name, status, site, tenant, role и device type",
      parameters: ListParams,
      async execute(_id, params) {
        return format(await (await getClient()).listDevices(params as NetboxListParams));
      },
    });

    api.registerTool({
      name: "netbox_get_device",
      label: "NetBox, карточка устройства",
      description: "Карточка устройства NetBox по id",
      parameters: IdParam,
      async execute(_id, params) {
        return format(await (await getClient()).getDevice((params as { id: number }).id));
      },
    });

    api.registerTool({
      name: "netbox_list_power_ports",
      label: "NetBox, power ports устройства",
      description: "Показывает power ports NetBox и текущие allocated_draw/maximum_draw, можно фильтровать по device_id или имени устройства",
      parameters: PowerPortListParam,
      async execute(_id, params) {
        return format(await (await getClient()).listPowerPorts(params as NetboxListParams & { device?: string }));
      },
    });

    api.registerTool({
      name: "netbox_update_power_port_draw",
      label: "NetBox, изменить энергопотребление power port",
      description: "Preview/commit изменения allocated_draw и maximum_draw на конкретном power port. По умолчанию commit=false и запись в NetBox не выполняется.",
      parameters: PowerPortDrawUpdateParam,
      async execute(_id, params) {
        const input = params as NetboxPowerDrawUpdateParams;
        if (input.commit && !enablePowerWrites) {
          throw new Error("NetBox power writes are disabled. Set enablePowerWrites=true to allow committed writes.");
        }
        return format(await (await getClient()).updatePowerPortDraw(input));
      },
    });

    api.registerTool({
      name: "netbox_update_device_power_draw",
      label: "NetBox, изменить энергопотребление устройства",
      description: "Preview/commit изменения draw по устройству. Для нескольких БП требует power_port_name или strategy=split_evenly/set_each_port. По умолчанию commit=false.",
      parameters: DevicePowerDrawUpdateParam,
      async execute(_id, params) {
        const input = params as NetboxDevicePowerDrawUpdateParams;
        if (input.commit && !enablePowerWrites) {
          throw new Error("NetBox power writes are disabled. Set enablePowerWrites=true to allow committed writes.");
        }
        return format(await (await getClient()).updateDevicePowerDraw(input));
      },
    });

    api.registerTool({
      name: "netbox_list_virtual_machines",
      label: "NetBox, список ВМ",
      description: "Список и поиск виртуальных машин NetBox по q/name, cluster, tenant, role и status",
      parameters: ListParams,
      async execute(_id, params) {
        return format(await (await getClient()).listVirtualMachines(params as NetboxListParams));
      },
    });

    api.registerTool({
      name: "netbox_get_virtual_machine",
      label: "NetBox, карточка ВМ",
      description: "Карточка виртуальной машины NetBox по id",
      parameters: IdParam,
      async execute(_id, params) {
        return format(await (await getClient()).getVirtualMachine((params as { id: number }).id));
      },
    });

    api.registerTool({
      name: "netbox_list_ip_addresses",
      label: "NetBox, список IP",
      description: "Список и поиск IP-адресов NetBox по q/address, tenant и status",
      parameters: ListParams,
      async execute(_id, params) {
        return format(await (await getClient()).listIpAddresses(params as NetboxListParams));
      },
    });

    api.registerTool({
      name: "netbox_get_ip_address",
      label: "NetBox, карточка IP",
      description: "Карточка IP-адреса NetBox по id",
      parameters: IdParam,
      async execute(_id, params) {
        return format(await (await getClient()).getIpAddress((params as { id: number }).id));
      },
    });

    api.registerTool({
      name: "netbox_list_prefixes",
      label: "NetBox, список префиксов",
      description: "Список и поиск префиксов NetBox по q или parent, с optional VRF",
      parameters: ListParams,
      async execute(_id, params) {
        return format(await (await getClient()).listPrefixes(params as NetboxListParams));
      },
    });

    api.registerTool({
      name: "netbox_get_prefix",
      label: "NetBox, карточка префикса",
      description: "Карточка префикса NetBox по id",
      parameters: IdParam,
      async execute(_id, params) {
        return format(await (await getClient()).getPrefix((params as { id: number }).id));
      },
    });

    api.registerTool({
      name: "netbox_get_available_ips",
      label: "NetBox, свободные IP в префиксе",
      description: "Показывает несколько свободных IP внутри указанного префикса NetBox по prefix_id",
      parameters: PrefixAvailableParam,
      async execute(_id, params) {
        const input = params as { prefix_id: number; limit?: number };
        return format(await (await getClient()).getAvailableIpsForPrefix(input.prefix_id, input.limit));
      },
    });

    api.registerTool({
      name: "netbox_check_ip_availability",
      label: "NetBox, проверить IP",
      description: "Проверяет, свободен конкретный IP или уже занят в NetBox",
      parameters: IpAvailabilityParam,
      async execute(_id, params) {
        const input = params as { address: string; vrf_id?: number };
        return format(await (await getClient()).checkIpAvailability(input.address, input.vrf_id));
      },
    });

    api.registerTool({
      name: "netbox_prepare_device_draft",
      label: "NetBox, черновик новой железки",
      description: "Собирает черновик новой железки: ищет конфликт имени, подбирает свободные IP, площадку, роль, вендора и модель",
      parameters: DeviceDraftParam,
      async execute(_id, params) {
        return format(await (await getClient()).prepareDeviceDraft(params as NetboxDeviceDraftParams));
      },
    });

    api.registerTool({
      name: "netbox_check_device_presence",
      label: "NetBox, есть ли устройство и отвечает ли",
      description: "Ищет устройство или IP в NetBox и отдельно проверяет, отвечает ли найденный адрес",
      parameters: DevicePresenceParam,
      async execute(_id, params) {
        if (!enableReachabilityProbe) {
          throw new Error("Network reachability probes are disabled. Set enableReachabilityProbe=true to allow ping/TCP checks.");
        }
        return format(await (await getClient()).checkDevicePresence(params as NetboxDevicePresenceParams));
      },
    });
  },
});
