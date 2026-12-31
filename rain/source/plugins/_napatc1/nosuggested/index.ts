import { definePlugin } from "@plugins";

import { kettuPlugin } from "../shim";
import factory from "./plugin.js";

export default definePlugin(kettuPlugin("nosuggested", "No Suggested", "Hides the Suggested channels section in servers (only on your screen).", factory) as any);
