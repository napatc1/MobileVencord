import { definePlugin, isPluginEnabled } from "@plugins";

import { kettuPlugin } from "../shim";
import factory from "./plugin.js";

export default definePlugin(kettuPlugin("betterfolders", "Better Folders (napatc1)", "Tap a folder to see its servers in a bottom sheet, with red ping counts and long-press menus.", factory,
    () => isPluginEnabled("serverdrawer") ? "ServerDrawer is on and has its own folders, so Better Folders is resting. Turn ServerDrawer off and restart to use it." : null) as any);
