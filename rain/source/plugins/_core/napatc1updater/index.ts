// napatc1's build: checks for a new version of this bundle, downloads it in the background and says when it's ready.
import UpdateModule from "@api/native/modules/update";
import { showToast } from "@api/ui/toasts";
import { ReactNative } from "@metro/common";
import { definePlugin } from "@plugins";

import { BUILD } from "./build";

const VERSION_URL = "https://mobilevencord.onrender.com/rain/version.txt";
const EVERY = 20 * 60_000;
const DOWNLOAD_TIME = 12_000; // the download runs by itself and doesn't say when it's done
let timer: any = null, toastTimer: any = null;
let sub: any = null;
let checkedAt = 0;
let told = "";
let readyAt = 0;

/** "current": this is the newest build. "ready": a newer one is downloaded. */
export const isUpdateReady = () => !!told && Date.now() >= readyAt;

async function newestBuild(): Promise<string> {
    const res = await fetch(`${VERSION_URL}?t=${Date.now()}`);
    const text = res.ok ? (await res.text()).trim() : "";
    if (!/^[\w.-]{1,40}$/.test(text)) throw new Error("couldn't read the newest version");
    return text;
}

async function download(newest: string) {
    await UpdateModule.nativeDownload(); // only starts the download
    told = newest;
    readyAt = Date.now() + DOWNLOAD_TIME;
}

/** For the button on the My Plugins page. */
export async function updateNow(): Promise<"current" | "ready"> {
    const newest = await newestBuild();
    if (newest === BUILD) return "current";
    if (newest !== told) await download(newest);
    clearTimeout(toastTimer); // the page shows it's ready
    const wait = readyAt - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    return "ready";
}

async function check() {
    if (Date.now() - checkedAt < EVERY) return;
    checkedAt = Date.now();
    try {
        const newest = await newestBuild();
        if (newest === BUILD || newest === told) return;
        await download(newest);
        toastTimer = setTimeout(() => showToast("New Rain build ready. Restart in Settings > My Plugins, or close and reopen Rain"), DOWNLOAD_TIME);
    } catch { }
}

export default definePlugin({
    name: "napatc1 Build Updater",
    description: "Keeps napatc1's Rain build up to date and tells you when to reopen the app.",
    author: [{ name: "napatc1", id: 0n }] as any,
    id: "core.napatc1updater",
    version: "1.2.0",
    start() {
        checkedAt = 0;
        timer = setTimeout(check, 10_000);
        sub = ReactNative.AppState.addEventListener("change", (s: string) => { if (s === "active") check(); });
    },
    stop() {
        clearTimeout(timer);
        clearTimeout(toastTimer);
        sub?.remove?.();
        sub = null;
    },
});
