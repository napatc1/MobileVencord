// napatc1's build: quietly fetch the newest version of this bundle in the background, so a new build
// is used from the next app launch. The loader only downloads when the file changed (ETag).
import UpdateModule from "@api/native/modules/update";
import { definePlugin } from "@plugins";

let timer: any = null;

export default definePlugin({
    name: "napatc1 Build Updater",
    description: "Keeps napatc1's Rain build up to date: downloads new versions in the background for your next launch.",
    author: [{ name: "napatc1", id: 0n }] as any,
    id: "core.napatc1updater",
    version: "1.0.0",
    start() {
        timer = setTimeout(() => {
            Promise.resolve(UpdateModule.nativeDownload()).catch(() => { });
        }, 15000);
    },
    stop() {
        if (timer) clearTimeout(timer);
        timer = null;
    },
});
