import { definePlugin } from "@plugins";

import { kettuPlugin } from "../shim";
import factory from "./plugin.js";

export default definePlugin(kettuPlugin("liftbuttons", "Lift Bottom Buttons", "Makes the Quests / Shop / Nitro / Settings bar on your profile open on the first touch (and can move it up).", factory) as any);
