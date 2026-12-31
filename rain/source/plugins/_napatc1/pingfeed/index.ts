import { definePlugin } from "@plugins";

import { kettuPlugin } from "../shim";
import factory from "./plugin.js";

export default definePlugin(kettuPlugin("pingfeed", "Ping Feed", "Pings from every server: slides up over notifications when you tap the bell. Tap one to jump straight to the ping.", factory) as any);
