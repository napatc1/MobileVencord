// Switches on Discord's own "reduced motion" setting: no slide and bounce animations, and GIFs, emoji and stickers wait for a tap.
// It's only set once, so changing it later in Discord's Accessibility settings wins.
import { findByProps, findByStoreName } from "@metro";
import { FluxDispatcher } from "@metro/common";

import { batterySettings } from "./storage";

const current = (): string | undefined => (findByStoreName("AccessibilityStore") as any)?.rawPrefersReducedMotion;

function set(value: string) {
    const actions: any = findByProps("setPrefersReducedMotion");
    if (typeof actions?.setPrefersReducedMotion === "function") actions.setPrefersReducedMotion(value);
    else FluxDispatcher.dispatch({ type: "ACCESSIBILITY_SET_PREFERS_REDUCED_MOTION", prefersReducedMotion: value } as any);
}

export function applyCalm() {
    if (!batterySettings.noMotion || batterySettings.motionBefore) return;
    const now = current();
    if (!now) return;
    batterySettings.motionBefore = now;
    if (now !== "reduce") set("reduce");
}

/** After Discord has loaded its settings: make the motion setting match the switch. */
export const syncCalm = () => batterySettings.noMotion ? applyCalm() : undoCalm();

export function undoCalm() {
    const before = batterySettings.motionBefore;
    if (!before) return;
    batterySettings.motionBefore = "";
    if (before !== "reduce" && current() === "reduce") set(before);
}
