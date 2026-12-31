// Asks Discord's image server for the still version of animated avatars, icons and decorations.
// Only changes what this phone downloads and draws.
import { after } from "@api/patcher";
import { findByProps } from "@metro";

import { batterySettings } from "./storage";

const NAMES = ["getUserAvatarURL", "getUserAvatarSource", "getGuildMemberAvatarURL", "getGuildMemberAvatarURLSimple", "getGuildMemberAvatarSource",
    "getGuildIconURL", "getGuildIconSource", "getAvatarDecorationURL"];
let unpatches: (() => void)[] = [];

export function stillUrl(url: string): string {
    if (url.indexOf("discordapp") === -1) return url;
    return url
        .replace(/(\/a_[0-9a-f]+)\.gif/i, "$1.webp")
        .replace("animated=true", "animated=false")
        .replace("passthrough=true", "passthrough=false");
}

function still(res: any) {
    if (!batterySettings.still || !res) return res;
    if (typeof res === "string") return stillUrl(res);
    if (typeof res === "object" && typeof res.uri === "string") {
        const uri = stillUrl(res.uri);
        return uri === res.uri ? res : { ...res, uri };
    }
    return res;
}

export function startStillImages() {
    const mod: any = findByProps("getUserAvatarURL", "getUserAvatarSource");
    if (!mod) return;
    for (const name of NAMES) if (typeof mod[name] === "function") unpatches.push(after(name, mod, (_, res) => still(res)));
}

export function stopStillImages() {
    for (const u of unpatches) u();
    unpatches = [];
}
