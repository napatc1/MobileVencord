(() => {
    "use strict";
    // Voice Transcriber: long-press a voice message -> "Transcribe" -> the text slides up in a sheet.
    // Uses Groq's Whisper with the user's own free key. Audio is only sent when you tap the button,
    // and the key is only ever sent to api.groq.com.
    const { metro, patcher, plugin } = vendetta;
    const { storage } = plugin;
    const { React, ReactNative } = metro.common;
    const { View, Text, Pressable, ScrollView, TextInput, Linking, ActivityIndicator, Image } = ReactNative;
    const h = React.createElement;

    const VERSION = "1.0.0";
    const API = "https://api.groq.com/openai/v1";
    const COLORS = { text: "#E3E8F4", sub: "#8592AD", accent: "#3673CB", btn: "#3A4150", box: "#17181D", red: "#E0708A" };
    const SHEET_KEY = "voice-transcriber-sheet";
    const status = { hook: "not started", menus: 0, added: 0, last: "none yet" };
    const cache = {}; // "<attachment id>:<mode>" -> text
    const unpatches = [];

    const safe = (fn, fb) => {
        try {
            const r = fn();
            return r === undefined ? fb : r;
        } catch (e) {
            return fb;
        }
    };
    const toast = (m) => safe(() => vendetta.ui.toasts.showToast(m));
    const asset = (names) => {
        for (const n of names) {
            const id = safe(() => vendetta.ui.assets.getAssetIDByName(n), null);
            if (id) return id;
        }
        return null;
    };
    const getKey = () => String(storage.key || "").trim();
    let sheetsCache = null;
    const getSheets = () => sheetsCache || (sheetsCache = safe(() => metro.findByProps("openLazy", "hideActionSheet"), null));

    // ── finding the audio in a message (its own, or a forwarded one) ──
    function audioOf(message) {
        const pick = (m) => {
            const list = safe(() => Array.from(m.attachments || []), []);
            return list.find((a) => {
                if (!a || !a.url) return false;
                const type = String(a.content_type || a.contentType || "");
                // videos too, in the formats and size Groq takes
                if (type === "video/mp4" || type === "video/webm") return !(a.size > 25 * 1024 * 1024);
                return !!a.waveform || type.indexOf("audio/") === 0 || /\.(ogg|mp3|m4a|wav|flac|mpga)$/i.test(a.filename || "");
            });
        };
        const own = pick(message);
        if (own) return own;
        for (const s of safe(() => Array.from(message.messageSnapshots || []), [])) {
            const a = s && s.message && pick(s.message);
            if (a) return a;
        }
        return null;
    }

    // ── Groq ──
    function explain(code, detail) {
        if (code === 401 || code === 403) return "Groq didn't accept your key. Check it in Voice Transcriber's settings.";
        if (code === 429) return "You've hit Groq's free limit for now. Wait a bit and try again.";
        if (code === 413) return "This audio is too big (the limit is 25 MB).";
        return `Groq error ${code}${detail ? ": " + String(detail).slice(0, 160) : ""}`;
    }
    function ask(audio, english, upload) {
        const form = new FormData();
        form.append("model", english ? "whisper-large-v3" : "whisper-large-v3-turbo");
        form.append("response_format", "json");
        form.append("temperature", "0");
        // normally Groq downloads the audio from Discord itself; "upload" sends it from the phone instead
        if (upload) form.append("file", { uri: audio.url, name: audio.filename || "voice-message.ogg", type: audio.content_type || audio.contentType || "audio/ogg" });
        else form.append("url", audio.url);
        return fetch(`${API}/audio/${english ? "translations" : "transcriptions"}`, {
            method: "POST",
            headers: { Authorization: "Bearer " + getKey() },
            body: form,
        }).then((res) => res.text().then((body) => {
            const data = safe(() => JSON.parse(body), null);
            if (res.ok && data && typeof data.text === "string") return data.text.trim();
            const err = new Error(explain(res.status, data && data.error && data.error.message));
            err.status = res.status;
            throw err;
        }));
    }
    function transcribe(audio, english) {
        const id = `${audio.id || audio.url}:${english ? "en" : "text"}`;
        if (cache[id] !== undefined) return Promise.resolve(cache[id]);
        return ask(audio, english, false)
            .catch((e) => {
                // 400 usually means Groq couldn't fetch the link: send the file itself
                if (e.status === 400 || e.status === 404 || e.status === 422) return ask(audio, english, true);
                throw e;
            })
            .then((text) => {
                cache[id] = text;
                status.last = "ok";
                return text;
            }, (e) => {
                const msg = e && e.status ? e.message : "Couldn't reach Groq. Check your internet and try again.";
                status.last = msg;
                throw new Error(msg);
            });
    }

    // ── the sheet ──
    const Button = ({ label, onPress, main }) =>
        h(Pressable, {
            onPress,
            style: { flex: 1, padding: 13, borderRadius: 12, marginHorizontal: 4, alignItems: "center", backgroundColor: main ? COLORS.accent : COLORS.btn },
        }, h(Text, { style: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" } }, label));

    // ── adding the key: one button to get it, one to paste it ──
    const checkKey = (key) => fetch(`${API}/models`, { headers: { Authorization: "Bearer " + key } }).then(
        (r) => (r.ok ? null : explain(r.status)),
        () => "Couldn't reach Groq. Check your internet.",
    );
    function pasteKey() {
        return Promise.resolve().then(() => metro.common.clipboard.getString()).catch(() => "").then((text) => {
            const key = (String(text || "").match(/gsk_[A-Za-z0-9]{20,}/) || [])[0];
            if (!key) return { error: "There's no Groq key on your clipboard. It starts with gsk_. Copy it on Groq's page, then tap Paste key." };
            return checkKey(key).then((error) => {
                if (error) return { error };
                storage.key = key;
                return { key };
            });
        });
    }
    function KeySetup({ onDone }) {
        const [state, setState] = React.useState({});
        const paste = () => {
            if (state.busy) return;
            setState({ busy: true });
            pasteKey().then((r) => { setState(r); if (r.key) onDone(r.key); });
        };
        return h(View, null,
            h(Text, { style: { color: COLORS.text, fontSize: 16, lineHeight: 23, paddingHorizontal: 16 } },
                "You need a free key, just once:\n1. Tap Get key and sign in to Groq.\n2. Tap Create API Key, then copy it.\n3. Come back and tap Paste key."),
            h(View, { style: { flexDirection: "row", paddingHorizontal: 12, paddingTop: 14 } },
                h(Button, { label: "Get key", onPress: () => safe(() => Linking.openURL("https://console.groq.com/keys")) }),
                h(Button, { label: state.busy ? "Checking…" : "Paste key", main: true, onPress: paste })),
            state.error ? h(Text, { style: { color: COLORS.red, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, paddingTop: 12 } }, state.error) : null,
            h(Text, { style: { color: COLORS.sub, fontSize: 12, lineHeight: 17, paddingHorizontal: 16, paddingTop: 12 } },
                "Your key is saved only on this phone. Tapping Transcribe sends that one message to Groq. Nothing else is sent."));
    }

    function SetupThenResult({ audio }) {
        const [ready, setReady] = React.useState(!!getKey());
        if (ready) return h(ResultSheet, { audio });
        const AS = safe(() => metro.findByProps("ActionSheet").ActionSheet, null);
        const body = h(View, { style: { paddingTop: 4, paddingBottom: 28 } }, h(KeySetup, { onDone: () => setReady(true) }));
        return AS ? h(AS, null, body) : h(View, { style: { backgroundColor: COLORS.box, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 12 } }, body);
    }

    function ResultSheet({ audio }) {
        const [english, setEnglish] = React.useState(false);
        const [attempt, setAttempt] = React.useState(0);
        const [state, setState] = React.useState({ loading: true });
        React.useEffect(() => {
            let gone = false;
            setState({ loading: true });
            transcribe(audio, english).then(
                (text) => gone || setState({ text }),
                (e) => gone || setState({ error: e.message }),
            );
            return () => { gone = true; };
        }, [english, attempt]);

        const title = english ? "TRANSCRIPT · ENGLISH" : "TRANSCRIPT";
        let content;
        if (state.loading) content = h(View, { style: { padding: 28, alignItems: "center" } },
            h(ActivityIndicator, { color: COLORS.accent }),
            h(Text, { style: { color: COLORS.sub, fontSize: 14, marginTop: 10 } }, "Listening…"));
        else if (state.error) content = h(Text, { style: { color: COLORS.red, fontSize: 15, lineHeight: 21, paddingHorizontal: 16, paddingVertical: 12 } }, state.error);
        else content = h(ScrollView, { style: { maxHeight: 340 } },
            h(Text, { selectable: true, style: { color: COLORS.text, fontSize: 16, lineHeight: 23, paddingHorizontal: 16, paddingVertical: 8 } },
                state.text || "(No speech found in this message.)"));

        const body = h(View, { style: { paddingBottom: 28 } },
            h(Text, { style: { color: COLORS.sub, fontSize: 12, fontWeight: "800", letterSpacing: 0.6, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 4 } }, title),
            content,
            h(View, { style: { flexDirection: "row", paddingHorizontal: 12, paddingTop: 12 } },
                state.error ? h(Button, { label: "Try again", main: true, onPress: () => setAttempt(attempt + 1) }) : null,
                state.text ? h(Button, {
                    label: "Copy", main: true, onPress: () => {
                        const ok = safe(() => { metro.common.clipboard.setString(state.text); return true; }, false);
                        toast(ok ? "Copied" : "Couldn't copy");
                    },
                }) : null,
                state.text ? h(Button, { label: english ? "Original" : "To English", onPress: () => setEnglish(!english) }) : null));
        const AS = safe(() => metro.findByProps("ActionSheet").ActionSheet, null);
        return AS ? h(AS, null, body) : h(View, { style: { backgroundColor: COLORS.box, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 12 } }, body);
    }

    function start(audio) {
        const sheets = getSheets();
        safe(() => sheets.hideActionSheet());
        // let the long-press menu finish closing before ours opens
        setTimeout(() => safe(() => sheets.openLazy(Promise.resolve({ default: SetupThenResult }), SHEET_KEY, { audio })), 350);
    }

    // ── the long-press menu ──
    function findDeep(node, test, depth) {
        if (!node || typeof node !== "object" || depth > 14) return null;
        if (test(node)) return node;
        const next = Array.isArray(node) ? node : [node.props && node.props.children];
        for (const c of next) {
            const r = findDeep(c, test, depth + 1);
            if (r) return r;
        }
        return null;
    }
    const isRow = (c) => !!(c && c.props && typeof c.props.onPress === "function" && (c.props.label || c.props.message));

    function addButton(tree, audio) {
        status.menus++;
        const groups = findDeep(tree, (x) => Array.isArray(x) && x.some((g) => g && g.type && g.type.name === "ActionSheetRowGroup"), 0);
        if (!groups) { status.hook = "ok, but the menu looks different"; return; }
        const lists = groups.map((g) => g && g.props && g.props.children).filter((c) => Array.isArray(c) && c.some(isRow));
        const rows = lists[1] || lists[0]; // the 2nd group is Discord's "Copy ..." group
        if (!rows || rows.some((c) => c && c.key === "voice-transcriber")) return;
        const sample = rows.find(isRow);
        const icon = asset(["MicrophoneIcon", "ic_mic", "TextIcon", "ChatIcon"]);
        const sampleIcon = sample.props.icon;
        rows.unshift(h(sample.type, {
            key: "voice-transcriber",
            label: "Transcribe",
            icon: icon && sampleIcon && sampleIcon.type
                ? h(sampleIcon.type, { IconComponent: () => h(Image, { source: icon, resizeMode: "contain", style: { width: 24, height: 24, tintColor: COLORS.sub } }) })
                : undefined,
            onPress: () => start(audio),
        }));
        status.added++;
    }

    function hook() {
        const sheets = getSheets();
        if (!sheets) { status.hook = "waiting: menus not loaded yet"; return false; }
        unpatches.push(patcher.before("openLazy", sheets, (args) => {
            const [component, key, props] = args;
            const message = props && props.message;
            if (key !== "MessageLongPressActionSheet" || !message || !component || typeof component.then !== "function") return;
            const audio = audioOf(message);
            if (!audio) return;
            component.then((instance) => {
                const unpatch = patcher.after("default", instance, (_, res) => {
                    React.useEffect(() => () => { unpatch(); }, []);
                    safe(() => addButton(res, audio));
                });
            }).catch(() => {});
        }));
        status.hook = "ok";
        return true;
    }

    // ── settings ──
    function Settings() {
        const [key, setKey] = React.useState(getKey());
        const [check, setCheck] = React.useState("");
        const p = (t, extra) => h(Text, { style: Object.assign({ color: COLORS.sub, fontSize: 14, lineHeight: 20 }, extra) }, t);
        const test = () => {
            if (!getKey()) { setCheck("Paste your key first."); return; }
            setCheck("Checking…");
            checkKey(getKey()).then((error) => setCheck(error || "✓ Key works. You're ready to go."));
        };
        return h(ScrollView, { style: { flex: 1 }, contentContainerStyle: { padding: 16, paddingBottom: 60 }, keyboardShouldPersistTaps: "handled" },
            key ? p("✓ You have a key. Long-press a voice message or a video and tap Transcribe.", { color: COLORS.text })
                : h(View, { style: { marginHorizontal: -16 } }, h(KeySetup, { onDone: (k) => { setKey(k); setCheck("✓ Key works. Now long-press a voice message and tap Transcribe."); } })),
            p("Or type it:", { marginTop: 18, fontSize: 12 }),
            h(TextInput, {
                value: key,
                placeholder: "gsk_…",
                placeholderTextColor: COLORS.sub,
                secureTextEntry: true,
                autoCapitalize: "none",
                autoCorrect: false,
                onChangeText: (v) => { setKey(v); storage.key = v.trim(); setCheck(""); },
                style: { marginTop: 6, padding: 14, borderRadius: 12, backgroundColor: COLORS.btn, color: COLORS.text, fontSize: 15 },
            }),
            h(View, { style: { flexDirection: "row", marginTop: 14, marginHorizontal: -4 } }, h(Button, { label: "Test key", onPress: test })),
            check ? p(check, { marginTop: 10, color: COLORS.text }) : null,
            p("Tapping Transcribe sends that one voice message to Groq to be turned into text. Nothing is sent otherwise. Your key is saved only on this phone.", { marginTop: 18, fontSize: 13 }),
            p(`Voice Transcriber ${VERSION} · hook: ${status.hook} · menus seen: ${status.menus} · buttons added: ${status.added} · last: ${status.last}`, { marginTop: 18, fontSize: 11 }));
    }

    let timer = null;
    let stopped = false;
    return {
        onLoad() {
            stopped = false;
            let tries = 0;
            const loop = () => {
                if (stopped || safe(hook, false)) return;
                if (++tries < 120) timer = setTimeout(loop, 1000);
            };
            loop();
        },
        onUnload() {
            stopped = true;
            if (timer) clearTimeout(timer);
            safe(() => getSheets().hideActionSheet(SHEET_KEY));
            unpatches.splice(0).forEach((u) => safe(u));
            status.hook = "not started";
        },
        settings: Settings,
        health: () => (!getKey() ? { ok: false, text: "Needs a free key: tap Settings" } : status.hook.indexOf("ok") === 0 ? { ok: true, text: "Working" } : { ok: false, text: "Starting" }),
    };
})()
