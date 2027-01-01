// A 20-second check of how busy Discord is while you use it. Does nothing outside the test.
import { intercept } from "@api/flux";
import { startProfile, stopProfile, takeSlice } from "@api/profile";
import { findByStoreName } from "@metro";
import { BUILD } from "../../_core/napatc1updater/build";
import { groupStats } from "./group";
import { insideReport, insideSlice, startInside, stopInside } from "./inside";
import { batterySettings } from "./storage";
import { pluginInstances, usePluginSettings } from "@plugins";

const SECONDS = 20;
const TICK = 50;
let cancel: (() => void) | null = null;

export interface TestResult { text: string; busy: number; freezes: number; worst: number; }

function voiceState(): string {
    try {
        const store: any = findByStoreName("RTCConnectionStore");
        return `${store?.getState?.() ?? "unknown"}${store?.getChannelId?.() ? " (in a channel)" : " (no channel)"}`;
    } catch {
        return "unknown";
    }
}

export function runTest(): Promise<TestResult> {
    cancel?.();
    return new Promise(resolve => {
        const counts: Record<string, number> = {};
        const slow: string[] = [];
        let recent: string[] = [];
        let events = 0, late = 0, freezes = 0, worst = 0;
        const began = Date.now();
        let last = began;
        const off = intercept(e => {
            events++;
            if (recent.length < 40) recent.push(e.type);
            counts[e.type] = (counts[e.type] ?? 0) + 1;
            return undefined;
        });
        startProfile();
        startInside();
        const held = groupStats.held, sent = groupStats.sent;
        // a timer that should tick every 50 ms: any extra wait means Discord was too busy to answer
        const timer = setInterval(() => {
            const now = Date.now();
            const extra = Math.max(0, now - last - TICK);
            last = now;
            // ignore small jitter; a gap over 5 s means the app was in the background
            const during = [...new Set(recent)].slice(0, 4).join("+") || "drawing";
            recent = [];
            const who = takeSlice();
            const part = insideSlice();
            if (extra > 5000) return;
            if (extra > 8) late += extra;
            if (extra > 100) {
                freezes++;
                if (slow.length < 10) slow.push(`${extra}ms ${during}${part ? ` {${part}}` : ""}${who ? ` [${who}]` : ""}`);
            }
            worst = Math.max(worst, extra);
            if (now - began >= SECONDS * 1000) finish();
        }, TICK);
        const stop = cancel = () => {
            clearInterval(timer);
            off();
            stopProfile();
            stopInside();
            if (cancel === stop) cancel = null;
        };
        function finish() {
            const plugins = stopProfile();
            const discord = insideReport();
            stop();
            const seconds = (Date.now() - began) / 1000;
            const busy = Math.min(100, Math.round(late / seconds / 10));
            const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${n}x ${k}`);
            const { settings } = usePluginSettings.getState();
            const on = [...pluginInstances.keys()].filter(id => !id.startsWith("core") && settings[id]?.enabled);
            resolve({
                busy, freezes, worst,
                text: [
                    `Battery Saver test · ${Math.round(seconds)}s · busy ${busy}% · freezes ${freezes} · longest ${worst} ms · ${Math.round(events / seconds)} events/s`,
                    `freezes: ${slow.join(", ") || "none"}`,
                    ...discord,
                    `grouped: ${groupStats.held - held} updates into ${groupStats.sent - sent} · no animations ${batterySettings.noMotion} · group ${batterySettings.group}`,
                    `plugin time: ${plugins.times.join(", ") || "none"}`,
                    `full searches: ${plugins.searches.join(", ") || "none"}`,
                    `build: ${BUILD}`,
                    `voice: ${voiceState()}`,
                    `top events: ${top.join(", ")}`,
                    `plugins on (${on.length}): ${on.join(", ")}`,
                ].join("\n"),
            });
        }
    });
}

export const stopTest = () => cancel?.();
export const isTesting = () => !!cancel;
export const TEST_SECONDS = SECONDS;
