// @ts-nocheck
// Lift Bottom Buttons: stops taps on the Quests / Shop / Nitro / Settings bar on your profile from getting lost,
// and can move that bar up away from the iPhone's swipe-home area.
import { findPressability, fixMissedTaps } from "./misstap.js";
import { scanning, startScan, stopScan } from "./scan.js";

export default function (vendetta) {
    return (() => {
      "use strict";
      let { metro, patcher, plugin } = vendetta;
      let { storage } = plugin;
      let { React: React, ReactNative: ReactNative } = metro.common;
      let { View: View, Text: Text, Pressable: Pressable } = ReactNative;
      let h = React.createElement;
      let COLORS = {
        text: "#E3E8F4",
        sub: "#8592AD",
        accent: "#3673CB",
        border: "#3A4150"
      };
      let safe = (fn, fb) => {
        try {
          let r = fn();
          return r === void 0 ? fb : r;
        } catch (e) {
          return fb;
        }
      };
      let lift = () => typeof storage.lift === "number" ? storage.lift : 0;
      let instant = () => storage.instant !== false;
      let status = {
        hook: "not started",
        draws: 0,
        taps: "not started",
        saved: 0,
        tree: ""
      };
      let typeName = (t) => typeof t === "string" ? t : t && (t.displayName || t.name || t.type && (t.type.displayName || t.type.name) || t.render && (t.render.displayName || t.render.name)) || "?";
      function describe(el, depth, out) {
        if (!el || typeof el !== "object" || depth > 4 || out.length > 40) return out;
        if (Array.isArray(el)) {
          el.forEach((c2) => describe(c2, depth, out));
          return out;
        }
        if (!el.props) return out;
        let fns = Object.keys(el.props).filter((k) => typeof el.props[k] === "function").join(",");
        out.push(`${"  ".repeat(depth)}${typeName(el.type)}${el.key != null ? "#" + el.key : ""}${fns ? " [" + fns + "]" : ""}`);
        describe(el.props.children, depth + 1, out);
        return out;
      }
      let unpatches = [];
      let tapFix = [];
      function hookTaps() {
        if (tapFix.length) return true;
        let P = safe(findPressability, null);
        if (!P) return false;
        tapFix = fixMissedTaps(P, patcher, instant, () => status.saved++);
        status.taps = "ok";
        return true;
      }
      function hook() {
        let mod = safe(() => metro.findByProps("useHasSettingsBadge"), null);
        let comp = mod && mod.default;
        if (!comp) {
          status.hook = "waiting: button bar not loaded yet";
          return false;
        }
        let key = typeof comp.type === "function" ? "type" : typeof comp.render === "function" ? "render" : null;
        let owner = key ? comp : mod;
        let prop = key || "default";
        unpatches.push(patcher.after(prop, owner, (args, res) => {
          if (!res) return res;
          status.draws++;
          if (!status.tree) status.tree = safe(() => describe(res, 0, []).join("\n"), "");
          let out = res;
          if (lift()) out = safe(() => React.cloneElement(out, {
            style: [
              out.props && out.props.style,
              {
                transform: [
                  {
                    translateY: -lift()
                  }
                ]
              }
            ]
          }), out);
          return out;
        }));
        status.hook = "ok";
        return true;
      }
      function Settings() {
        let [, force] = React.useReducer((x2) => x2 + 1, 0);
        let { ScrollView: ScrollView, Switch: Switch } = ReactNative;
        let box = React.useRef(null);
        let toast = (m) => safe(() => vendetta.ui.toasts.showToast(m));
        let button = (label, onPress, color) => h(Pressable, {
          onPress,
          style: { marginTop: 10, padding: 13, borderRadius: 12, backgroundColor: color || COLORS.accent, alignItems: "center" }
        }, h(Text, { style: { color: "#FFFFFF", fontWeight: "700" } }, label));
        let scan = () => {
          let ok = startScan({
            patcher, ReactNative, ref: box.current, seconds: 30,
            info: () => `hook ${status.hook}, draws ${status.draws}, fix ${instant() ? status.taps : "off"}, saved ${status.saved}, lift ${lift()}`,
            done: (text, taps) => {
              storage.scan = text;
              safe(() => metro.common.clipboard.setString(text));
              toast(`Scan done: ${taps} taps. Copied, paste it to Claude`);
            }
          });
          toast(ok ? "Scanning for 30s: go spam the buttons that don't work" : "A scan is already running");
          force();
        };
        let [help, setHelp] = React.useState(false);
        let small = (t, extra) => h(Text, { style: Object.assign({ color: COLORS.sub, fontSize: 13, lineHeight: 18, marginTop: 2 }, extra) }, t);
        let title = (t) => h(Text, { style: { color: COLORS.text, fontSize: 16, fontWeight: "700" } }, t);
        let copy = (text) => { safe(() => metro.common.clipboard.setString(text)); toast("Copied - paste it to Claude"); };
        return h(ScrollView, { style: { flex: 1 }, contentContainerStyle: { padding: 16, paddingBottom: 60 } },
          h(View, { style: { flexDirection: "row", alignItems: "center", marginBottom: 22 } },
            h(View, { style: { flex: 1, paddingRight: 12 } }, title("Fix missed taps"),
              small("Discord sometimes ignores a tap, mostly at the bottom of your profile. This stops that."),
              status.saved ? small(`${status.saved} taps saved since Rain opened`, { color: COLORS.text }) : null),
            h(Switch, { value: instant(), onValueChange: (v) => { storage.instant = v; force(); } })),
          title("Move the profile bar up"),
          small("For when the iPhone's home swipe gets in the way. Reopen your profile to see it."),
          h(View, { style: { flexDirection: "row", flexWrap: "wrap", marginTop: 12 } },
            [[0, "Off"], [16, "A little"], [28, "Medium"], [40, "High"], [56, "Highest"]].map(([n, label]) => h(Pressable, {
              key: n,
              onPress: () => { storage.lift = n; force(); },
              style: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 12, marginRight: 8, marginBottom: 8, backgroundColor: lift() === n ? COLORS.accent : COLORS.border }
            }, h(Text, { style: { color: "#FFFFFF", fontWeight: "700" } }, label)))),
          h(Pressable, { onPress: () => setHelp(!help), style: { paddingVertical: 14 } },
            small(help ? "Hide details" : "Buttons still not working?", { fontWeight: "600" })),
          help ? h(View, { ref: box, collapsable: false, style: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border } },
            title("Tap scan"),
            small("Press Start, then spam the buttons that don't work. After 30 seconds the result is copied by itself. It has where you tapped and the button names, not your messages."),
            button(scanning() ? "Scanning..." : "Start 30-second scan", scan),
            storage.scan ? button("Copy last scan", () => copy(storage.scan), COLORS.border) : null,
            button("Copy report", () => copy(`hook ${status.hook}, draws ${status.draws}, taps ${status.taps}, saved ${status.saved}\n${status.tree}`), COLORS.border),
            small(`missed-tap fix: ${status.taps} \xB7 bar: ${status.hook}`, { fontSize: 11, marginTop: 10 })) : null);
      }
      let timer2 = null, stopped = false;
      return {
        onLoad() {
          stopped = false;
          let tries = 0, barDone = false;
          let loop = () => {
            if (stopped) return;
            if (!barDone) barDone = safe(hook, false);
            if (safe(hookTaps, false) && barDone) return;
            if (++tries < 60) timer2 = setTimeout(loop, 1e3);
          };
          loop();
        },
        onUnload() {
          stopped = true;
          stopScan();
          if (timer2) clearTimeout(timer2);
          tapFix.splice(0).forEach((u) => safe(u));
          unpatches.splice(0).forEach((u) => safe(u));
        },
        settings: Settings,
        health: () => !instant() && !lift() ? { ok: false, text: "On, but both options are off" } : instant() && status.taps !== "ok" ? { ok: false, text: "Starting" } : { ok: true, text: status.saved ? `Working: ${status.saved} taps saved` : "Working" }
      };
    })();
}
