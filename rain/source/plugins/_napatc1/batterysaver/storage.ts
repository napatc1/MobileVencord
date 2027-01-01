import { createPluginStore } from "@api/storage";

export const { useStore: useBatterySettings, settings: batterySettings } = createPluginStore<{
    still: boolean;
    /** Discord's own reduced motion setting, switched on for you. */
    calm: boolean;
    /** What that setting was before we touched it. Empty = we haven't. */
    motionBefore: string;
    /** Collect online status and typing updates and show them together. */
    group: boolean;
}>("napatc1.batterysaver", { still: true, calm: true, motionBefore: "", group: true });
