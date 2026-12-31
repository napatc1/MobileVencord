import { definePlugin } from "@plugins";

import { kettuPlugin } from "../shim";
import factory from "./plugin.js";

export default definePlugin(kettuPlugin("pingbox", "Ping Box", "Pinged channels at the top of each server's channel list. Tap one to jump straight to the ping.", factory) as any);
