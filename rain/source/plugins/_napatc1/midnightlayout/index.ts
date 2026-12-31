import { definePlugin } from "@plugins";

import { kettuPlugin } from "../shim";
import factory from "./plugin.js";

export default definePlugin(kettuPlugin("midnightlayout", "Midnight Layout", "Midnight's rounded, floating-panel look: rounded chat, message box, channel list and DMs list.", factory) as any);
