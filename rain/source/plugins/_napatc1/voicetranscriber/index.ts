import { definePlugin } from "@plugins";

import { kettuPlugin } from "../shim";
import factory from "./plugin.js";

export default definePlugin(kettuPlugin("voicetranscriber", "Voice Transcriber", "Long-press a voice message and tap Transcribe to read it as text. Needs a free Groq key (see settings).", factory) as any);
