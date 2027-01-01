import { showToast } from "@api/ui/toasts";
import { clipboard, React, ReactNative } from "@metro/common";

import { applyCalm, undoCalm } from "./calm";
import { batterySettings, useBatterySettings } from "./storage";
import { isTesting, runTest, TEST_SECONDS, TestResult } from "./test";

const { View, Text, Pressable, ScrollView, Switch } = ReactNative;
const C = { text: "#E3E8F4", sub: "#8592AD", accent: "#3673CB", box: "#2B303B" };
let lastResult: TestResult | null = null;

const verdict = (r: TestResult) =>
    r.busy >= 25 || r.worst >= 1000 ? "Discord is struggling. Copy the report and send it to Claude."
        : r.busy >= 10 || r.freezes >= 5 ? "Some slowdowns. Copy the report if it still feels slow."
            : "Running smoothly.";

export default function Settings() {
    const { still, noMotion, group } = useBatterySettings();
    const [, force] = React.useReducer((x: number) => x + 1, 0);
    const mounted = React.useRef(true);
    React.useEffect(() => () => { mounted.current = false; }, []);

    const start = () => {
        if (isTesting()) return;
        showToast(`Testing for ${TEST_SECONDS} seconds. Go use Discord normally.`);
        runTest().then(r => {
            lastResult = r;
            showToast(`Test done: ${verdict(r)}`);
            if (mounted.current) force();
        });
        force();
    };
    const button = (label: string, onPress: () => void) => (
        <Pressable onPress={onPress} style={{ marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: C.accent, alignItems: "center" }}>
            <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "700" }}>{label}</Text>
        </Pressable>
    );

    const toggle = (title: string, about: string, value: boolean, onChange: (v: boolean) => void) => (
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 18 }}>
            <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: "700" }}>{title}</Text>
                <Text style={{ color: C.sub, fontSize: 13, marginTop: 2 }}>{about}</Text>
            </View>
            <Switch value={value} onValueChange={onChange} />
        </View>
    );

    return (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 60 }}>
            {toggle("No animations", "Turns on Discord's own reduced motion setting. GIFs, emoji and stickers wait for a tap.", noMotion, v => {
                batterySettings.noMotion = v;
                if (v) applyCalm();
                else undoCalm();
            })}
            {toggle("Fewer screen updates", "Online status and typing show up together, about 2 seconds later.", group, v => { batterySettings.group = v; })}
            {toggle("Still pictures", "Avatars, server icons and decorations don't animate. Restart Discord to see it everywhere.", still, v => { batterySettings.still = v; })}
            <Text style={{ color: C.text, fontSize: 16, fontWeight: "700", marginTop: 26 }}>Find what's slow</Text>
            <Text style={{ color: C.sub, fontSize: 13, marginTop: 2 }}>Tap start, leave this page and use Discord like normal. Come back when it says it's done.</Text>
            {button(isTesting() ? "Testing…" : `Start ${TEST_SECONDS}-second test`, start)}
            {lastResult && <>
                <Text style={{ color: C.text, fontSize: 15, marginTop: 16 }}>{verdict(lastResult)}</Text>
                {button("Copy report", () => { clipboard.setString(lastResult!.text); showToast("Copied. Paste it to Claude."); })}
                <Text selectable style={{ color: C.sub, fontSize: 11, marginTop: 14, padding: 10, borderRadius: 8, backgroundColor: C.box }}>{lastResult.text}</Text>
            </>}
        </ScrollView>
    );
}
