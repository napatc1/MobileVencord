import { definePlugin } from "@plugins";

import { applyCalm, undoCalm } from "./calm";
import { startGrouping, stopGrouping } from "./group";
import Settings from "./settings";
import { startStillImages, stopStillImages } from "./still";
import { stopTest } from "./test";

let timer: any;

export default definePlugin({
    name: "Battery Saver",
    description: "Makes Discord lighter: no animations, still pictures, fewer screen updates. Also has a 20-second test that finds what's making it slow.",
    author: [{ name: "napatc1", id: 0n }] as any,
    id: "napatc1.batterysaver",
    version: "1.1.0",
    settings: Settings,
    start() {
        startStillImages();
        startGrouping();
        // Discord loads its saved settings first
        timer = setTimeout(applyCalm, 6000);
    },
    stop() {
        clearTimeout(timer);
        stopGrouping();
        undoCalm();
        stopTest();
        stopStillImages();
    },
});
