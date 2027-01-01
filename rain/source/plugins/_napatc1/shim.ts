// Runs napatc1's Kettu plugins inside Rain: gives each one the small part of Kettu's
// `vendetta` API it uses, built from Rain's own APIs, and saves its settings to a file.
import { findAssetId } from "@api/assets";
import { fileExists, readFile, writeFile } from "@api/native/fs";
import { patcherFor } from "@api/profile";
import { showCustomAlert } from "@api/ui/alerts";
import { showToast } from "@api/ui/toasts";
import { findByProps, findByStoreName } from "@metro";
import { clipboard, FluxDispatcher, React, ReactNative } from "@metro/common";
import { exportsByPath, onPathLoaded } from "@metro/internals/paths";

type KettuPlugin = { onLoad?: () => void; onUnload?: () => void; settings?: any; health?: () => Health; };
/** One line for the My Plugins page. */
export type Health = { ok: boolean; text: string; };

const author = [{ name: "napatc1", id: 0n }];

/** @param standDown return a reason to stay idle (e.g. another plugin already does this job) */
export function kettuPlugin(id: string, name: string, description: string, factory: (vendetta: any) => KettuPlugin, standDown?: () => string | null) {
    const file = `plugins/napatc1-${id}.json`;
    const data: Record<string, any> = {};
    let saveTimer: any = null;
    const save = () => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            saveTimer = null;
            writeFile(file, JSON.stringify(data)).catch(() => { });
        }, 300);
    };
    const storage = new Proxy(data, {
        set(target, key: string, value) {
            if (target[key] === value) return true; // nothing changed: don't write the file again
            target[key] = value;
            save();
            return true;
        },
        deleteProperty(target, key: string) {
            delete target[key];
            save();
            return true;
        },
    });

    let instance: KettuPlugin | null = null;
    const make = () => factory({
        metro: {
            get modules() { return (window as any).modules; },
            common: { React, ReactNative, FluxDispatcher, clipboard },
            findByProps,
            findByStoreName,
            byPath: exportsByPath,
            onPath: onPathLoaded,
        },
        patcher: patcherFor(id),
        plugin: { storage, id: `napatc1.${id}`, manifest: {} },
        ui: {
            toasts: { showToast: (m: string) => showToast(m) },
            alerts: { showCustomAlert },
            assets: { getAssetIDByName: (n: string) => findAssetId(n) },
        },
        logger: { log: (...a: any[]) => console.log(`[${name}]`, ...a) },
    });

    function Settings() {
        const reason = standDown?.();
        if (reason) return React.createElement(ReactNative.Text, { style: { color: "#8592AD", fontSize: 15, lineHeight: 21, padding: 16 } }, reason);
        if (!instance) instance = make();
        const S = instance.settings;
        return S ? React.createElement(S) : null;
    }

    return {
        name,
        description,
        author,
        id: `napatc1.${id}`,
        version: "1.1.0",
        settings: Settings,
        /** What the My Plugins page shows while the plugin is on. */
        health(): Health | null {
            if (standDown?.()) return { ok: false, text: "Resting: another plugin does this job" };
            try { return instance?.health?.() ?? null; } catch { return null; }
        },
        async start() {
            if (standDown?.()) return;
            try {
                if (await fileExists(file)) Object.assign(data, JSON.parse(await readFile(file)));
            } catch { }
            instance = make();
            instance.onLoad?.();
        },
        stop() {
            try { instance?.onUnload?.(); } finally { instance = null; }
        },
    };
}
