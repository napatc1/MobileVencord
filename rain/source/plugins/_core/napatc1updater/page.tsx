// Settings > My Plugins: every napatc1 plugin in one place, with a switch, how to use it and whether it's working.
import { BundleUpdaterManager } from "@api/native/modules";
import { showToast } from "@api/ui/toasts";
import { NavigationNative, React, ReactNative } from "@metro/common";
import { pluginInstances, startPlugin, stopPlugin, usePluginSettings } from "@plugins";

import { isUpdateReady, updateNow } from ".";
import { BUILD } from "./build";

const { View, Text, Pressable, ScrollView, Switch } = ReactNative;
const C = { text: "#E3E8F4", sub: "#8592AD", accent: "#3673CB", box: "#1C1F26", line: "#2B303B", good: "#6FBF8B", warn: "#D9A860" };

/** [id, name, what it does, how to use it] */
export const MINE: [string, string, string, string][] = [
    ["napatc1.pingfeed", "Ping Feed", "Pings and DMs from everywhere", "Tap the bell. Tap a ping to open it, or ✓ to mark it as read."],
    ["napatc1.pingbox", "Ping Box", "Pings in the server you're in", "Look at the top of a server's channel list."],
    ["napatc1.voicetranscriber", "Voice Transcriber", "Voice messages and videos as text", "Hold a voice message or video, then tap Transcribe."],
    ["napatc1.liftbuttons", "Lift Bottom Buttons", "Fixes taps that don't work", "Just leave it on."],
    ["napatc1.batterysaver", "Battery Saver", "Makes Discord lighter", "Just leave it on. If it lags, open Settings and run the test."],
    ["napatc1.betterfolders", "Better Folders", "Opens server folders in a panel", "Tap a folder. Use this or ServerDrawer, not both."],
    ["napatc1.validuser", "ValidUser", "Fixes @unknown-user", "Hold the message, then tap Fix @Mentions."],
    ["napatc1.validchannel", "ValidChannel", "Fixes #unknown", "Hold the message, then tap Fix #Channels."],
    ["napatc1.nosuggested", "No Suggested", "Hides the Suggested channels", "Just leave it on."],
    ["napatc1.midnightlayout", "Midnight Layout", "Rounded panels", "Just leave it on. Looks best with the Midnight theme."],
];

function Button({ label, onPress, main }: { label: string; onPress: () => void; main?: boolean; }) {
    return (
        <Pressable onPress={onPress} style={({ pressed }: any) => ({ flex: 1, padding: 13, borderRadius: 12, alignItems: "center", backgroundColor: main ? C.accent : C.line, opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "700" }}>{label}</Text>
        </Pressable>
    );
}

function Update() {
    const [state, setState] = React.useState<"" | "busy" | "current" | "ready" | "failed">(isUpdateReady() ? "ready" : "");
    const alive = React.useRef(true);
    React.useEffect(() => () => { alive.current = false; }, []);
    const look = () => {
        if (state === "busy") return;
        setState("busy");
        updateNow().then(r => alive.current && setState(r), () => alive.current && setState("failed"));
    };
    const text = {
        "": "", busy: "Checking. A new build takes about 15 seconds to download.", current: "You have the newest build.",
        ready: "A new build is ready. Restart to use it.", failed: "Couldn't check. Look at your internet and try again.",
    }[state];
    return (
        <View style={{ padding: 14, borderRadius: 16, backgroundColor: C.box, marginBottom: 18 }}>
            <Text style={{ color: C.sub, fontSize: 13 }}>{`Build ${BUILD}`}</Text>
            {text ? <Text style={{ color: C.text, fontSize: 14, marginTop: 4 }}>{text}</Text> : null}
            <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
                {state !== "ready" && <Button label={state === "busy" ? "Checking…" : "Check for update"} main onPress={look} />}
                <Button label="Restart Rain" main={state === "ready"} onPress={() => BundleUpdaterManager.reload()} />
            </View>
        </View>
    );
}

function Plugin({ id, name, what, how }: { id: string; name: string; what: string; how: string; }) {
    const navigation = NavigationNative.useNavigation();
    const plugin: any = pluginInstances.get(id);
    const on = usePluginSettings(s => s.settings[id]?.enabled ?? false);
    const [busy, setBusy] = React.useState(false);
    if (!plugin) return null;
    const health = on ? plugin.health?.() ?? { ok: true, text: "On" } : null;
    const toggle = async (v: boolean) => {
        if (busy) return;
        setBusy(true);
        try {
            await (v ? startPlugin(id) : stopPlugin(id));
        } catch {
            showToast(`${name} couldn't be turned ${v ? "on" : "off"}`);
        } finally {
            setBusy(false);
        }
    };
    return (
        <View style={{ padding: 14, borderRadius: 16, backgroundColor: C.box, marginBottom: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text style={{ color: C.text, fontSize: 16, fontWeight: "700" }}>{name}</Text>
                    <Text style={{ color: C.sub, fontSize: 13, marginTop: 1 }}>{what}</Text>
                </View>
                <Switch value={on} disabled={busy} onValueChange={toggle} />
            </View>
            {health && <Text style={{ color: C.text, fontSize: 14, lineHeight: 20, marginTop: 8 }}>{how}</Text>}
            {health && <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8 }}>
                <Text style={{ flex: 1, color: health.ok ? C.good : C.warn, fontSize: 13, fontWeight: "600" }}>{health.text}</Text>
                {plugin.settings && <Pressable hitSlop={12} onPress={() => navigation.push("RAIN_CUSTOM_PAGE", { title: name, render: plugin.settings })}>
                    <Text style={{ color: "#7FB0F0", fontSize: 14, fontWeight: "700" }}>Settings</Text>
                </Pressable>}
            </View>}
        </View>
    );
}

export default function MyPlugins() {
    // look again every 2 seconds while this page is open, so "Starting" turns into "Working" by itself
    const [, tick] = React.useReducer((x: number) => x + 1, 0);
    React.useEffect(() => {
        const t = setInterval(tick, 2000);
        return () => clearInterval(t);
    }, []);
    return (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 80 }}>
            <Update />
            {MINE.map(([id, name, what, how]) => <Plugin key={id} id={id} name={name} what={what} how={how} />)}
        </ScrollView>
    );
}
