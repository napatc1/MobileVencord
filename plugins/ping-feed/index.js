(() => {
    "use strict";
    // Ping Feed: a strip at the top of the channel list with every channel you have an unread ping in,
    // from EVERY server - server icon, red count and channel name. Tap one to jump straight to the ping
    // (in that server), not to the newest message. A tile disappears once you've read that channel.
    // Every Discord lookup is guarded and looked up when needed, never at plugin start.

    const { metro, patcher, plugin } = vendetta;
    const { storage } = plugin;
    const { React, ReactNative } = metro.common;
    const { View, Text, Pressable, Linking, Image, ScrollView } = ReactNative;
    const h = React.createElement;

    const VERSION = "1.0.0";
    const COLORS = { text: "#E3E8F4", sub: "#8592AD", muted: "#576175", box: "#1C1F26", border: "#2B303B", red: "#CA6E8C", ring: "#16181D" };
    const CHANNEL_LIST = "modules/channel_list_v2/native/RedesignChannelList.tsx";

    const safe = (fn, fb) => {
        try {
            const r = fn();
            return r === undefined ? fb : r;
        } catch (e) {
            return fb;
        }
    };
    const toast = (m) => safe(() => vendetta.ui.toasts.showToast(m));
    const status = { hook: "not started", boxRenders: 0, lastJump: "none", channelsSource: "?" };
    const unpatches = [];

    // lazy store / module lookups
    const cache = {};
    const store = (name) => cache[name] || (cache[name] = safe(() => metro.findByStoreName(name), null));
    const props = (key, ...p) => cache[key] || (cache[key] = safe(() => metro.findByProps(...p), null));

    function exportsByPath(path) {
        // my Rain build keeps an index of loaded files, so there's nothing to search
        if (typeof metro.byPath === "function") return metro.byPath(path);
        const mods = safe(() => vendetta.metro.modules || window.modules, {}) || {};
        for (const id in mods) {
            const m = mods[id];
            if (m && m.__filePath === path) return safe(() => m.publicModule.exports, null);
        }
        return null;
    }

    // ── which channels in this server have pings ───────────────────────────
    function guildChannels(guildId) {
        // 1) GuildChannelStore.getChannels(gid) -> { SELECTABLE: [{ channel }], VOCAL: [...] }
        const gcs = safe(() => store("GuildChannelStore").getChannels(guildId), null);
        if (gcs && (gcs.SELECTABLE || gcs.VOCAL)) {
            status.channelsSource = "GuildChannelStore";
            return [].concat(gcs.SELECTABLE || [], gcs.VOCAL || []).map((x) => (x && x.channel) || x).filter(Boolean);
        }
        // 2) ChannelStore.getMutableGuildChannelsForGuild(gid) -> { id: channel }
        const map = safe(() => store("ChannelStore").getMutableGuildChannelsForGuild(guildId), null);
        if (map && typeof map === "object") {
            status.channelsSource = "ChannelStore";
            return Object.values(map);
        }
        status.channelsSource = "none found";
        return [];
    }
    const mentionCount = (channelId) => {
        const n = safe(() => store("ReadStateStore").getMentionCount(channelId), 0);
        return typeof n === "number" && n > 0 ? n : 0;
    };
    function pingedChannels(guildId) {
        if (!guildId) return [];
        const out = [];
        for (const ch of guildChannels(guildId)) {
            const n = mentionCount(ch.id);
            if (!n) continue;
            const parent = ch.parent_id ? safe(() => store("ChannelStore").getChannel(ch.parent_id), null) : null;
            out.push({ id: ch.id, name: ch.name || "channel", category: parent && parent.name, count: n, position: ch.position || 0 });
        }
        return out.sort((a, b) => b.count - a.count || a.position - b.position);
    }

    // ── finding the ping and jumping to it ─────────────────────────────────
    const me = () => safe(() => store("UserStore").getCurrentUser().id, null);

    // ── searching (plain promises: no async/await for Hermes runtime eval) ──
    const getHTTP = () => safe(() => props("http", "HTTP").HTTP, null) || props("http2", "get", "post", "patch", "del");
    function search(guildId, query) {
        const HTTP = getHTTP();
        if (!HTTP || typeof HTTP.get !== "function") return Promise.reject(new Error("no HTTP"));
        const run = () => Promise.resolve(HTTP.get({ url: `/guilds/${guildId}/messages/search`, query }));
        return run().then((res) => {
            // Discord answers 202 while it's still indexing a channel: wait a moment and try once more
            if (res && res.status === 202) return new Promise((r) => setTimeout(r, 1500)).then(run);
            return res;
        }).then((res) => {
            const body = (res && res.body) || {};
            const msgs = (body.messages || []).map((arr) => (Array.isArray(arr) ? arr.find((x) => x && x.hit) || arr[0] : arr)).filter(Boolean);
            msgs.forEach(remember);
            return { msgs, total: body.total_results };
        });
    }

    // the point where you stopped reading in a channel (several store method names across versions)
    function lastReadId(channelId) {
        const rs = store("ReadStateStore");
        for (const fn of ["ackMessageId", "getAckMessageId", "lastAckedMessageId"]) {
            const v = safe(() => rs[fn](channelId), null);
            if (v) return v;
        }
        return safe(() => rs.getOldestUnreadMessageId(channelId), null);
    }

    function myRoleIds(guildId) {
        const uid = me();
        const member = safe(() => store("GuildMemberStore").getMember(guildId, uid), null);
        return (member && member.roles) || [];
    }

    // does this message ping me: by name, @everyone/@here, or a role I have
    const pingsMe = (m, uid, roles) =>
        !!m && (m.mention_everyone ||
            (m.mentions || []).some((u) => (u && (u.id || u)) === uid) ||
            (m.mention_roles || []).some((r) => roles.indexOf(r) !== -1));

    const newerThan = (a, b) => !b || safe(() => BigInt(a) > BigInt(b), String(a) > String(b));
    const olderOf = (a, b) => (!a ? b : !b ? a : newerThan(a, b) ? b : a);

    // ── fast paths: pings we already know about, no network needed ─────────
    // a) pings recorded live as they arrive (exact ids)
    const livePings = {}; // channelId -> [message ids]
    function onMessageCreate(e) {
        safe(() => {
            const m = e && e.message;
            const channelId = (e && e.channelId) || (m && m.channel_id);
            const guildId = (e && e.guildId) || (m && m.guild_id);
            if (!m || !m.id || !channelId || e.optimistic) return;
            if (!guildId) {
                // a DM or group chat: keep the words for the preview
                if (storage.dms === false || !m.author || m.author.id === me()) return;
                remember(m);
                lastDm[channelId] = m.id;
                return;
            }
            const uid = me();
            if (!uid || (m.author && m.author.id === uid)) return;
            // only look up your roles when the message actually pings a role
            if (!pingsMe(m, uid, (m.mention_roles || []).length ? myRoleIds(guildId) : [])) return;
            remember(m);
            const list = livePings[channelId] || (livePings[channelId] = []);
            if (list.indexOf(m.id) === -1) list.push(m.id);
            if (list.length > 50) list.shift();
        });
    }
    // b) messages Discord already has loaded for the channel
    function cachedPing(guildId, channelId, ack) {
        const uid = me();
        const roles = myRoleIds(guildId);
        const live = (livePings[channelId] || []).filter((id) => newerThan(id, ack));
        let best = live.length ? live.reduce(olderOf) : null;
        const msgs = safe(() => {
            const cm = store("MessageStore").getMessages(channelId);
            return (cm && (cm._array || (cm.toArray && cm.toArray()))) || [];
        }, []);
        for (const m of msgs) {
            if (m && newerThan(m.id, ack) && (!m.author || m.author.id !== uid) && pingsMe(m, uid, roles)) {
                remember(m);
                best = olderOf(best, m.id);
            }
        }
        // c) Discord's recent-mentions list (only ones you haven't read)
        safe(() => {
            const rm = store("RecentMentionsStore");
            const list = (rm.getMentions && rm.getMentions()) || [];
            for (const m of list) if ((m.channel_id || m.channelId) === channelId && newerThan(m.id, ack)) {
                remember(m);
                best = olderOf(best, m.id);
            }
        });
        return best;
    }

    // ── results found ahead of time, so a tap opens the ping instantly ──────
    const found = {}; // channelId -> { ack, result }
    const inFlight = {}; // channelId -> Promise

    // returns a Promise of { id, how } (or a fallback) - never rejects
    function findPingMessageId(guildId, channelId) {
        const ack = lastReadId(channelId);
        const quick = cachedPing(guildId, channelId, ack);
        if (quick) return Promise.resolve({ id: quick, how: "already loaded" });
        const f = found[channelId];
        if (f && f.ack === ack && f.result) return Promise.resolve(f.result);
        if (inFlight[channelId]) return inFlight[channelId];

        const notes = [];
        const uid = me();
        const roles = myRoleIds(guildId);
        notes.push(ack ? "last read found" : "no last-read point");
        const quiet = (p, label) => p.catch((e) => {
            notes.push(`${label} error ${(e && (e.status || e.message)) || e}`);
            return { msgs: [] };
        });
        const base = { channel_id: channelId, sort_by: "timestamp", sort_order: "asc" };
        if (ack) base.min_id = ack;
        // all at once (one round trip instead of up to six one after another):
        //   the first unread page (catches role pings), your name pings, and @everyone/@here
        const asks = [
            quiet(search(guildId, base), "unread"),
            uid ? quiet(search(guildId, Object.assign({ mentions: uid }, base)), "name") : Promise.resolve({ msgs: [] }),
            quiet(search(guildId, Object.assign({ mention_everyone: true }, base)), "everyone"),
        ];
        const p = Promise.all(asks)
            .then(([unread, named, everyone]) => {
                let best = null;
                unread.msgs.forEach((m) => pingsMe(m, uid, roles) && (best = olderOf(best, m.id)));
                if (named.msgs[0]) best = olderOf(best, named.msgs[0].id);
                if (everyone.msgs[0]) best = olderOf(best, everyone.msgs[0].id);
                if (best) return { id: best, how: "oldest unread ping" };
                // role ping further down than the first page: keep paging the unread messages
                const page = (offset) => {
                    if (!ack || offset >= 100) return Promise.resolve(null);
                    return quiet(search(guildId, Object.assign({ offset }, base)), "unread").then(({ msgs }) => {
                        const hit = msgs.find((m) => pingsMe(m, uid, roles));
                        if (hit) return { id: hit.id, how: "oldest unread ping" };
                        return msgs.length < 25 ? null : page(offset + 25);
                    });
                };
                return unread.msgs.length < 25 ? null : page(25);
            })
            .then((r) => {
                if (r) return r;
                // nothing unread pings you: fall back to your newest ping, then where you stopped reading
                return quiet(search(guildId, { channel_id: channelId, mentions: uid }), "newest").then(({ msgs }) =>
                    msgs[0] ? { id: msgs[0].id, how: "newest name ping" } : ack ? { id: ack, how: "where you stopped reading" } : null);
            })
            .then((r) => {
                status.lastSearch = notes.join(", ");
                if (r) found[channelId] = { ack, result: r };
                delete inFlight[channelId];
                changed();
                return r;
            }, () => {
                delete inFlight[channelId];
                return null;
            });
        inFlight[channelId] = p;
        return p;
    }

    // look up the top 3 pings in the background, spaced out (Discord limits how fast you can search)
    function prefetch(guildId, list) {
        list.slice(0, 3).forEach((c, i) => {
            const ack = lastReadId(c.id);
            const f = found[c.id];
            if (inFlight[c.id] || (f && f.ack === ack) || cachedPing(guildId, c.id, ack)) return;
            found[c.id] = { ack, result: null }; // mark as started for this read point
            setTimeout(() => safe(() => findPingMessageId(guildId, c.id)), 300 + i * 800);
        });
    }

    // Open the chat AT the message. jumpToMessage only scrolls a chat that is already open (from the
    // channel list it silently does nothing), so first open the chat with Discord's own message link,
    // then jumpToMessage once it's open to scroll + highlight.
    function navigate(guildId, channelId, messageId) {
        const path = `/channels/${guildId}/${channelId}/${messageId}`;
        // Discord's own deep link first: it is what the app itself uses for message links on phones.
        // transitionTo is only a fallback if the link is refused (it may exist but do nothing on mobile).
        const viaRouter = () =>
            safe(() => {
                props("trans", "transitionTo").transitionTo(path);
                return true;
            }, false);
        // 1) Discord's internal link handler - what the working "Jump To Top" plugin uses on mobile
        const viaOpenUrl = safe(() => {
            props("openUrl", "openUrl").openUrl(`https://discord.com${path}`);
            return true;
        }, false);
        if (viaOpenUrl) {
            [450, 1100, 2000].forEach((ms) =>
                setTimeout(() => safe(() => props("jump", "jumpToMessage").jumpToMessage({ channelId, messageId, flash: true, jumpType: "ANIMATED" })), ms),
            );
            return "openUrl";
        }
        const opened =
            (safe(() => {
                const pr = Linking.openURL(`discord://-${path}`);
                if (pr && typeof pr.catch === "function")
                    pr.catch(() => {
                        status.lastJump += " (link refused, used router)";
                        viaRouter();
                    });
                return true;
            }, false) && "message link") ||
            (viaRouter() && "transitionTo");
        // scroll + highlight once the chat is on screen (harmless if it already is)
        [700, 1600].forEach((ms) =>
            setTimeout(() => safe(() => props("jump", "jumpToMessage").jumpToMessage({ channelId, messageId, flash: true })), ms),
        );
        return opened || (props("jump", "jumpToMessage") ? "jumpToMessage only" : null);
    }

    function jumpToPing(guildId, channel) {
        if (channel.dm) {
            // DMs open at your first unread message by themselves
            const ok = safe(() => { props("openUrl", "openUrl").openUrl(`https://discord.com/channels/@me/${channel.id}`); return true; }, false)
                || safe(() => { Linking.openURL(`discord://-/channels/@me/${channel.id}`); return true; }, false);
            status.lastJump = `DM -> ${ok ? "opened" : "no way to open it"}`;
            return Promise.resolve();
        }
        status.lastJump = `looking for the ping in #${channel.name}…`;
        const f = found[channel.id];
        if (!(f && f.result) && !cachedPing(guildId, channel.id, lastReadId(channel.id))) toast(`Ping Feed: finding the ping in #${channel.name}…`);
        return findPingMessageId(guildId, channel.id).then((hit) => {
            if (!hit) {
                status.lastJump = `no message found for #${channel.name} (${status.lastSearch || "no search"}) -> opened channel`;
                const ok = safe(() => {
                    props("openUrl", "openUrl").openUrl(`https://discord.com/channels/${guildId}/${channel.id}`);
                    return true;
                }, false) || safe(() => {
                    Linking.openURL(`discord://-/channels/${guildId}/${channel.id}`);
                    return true;
                }, false) || safe(() => {
                    props("trans", "transitionTo").transitionTo(`/channels/${guildId}/${channel.id}`);
                    return true;
                }, false);
                toast(`Ping Feed: couldn't find the exact ping in #${channel.name}${ok ? ", opened the channel" : ""} (${status.lastSearch || "no search"})`);
                return;
            }
            const via = navigate(guildId, channel.id, hit.id);
            status.lastJump = via ? `#${channel.name}: ${hit.how} -> ${via}` : `#${channel.name}: found (${hit.how}) but no way to open it`;
            if (!via) toast("Ping Feed: found the ping but couldn't open it");
        });
    }

    // ── the box ────────────────────────────────────────────────────────────
    // ── who pinged you and what they said ──────────────────────────────────
    const texts = {}; // message id -> "Name: message"
    let textIds = [];
    const watchers = new Set(); // boxes on screen: told when a preview or search result arrives
    const changed = () => watchers.forEach((f) => safe(f));
    function readable(m) {
        const a = m.author || {};
        const who = a.globalName || a.global_name || a.username || "Someone";
        let t = String(m.content || "")
            .replace(/<@!?(\d+)>/g, (_, id) => "@" + safe(() => { const u = store("UserStore").getUser(id); return u.globalName || u.username; }, "someone"))
            .replace(/<@&\d+>/g, "@role")
            .replace(/<#(\d+)>/g, (_, id) => "#" + safe(() => store("ChannelStore").getChannel(id).name, "channel"))
            .replace(/<a?:(\w+):\d+>/g, ":$1:")
            .replace(/\|\|[\s\S]+?\|\|/g, "[spoiler]")
            .replace(/\s+/g, " ").trim();
        if (!t) {
            const files = m.attachments || [];
            const stickers = m.sticker_items || m.stickerItems || [];
            t = files.length ? (files.length > 1 ? `sent ${files.length} files` : "sent a file") : stickers.length ? "sent a sticker" : "sent a message";
        }
        return `${who}: ${t.length > 140 ? t.slice(0, 140) + "…" : t}`;
    }
    function remember(m) {
        if (!m || !m.id || texts[m.id]) return;
        const t = safe(() => readable(m), null);
        if (!t) return;
        texts[m.id] = t;
        textIds.push(m.id);
        if (textIds.length > 300) textIds.splice(0, 100).forEach((id) => delete texts[id]);
    }
    // the words of the same message a tap would take you to
    function previewOf(guildId, channelId) {
        const ack = lastReadId(channelId);
        const f = found[channelId];
        const id = cachedPing(guildId, channelId, ack) || (f && f.ack === ack && f.result && f.result.id);
        return (id && texts[id]) || "";
    }

    // ── mark as read, with Discord's own function ──────────────────────────
    function markRead(channelId) {
        return safe(() => {
            const channel = store("ChannelStore").getChannel(channelId);
            const ack = props("ackChannel", "ackChannel", "bulkAck");
            if (!channel || !ack) return false;
            ack.ackChannel(channel);
            delete livePings[channelId];
            return true;
        }, false);
    }
    function markOne(c) {
        toast(markRead(c.id) ? `Marked ${c.dm ? c.name : "#" + c.name} as read` : "Couldn't mark it as read");
    }
    // one at a time, so Discord isn't hit with a burst of requests
    function markAll(list) {
        const todo = list.slice();
        const total = todo.length;
        let ok = 0;
        const next = () => {
            const c = todo.shift();
            if (!c || stopped) return toast(ok === total ? `Marked ${ok} as read` : `Marked ${ok} of ${total} as read`);
            if (markRead(c.id)) ok++;
            setTimeout(next, 350);
        };
        next();
    }
    // asks once more before clearing everything
    function MarkAll({ list }) {
        const [sure, setSure] = React.useState(false);
        React.useEffect(() => {
            if (!sure) return undefined;
            const t = setTimeout(() => setSure(false), 4000);
            return () => clearTimeout(t);
        }, [sure]);
        return h(Pressable, { hitSlop: 10, onPress: () => { if (sure) markAll(list); setSure(!sure); }, style: { paddingVertical: 2 } },
            h(Text, { style: { color: sure ? COLORS.red : COLORS.sub, fontSize: 12, fontWeight: "700" } }, sure ? `Tap again to clear ${list.length}` : "Mark all read"));
    }
    const ReadButton = ({ c }) =>
        h(Pressable, {
            hitSlop: 8, onPress: () => markOne(c), accessibilityLabel: "Mark as read",
            style: ({ pressed }) => ({ width: 32, height: 32, marginLeft: 10, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.border, opacity: pressed ? 0.5 : 1 }),
        }, h(Text, { style: { color: COLORS.text, fontSize: 15, fontWeight: "800" } }, "✓"));

    // Keep a value up to date with Discord's stores. They change on every message in every server, so
    // recalculate at most once every 800 ms, and only redraw if the result is really different.
    function useLive(names, compute, sig) {
        const [value, setValue] = React.useState(compute);
        React.useEffect(() => {
            let wait = null;
            let last = sig(value);
            const run = () => {
                wait = null;
                const next = compute();
                const s = sig(next);
                if (s === last) return;
                last = s;
                setValue(next);
            };
            const later = () => {
                if (!wait) wait = setTimeout(run, 800);
            };
            const now = () => {
                if (wait) clearTimeout(wait);
                run();
            };
            const subs = names.map((n) => [store(n), n === "SelectedGuildStore" ? now : later])
                .filter(([s]) => s && typeof s.addChangeListener === "function");
            subs.forEach(([s, f]) => s.addChangeListener(f));
            watchers.add(later);
            run();
            return () => {
                watchers.delete(later);
                if (wait) clearTimeout(wait);
                subs.forEach(([s, f]) => safe(() => s.removeChangeListener(f)));
            };
        }, []);
        return value;
    }

    const Badge = ({ n }) =>
        h(
            View,
            { style: { minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, backgroundColor: COLORS.red, alignItems: "center", justifyContent: "center" } },
            h(Text, { style: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" } }, n > 99 ? "99+" : String(n)),
        );

    // ── unread DMs and group chats ─────────────────────────────────────────
    const nameOf = (u) => (u && (u.globalName || u.username)) || "Someone";
    const lastDm = {}; // channel id -> message id
    function dmPings() {
        const all = safe(() => Object.values(store("ChannelStore").getMutablePrivateChannels() || {}), []);
        const out = [];
        for (const ch of all) {
            const n = ch && mentionCount(ch.id);
            if (!n || safe(() => store("UserGuildSettingsStore").isChannelMuted(null, ch.id), false)) continue;
            const users = (ch.recipients || []).map((id) => safe(() => store("UserStore").getUser(id), null)).filter(Boolean);
            const group = ch.type === 3;
            const u = users[0];
            const icon = group
                ? (ch.icon ? `https://cdn.discordapp.com/channel-icons/${ch.id}/${ch.icon}.png?size=96` : null)
                : u && u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=96` : null;
            out.push({
                id: ch.id, dm: true, count: n, icon, name: (group && ch.name) || users.slice(0, 3).map(nameOf).join(", ") || "Direct message",
                category: group ? "Group chat" : "Direct message", guild: { id: "@me" },
                newest: safe(() => store("ReadStateStore").lastMessageId(ch.id), null) || ch.lastMessageId || "0",
            });
        }
        return out;
    }
    function dmPreview(channelId) {
        const m = safe(() => store("MessageStore").getLastMessage(channelId), null);
        if (m) remember(m);
        const live = lastDm[channelId];
        const id = m && (!live || newerThan(m.id, live)) ? m.id : live;
        return (id && texts[id]) || "";
    }

    // every channel with an unread ping, across all servers, newest first
    function allPings() {
        const guilds = safe(() => Object.values(store("GuildStore").getGuilds() || {}), []);
        const grs = store("GuildReadStateStore");
        const out = [];
        for (const g of guilds) {
            if (!g || !g.id) continue;
            // skip servers without pings fast (if that store exists; otherwise check every channel)
            if (grs && safe(() => grs.getMentionCount(g.id), 1) === 0) continue;
            for (const c of pingedChannels(g.id)) {
                const live = livePings[c.id];
                const newest = (live && live[live.length - 1]) || safe(() => store("ReadStateStore").lastMessageId(c.id), null) || "0";
                out.push(Object.assign({ guild: g, newest }, c));
            }
        }
        if (storage.dms !== false) out.push(...dmPings());
        out.sort((a, b) => (newerThan(a.newest, b.newest) ? -1 : a.newest === b.newest ? 0 : 1));
        out.slice(0, 15).forEach((p) => { p.preview = p.dm ? dmPreview(p.id) : previewOf(p.guild.id, p.id); });
        return out;
    }

    const iconUrl = (g) => (g && g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=96` : null);
    const initials = (name) => String(name || "?").split(/\s+/).map((w) => w[0] || "").join("").slice(0, 3);

    function Tile({ p }) {
        const url = p.dm ? p.icon : iconUrl(p.guild);
        return h(
            Pressable,
            {
                onPress: () => jumpToPing(p.guild.id, p),
                onLongPress: () => toast(p.preview || (p.dm ? p.name : `${p.guild.name || "Server"} · #${p.name}`)),
                style: ({ pressed }) => ({ width: 66, alignItems: "center", marginRight: 4, opacity: pressed ? 0.6 : 1 }),
            },
            h(
                View,
                { style: { width: 46, height: 46 } },
                url
                    ? h(Image, { source: { uri: url }, style: { width: 46, height: 46, borderRadius: 15 } })
                    : h(View, { style: { width: 46, height: 46, borderRadius: 15, backgroundColor: COLORS.border, alignItems: "center", justifyContent: "center" } },
                        h(Text, { style: { color: COLORS.text, fontSize: 14, fontWeight: "700" } }, initials(p.dm ? p.name : p.guild.name))),
                h(
                    View,
                    {
                        style: {
                            position: "absolute", right: -5, bottom: -5, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10,
                            backgroundColor: COLORS.red, borderWidth: 3, borderColor: COLORS.box, alignItems: "center", justifyContent: "center",
                        },
                    },
                    h(Text, { style: { color: "#FFFFFF", fontSize: 10, fontWeight: "800" } }, p.count > 99 ? "99+" : String(p.count)),
                ),
            ),
            h(Text, { numberOfLines: 1, style: { color: COLORS.text, fontSize: 11, fontWeight: "600", marginTop: 6, maxWidth: 64 } }, p.dm ? p.name : `#${p.name}`),
        );
    }

    const FEED_STORES = ["ReadStateStore", "GuildReadStateStore", "GuildChannelStore", "GuildStore"];
    const feedSig = (list) => list.map((p) => `${p.id}:${p.count}:${p.name}:${p.preview || ""}`).join();
    function useFeed() {
        const list = useLive(FEED_STORES, allPings, feedSig);
        // look up the newest 3 in the background so tapping is instant
        React.useEffect(() => {
            safe(() => list.filter((p) => !p.dm).slice(0, 3).forEach((p) => prefetch(p.guild.id, [p])));
        }, [list]);
        return list;
    }

    // In "Over notifications" mode the channel list strip isn't shown, so it does no work at all.
    const PingFeed = () => (storage.enabled === false || where() === "notifications" ? null : h(FeedStrip));

    const FeedStrip = React.memo(function FeedStrip() {
        const list = useFeed();
        status.boxRenders++;
        if (!list.length) return null;
        return h(
            View,
            {
                style: {
                    marginHorizontal: 8, marginTop: 6, marginBottom: 4, paddingTop: 6, paddingBottom: 8, borderRadius: 14,
                    backgroundColor: COLORS.box, borderWidth: 1, borderColor: COLORS.border,
                },
            },
            h(Text, { style: { color: COLORS.red, fontSize: 11, fontWeight: "800", letterSpacing: 0.6, paddingHorizontal: 12, paddingBottom: 6 } },
                `PING FEED · ${list.length}`),
            h(
                ScrollView,
                { horizontal: true, showsHorizontalScrollIndicator: false, contentContainerStyle: { paddingHorizontal: 8, paddingTop: 2 } },
                list.slice(0, 30).map((p) => h(Tile, { key: p.id, p })),
            ),
        );
    });

    // where the feed shows: "notifications" (overlay when you open notifications), "channels" (strip at the
    // top of the channel list) or "both"
    const where = () => storage.where || "notifications";

    // ── the overlay: a sheet that slides up over the notifications screen ──
    const SHEET_KEY = "pingfeed-sheet";
    let sheetsCache = null;
    const getSheets = () => sheetsCache || (sheetsCache = safe(() => metro.findByProps("openLazy", "hideActionSheet"), null));
    const getActionSheet = () => safe(() => metro.findByProps("ActionSheet").ActionSheet, null);
    const closeSheet = () => safe(() => getSheets().hideActionSheet(SHEET_KEY));

    function Row({ p }) {
        const url = p.dm ? p.icon : iconUrl(p.guild);
        return h(
            Pressable,
            {
                onPress: () => {
                    closeSheet();
                    setTimeout(() => jumpToPing(p.guild.id, p), 300);
                },
                style: ({ pressed }) => ({
                    flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 9,
                    backgroundColor: pressed ? COLORS.border : "transparent",
                }),
            },
            url
                ? h(Image, { source: { uri: url }, style: { width: 40, height: 40, borderRadius: 13 } })
                : h(View, { style: { width: 40, height: 40, borderRadius: 13, backgroundColor: COLORS.border, alignItems: "center", justifyContent: "center" } },
                    h(Text, { style: { color: COLORS.text, fontSize: 13, fontWeight: "700" } }, initials(p.dm ? p.name : p.guild.name))),
            h(
                View,
                { style: { flex: 1, marginLeft: 12, marginRight: 8 } },
                h(Text, { numberOfLines: 1, style: { color: COLORS.text, fontSize: 15, fontWeight: "700" } }, p.dm ? p.name : `#${p.name}`),
                h(Text, { numberOfLines: 1, style: { color: COLORS.muted, fontSize: 12, marginTop: 1 } }, p.dm ? p.category : p.guild.name || "Server"),
                p.preview ? h(Text, { numberOfLines: 2, style: { color: COLORS.sub, fontSize: 13, marginTop: 2 } }, p.preview) : null,
            ),
            h(
                View,
                { style: { minWidth: 24, height: 24, paddingHorizontal: 7, borderRadius: 12, backgroundColor: COLORS.red, alignItems: "center", justifyContent: "center" } },
                h(Text, { style: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" } }, p.count > 99 ? "99+" : String(p.count)),
            ),
            h(ReadButton, { c: p }),
        );
    }

    function FeedSheet() {
        const list = useFeed();
        const body = h(
            View,
            { style: { paddingBottom: 24 } },
            h(View, { style: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 4, paddingBottom: 6 } },
                h(Text, { style: { flex: 1, color: COLORS.red, fontSize: 12, fontWeight: "800", letterSpacing: 0.6 } }, list.length ? `PINGS · ${list.length}` : "ALL CAUGHT UP"),
                list.length ? h(MarkAll, { list }) : null),
            h(ScrollView, { style: { maxHeight: 420 } }, list.slice(0, 50).map((p) => h(Row, { key: p.id, p }))),
            h(Text, { style: { color: COLORS.sub, fontSize: 12, paddingHorizontal: 16, paddingTop: 8 } }, "Swipe down to see your notifications."),
        );
        const AS = getActionSheet();
        return AS ? h(AS, null, body) : h(View, { style: { backgroundColor: COLORS.box, borderTopLeftRadius: 16, borderTopRightRadius: 16 } }, body);
    }

    function openFeedSheet(force) {
        if (!force && !allPings().length) return; // nothing to show: just let notifications open
        safe(() => getSheets().openLazy(Promise.resolve({ default: FeedSheet }), SHEET_KEY, {}));
        status.lastSheet = new Date().toLocaleTimeString();
    }

    // Run attempt() now. If that screen isn't loaded yet, wait for Discord to load it instead of searching
    // over and over. Apps without that ability (Kettu) check again with longer and longer gaps.
    let timer = null;
    let stopped = false;
    function whenReady(paths, attempt) {
        if (safe(attempt, false)) return;
        if (typeof metro.onPath === "function") {
            const off = metro.onPath(paths, () => {
                if (stopped || safe(attempt, false)) off();
            });
            unpatches.push(off);
            return;
        }
        let wait = 1000;
        let tries = 0;
        const loop = () => {
            if (stopped || safe(attempt, false) || ++tries > 25) return;
            wait = Math.min(wait * 1.5, 20000);
            timer = setTimeout(loop, wait);
        };
        timer = setTimeout(loop, wait);
    }

    // ── hook the bell (notifications) button: Discord opens notifications as usual, then the feed slides up ──
    const BELL = "modules/main_tabs_v2/native/you_bar/YouBarNotificationsButton.tsx";
    const wrappedPress = new WeakMap();
    function wrapPress(fn) {
        if (wrappedPress.has(fn)) return wrappedPress.get(fn);
        const w = function () {
            const r = fn.apply(this, arguments);
            if (storage.enabled !== false && where() !== "channels") setTimeout(() => openFeedSheet(false), 450);
            return r;
        };
        wrappedPress.set(fn, w);
        return w;
    }
    // find the first element with an onPress in what the button draws, and copy it with ours
    function addToPress(el, depth) {
        if (!el || typeof el !== "object" || depth > 6 || !el.props) return el;
        if (typeof el.props.onPress === "function") return React.cloneElement(el, { onPress: wrapPress(el.props.onPress) });
        const kids = el.props.children;
        if (Array.isArray(kids)) {
            let done = false;
            const next = kids.map((k) => {
                if (done) return k;
                const c = addToPress(k, depth + 1);
                if (c !== k) done = true;
                return c;
            });
            return done ? React.cloneElement(el, null, ...next) : el;
        }
        if (kids && typeof kids === "object") {
            const c = addToPress(kids, depth + 1);
            return c !== kids ? React.cloneElement(el, null, c) : el;
        }
        return el;
    }
    function hookBell() {
        if (status.bell === "ok") return true;
        const exp = exportsByPath(BELL);
        if (!exp) {
            status.bell = "waiting: bell not loaded yet";
            return false;
        }
        let n = 0;
        for (const key of safe(() => Object.keys(exp), [])) {
            const c = safe(() => exp[key], null);
            if (!c || !(key === "default" || /Notification/.test(key))) continue;
            const after = (args, res) => safe(() => addToPress(res, 0), res);
            if (typeof c === "function") {
                unpatches.push(patcher.after(key, exp, after));
                n++;
            } else if (typeof c === "object" && typeof c.type === "function") {
                unpatches.push(patcher.after("type", c, after)); // memo
                n++;
            } else if (typeof c === "object" && typeof c.render === "function") {
                unpatches.push(patcher.after("render", c, after)); // forwardRef
                n++;
            }
        }
        status.bell = n ? "ok" : "found the file, but no button in it";
        return n > 0;
    }

    // ── hook the channel list (plain function -> applies on next redraw, e.g. switching servers) ──
    function hookChannelList() {
        if (status.hook === "ok") return true;
        const exp = exportsByPath(CHANNEL_LIST);
        if (!exp || typeof exp.default !== "function") {
            status.hook = "waiting: channel list not loaded yet";
            return false;
        }
        unpatches.push(
            patcher.after("default", exp, (args, res) => {
                if (!res) return res;
                // always the same shape (box may render nothing) so the list never remounts when pings change
                return h(View, { style: { flex: 1 } }, h(PingFeed, { key: "ping-feed" }), h(View, { key: "list-feed", style: { flex: 1 } }, res));
            }),
        );
        status.hook = "ok";
        return true;
    }

    function Settings() {
        const [, force] = React.useReducer((x) => x + 1, 0);
        const [help, setHelp] = React.useState(false);
        const line = (t) => h(Text, { style: { color: COLORS.sub, fontSize: 12, paddingHorizontal: 16, marginTop: 4 } }, t);
        return h(
            ScrollView,
            { style: { flex: 1 }, contentContainerStyle: { paddingTop: 12, paddingBottom: 60 } },
            h(
                Pressable,
                {
                    onPress: () => {
                        storage.enabled = storage.enabled === false;
                        force();
                    },
                    style: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12 },
                },
                h(
                    View,
                    { style: { flex: 1 } },
                    h(Text, { style: { color: COLORS.text, fontSize: 16, fontWeight: "600" } }, "Show ping feed"),
                    h(Text, { style: { color: COLORS.sub, fontSize: 13, marginTop: 2 } }, "Pings from every server. Tap one to jump to it, or ✓ to mark it as read."),
                ),
                h(ReactNative.Switch, { value: storage.enabled !== false, onValueChange: () => { storage.enabled = storage.enabled === false; force(); } }),
            ),
            h(View, { style: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12 } },
                h(View, { style: { flex: 1 } },
                    h(Text, { style: { color: COLORS.text, fontSize: 16, fontWeight: "600" } }, "Include DMs"),
                    h(Text, { style: { color: COLORS.sub, fontSize: 13, marginTop: 2 } }, "Unread DMs and group chats too, except muted ones.")),
                h(ReactNative.Switch, { value: storage.dms !== false, onValueChange: (v) => { storage.dms = v; changed(); force(); } })),
            h(Text, { style: { color: COLORS.sub, fontSize: 12, fontWeight: "800", letterSpacing: 0.6, paddingHorizontal: 16, marginTop: 12, marginBottom: 4 } }, "WHERE TO SHOW IT"),
            [["notifications", "Over notifications", "Slides up when you tap the bell (only when you have pings)."],
                ["channels", "Channel list", "A strip at the top of every server's channel list."],
                ["both", "Both", ""]].map(([k, title, sub]) =>
                h(
                    Pressable,
                    { key: k, onPress: () => { storage.where = k; force(); }, style: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 } },
                    h(View, { style: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: where() === k ? COLORS.red : COLORS.sub, alignItems: "center", justifyContent: "center", marginRight: 12 } },
                        where() === k ? h(View, { style: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.red } }) : null),
                    h(View, { style: { flex: 1 } },
                        h(Text, { style: { color: COLORS.text, fontSize: 15, fontWeight: "600" } }, title),
                        sub ? h(Text, { style: { color: COLORS.sub, fontSize: 12, marginTop: 1 } }, sub) : null),
                )),
            h(Pressable, { onPress: () => openFeedSheet(true), style: { margin: 16, padding: 12, borderRadius: 12, backgroundColor: COLORS.border, alignItems: "center" } },
                h(Text, { style: { color: COLORS.text, fontSize: 15, fontWeight: "700" } }, "Show the overlay now")),
            h(Pressable, { onPress: () => setHelp(!help), style: { paddingHorizontal: 16, paddingVertical: 12 } },
                h(Text, { style: { color: COLORS.sub, fontSize: 13, fontWeight: "600" } }, help ? "Hide details" : "Something not working?")),
            help && line(`Ping Feed ${VERSION} diagnostics`),
            help && line(`bell hook: ${status.bell || "not started"} · last overlay: ${status.lastSheet || "never"}`),
            help && line(`channel list hook: ${status.hook} · feed draws ${status.boxRenders} · channels from ${status.channelsSource}`),
            help && line(`last jump: ${status.lastJump}`),
            help && line(`last search: ${status.lastSearch || "none"}`),
        );
    }

    // ── self-repair after a partial update ─────────────────────────────────
    // Render's CDN can briefly serve a new manifest with old code; Kettu then stores the old code under
    // the new hash and a normal Refetch never downloads it again. If our code's VERSION doesn't match
    // the manifest's "version", force Kettu to re-download the code and restart us (max 3 tries).
    function selfRepair(NAME) {
        const want = safe(() => vendetta.plugin.manifest.version, null);
        if (!want || want === VERSION) {
            storage.__repairTries = 0;
            return;
        }
        const tries = (storage.__repairTries || 0) + 1;
        storage.__repairTries = tries;
        if (tries > 3) {
            toast(`${NAME}: couldn't finish updating to ${want}. Remove it and install it again from the same link.`);
            return;
        }
        toast(`${NAME}: finishing update to ${want}…`);
        setTimeout(() => {
            const P = safe(() => vendetta.plugins, null);
            const id = safe(() => vendetta.plugin.id, null);
            if (!P || !id) return;
            safe(() => {
                P.plugins[id].manifest.hash = "repair-" + Date.now();
            });
            Promise.resolve(safe(() => P.fetchPlugin(id), null))
                .then(() => {
                    const js = safe(() => P.plugins[id].js, "") || "";
                    if (js.indexOf(`const VERSION = "${want}"`) === -1) {
                        toast(`${NAME}: the update isn't ready yet, will try again next time Discord starts`);
                        return;
                    }
                    P.stopPlugin(id, false);
                    P.startPlugin(id);
                })
                .catch(() => {});
        }, 8000);
    }

    return {
        onLoad() {
            safe(() => selfRepair("Ping Feed"));
            safe(() => metro.common.FluxDispatcher.subscribe("MESSAGE_CREATE", onMessageCreate));
            stopped = false;
            whenReady([CHANNEL_LIST], hookChannelList);
            whenReady([BELL], hookBell);
        },
        onUnload() {
            stopped = true;
            safe(() => metro.common.FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessageCreate));
            if (timer) clearTimeout(timer);
            closeSheet();
            unpatches.splice(0).forEach((u) => safe(u));
            status.hook = "not started";
            status.bell = "not started";
        },
        settings: Settings,
        health: () => (status.hook === "ok" || status.bell === "ok" ? { ok: true, text: "Working" } : { ok: false, text: "Starting: open a server or tap the bell once" }),
    };
})()
