import { createPluginStore } from "@api/storage";

export const { useStore: useBatterySettings, settings: batterySettings } = createPluginStore<{ still: boolean; }>("napatc1.batterysaver", { still: true });
