import { definePlugin } from "@plugins";

import Settings from "./settings";
import { startStillImages, stopStillImages } from "./still";
import { stopTest } from "./test";

export default definePlugin({
    name: "Battery Saver",
    description: "Stops avatars, server icons and decorations from animating, and has a 20-second test that finds what's making Discord slow.",
    author: [{ name: "napatc1", id: 0n }] as any,
    id: "napatc1.batterysaver",
    version: "1.0.0",
    settings: Settings,
    start: startStillImages,
    stop() {
        stopTest();
        stopStillImages();
    },
});
