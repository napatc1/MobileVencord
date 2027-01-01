import { definePlugin } from "@plugins";

import { kettuPlugin } from "../shim";
import factory from "./plugin.js";

export default definePlugin(kettuPlugin("liftbuttons", "Lift Bottom Buttons", "Stops taps on the buttons at the bottom of your profile from getting lost (and can move them up).", factory) as any);
