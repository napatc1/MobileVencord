// napatc1's build: checks for a new version of this bundle, downloads it in the background and says when it's ready.
import UpdateModule from "@api/native/modules/update";
import { showToast } from "@api/ui/toasts";
import { ReactNative } from "@metro/common";
import { definePlugin } from "@plugins";

import { BUILD } from "./build";

const VERSION_URL = "https://mobilevencord.onrender.com/rain/version.txt";
const EVERY = 20 * 60_000;
let timer: any = null, toastTimer: any = null;
let sub: any = null;
let checkedAt = 0;
let told = "";

async function check() {
    if (Date.now() - checkedAt < EVERY) return;
    checkedAt = Date.now();
    try {
        const res = await fetch(`${VERSION_URL}?t=${checkedAt}`);
        const newest = res.ok ? (await res.text()).trim() : "";
        if (!newest || newest.length > 40 || newest === BUILD || newest === told) return;
        await UpdateModule.nativeDownload(); // only starts the download
        told = newest;
        toastTimer = setTimeout(() => showToast("New Rain build ready: close Rain fully and open it again"), 12_000);
    } catch { }
}

export default definePlugin({
    name: "napatc1 Build Updater",
    description: "Keeps napatc1's Rain build up to date and tells you when to reopen the app.",
    author: [{ name: "napatc1", id: 0n }] as any,
    id: "core.napatc1updater",
    version: "1.1.0",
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
