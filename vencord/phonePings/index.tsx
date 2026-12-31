/*
 * Phone Pings - a Vencord user plugin
 * Sends your DMs and pings to the free Bark app on your iPhone. Tapping one opens that exact DM or channel
 * in whichever app owns discord:// links on the phone (Rain, Kettu or normal Discord).
 * Only works while Discord is open on this PC.
 */

import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import definePlugin, { OptionType, PluginNative } from "@utils/types";
import { findStoreLazy } from "@webpack";
import {
    ChannelStore, GuildMemberStore, GuildRoleStore, GuildStore, IconUtils, ReadStateStore, RelationshipStore, SelectedChannelStore,
    showToast, UserStore, WindowStore
} from "@webpack/common";

const Native = VencordNative.pluginHelpers.PhonePings as PluginNative<typeof import("./native")>;
const UserGuildSettingsStore: any = findStoreLazy("UserGuildSettingsStore");
const SessionsStore: any = findStoreLazy("SessionsStore");

const settings = definePluginSettings({
    barkLink: {
        type: OptionType.STRING,
        description: "In the Bark app press Copy, then paste it here. Keep it private: anyone with it can send you notifications.",
        default: "",
    },
    dms: {
        type: OptionType.BOOLEAN,
        displayName: "DMs",
        description: "Send DMs",
        default: true,
    },
    groupChats: {
        type: OptionType.BOOLEAN,
        description: "Send every message in group chats (pings in them are always sent)",
        default: true,
    },
    serverPings: {
        type: OptionType.BOOLEAN,
        description: "Send pings from servers",
        default: true,
    },
    everyone: {
        type: OptionType.BOOLEAN,
        displayName: "@everyone and roles",
        description: "Count @everyone, @here and role pings too",
        default: true,
    },
    calls: {
        type: OptionType.BOOLEAN,
        description: "Send incoming calls",
        default: true,
    },
    showText: {
        type: OptionType.BOOLEAN,
        description: "Include the message text. Turn off to send only who and where (everything sent passes through Bark's server)",
        default: true,
    },
    pauseOnPhone: {
        type: OptionType.BOOLEAN,
        description: "Stay quiet while Discord is open on your phone. Just after you close it, unread pings can come up to 3 minutes late. Calls are always sent",
        default: true,
    },
    skipOpenChat: {
        type: OptionType.BOOLEAN,
        description: "Don't send messages from the chat you're looking at on this PC (turn off if this Discord runs on a server nobody looks at)",
        default: true,
    },
    jumpToMessage: {
        type: OptionType.BOOLEAN,
        description: "Open at the exact message instead of the bottom of the chat",
        default: false,
    },
});

const SILENT = 1 << 12; // sent with @silent
const DM = 1, GROUP_DM = 3;

/** Accepts the plain link, or whatever Bark's Copy button gives you (a whole curl command). */
function parseLink(pasted: string): { server: string; key: string; } | null {
    try {
        const url = new URL(pasted.match(/https:\/\/[^\s'"]+/)![0]);
        let key: string | undefined = url.pathname.split("/").filter(Boolean)[0];
        if (!key || key === "push") key = pasted.match(/device_key["'\s:=]+([\w-]+)/)?.[1];
        return key && key !== "YOUR_KEY" ? { server: url.origin, key } : null;
    } catch {
        return null;
    }
}

/** At most 20 notifications a minute, so a spammer can't flood your phone. */
let sentAt: number[] = [];
function tooMany() {
    const now = Date.now();
    sentAt = sentAt.filter(t => now - t < 60_000);
    if (sentAt.length >= 20) return true;
    sentAt.push(now);
    return false;
}

let warned = false;
async function send(title: string, body: string, link: string, group: string, icon?: string, call = false) {
    const bark = parseLink(settings.store.barkLink);
    if (!bark) return { ok: false, error: "Paste your Bark link in the settings first" };
    const res = await Native.push(bark.server, {
        device_key: bark.key,
        title: title.slice(0, 120),
        body: body.slice(0, 500) || "New message",
        url: link,
        group: group.slice(0, 60),
        ...(icon?.startsWith("https://") ? { icon } : {}),
        ...(call ? { level: "timeSensitive" } : {}),
    });
    if (!res.ok && !warned) {
        warned = true; // say it once, not on every message
        showToast({ text: `Phone Pings: ${res.error}`, variant: "critical" });
    }
    if (res.ok) warned = false;
    return res;
}

// ── is Discord open on the phone right now? ──
// Discord lists every device you're connected on. The phone drops off that list after you leave the app, but
// it takes about 2.5 minutes, so pings are held and sent if the phone disappears before you read them.
const HOLD_MS = 4 * 60_000;
interface Held { at: number; channelId: string; messageId: string; send(): void; }
let held: Held[] = [];
let phoneWasOpen = false;
let lastNote = "";

const phoneSessions = () => (Object.values(SessionsStore.getSessions?.() ?? {}) as any[])
    .filter(s => s?.clientInfo?.client === "mobile");
const phoneOpen = () => phoneSessions().some(s => s.status !== "offline");

function wasRead(h: Held) {
    try {
        const ack = ReadStateStore.ackMessageId(h.channelId);
        return !!ack && BigInt(ack) >= BigInt(h.messageId);
    } catch {
        return false;
    }
}

function onSessions() {
    const open = phoneOpen();
    const note = `phone ${open ? "open" : "closed"} [${phoneSessions().map(s => `${s.clientInfo.os} ${s.status} active=${s.active}`).join(", ")}]`;
    if (note !== lastNote) Native.note(lastNote = note);
    if (phoneWasOpen && !open) {
        const now = Date.now();
        const missed = held.filter(h => now - h.at < HOLD_MS && !wasRead(h));
        held = [];
        missed.forEach(h => h.send());
    }
    phoneWasOpen = open;
}

let poll: ReturnType<typeof setInterval> | undefined;
let listening = false;
let lastError = "";
const checkPhone = () => {
    try {
        if (!listening) {
            SessionsStore.addChangeListener(checkPhone);
            listening = true;
        }
        onSessions();
    } catch (err) {
        if (String(err) !== lastError) Native.note(`couldn't check the phone: ${lastError = String(err)}`);
    }
};

function sendOrHold(channelId: string, messageId: string, go: () => void) {
    if (!settings.store.pauseOnPhone || !phoneOpen()) return go();
    phoneWasOpen = true;
    held = held.filter(h => Date.now() - h.at < HOLD_MS).slice(-14);
    held.push({ at: Date.now(), channelId, messageId, send: go });
}

const nameOf = (u: any) => u?.global_name || u?.globalName || u?.username || "Someone";

function readable(m: any, guildId?: string): string {
    let text: string = (m.content ?? "")
        .replace(/<@!?(\d+)>/g, (_: string, id: string) => {
            const nick = guildId && GuildMemberStore.getNick(guildId, id);
            return `@${nick || nameOf(UserStore.getUser(id) ?? m.mentions?.find((u: any) => u.id === id))}`;
        })
        .replace(/<@&(\d+)>/g, (_: string, id: string) => `@${(guildId && GuildRoleStore.getRole(guildId, id)?.name) || "role"}`)
        .replace(/<#(\d+)>/g, (_: string, id: string) => `#${ChannelStore.getChannel(id)?.name ?? "channel"}`)
        .replace(/<a?:(\w+):\d+>/g, ":$1:")
        .replace(/\|\|[\s\S]+?\|\|/g, "[spoiler]");
    if (m.attachments?.length) text += ` [${m.attachments.length === 1 ? "file" : `${m.attachments.length} files`}]`;
    if (m.sticker_items?.length) text += " [sticker]";
    if (!text.trim() && m.embeds?.length) text = m.embeds[0].title || m.embeds[0].description || "[embed]";
    return text.trim();
}

function pingsMe(m: any, me: string, guildId?: string): boolean {
    if ((m.mentions ?? []).some((u: any) => (u?.id ?? u) === me)) return true;
    if (!settings.store.everyone || !guildId) return false;
    const s = UserGuildSettingsStore;
    if (m.mention_everyone && !s.isSuppressEveryoneEnabled?.(guildId)) return true;
    if (!m.mention_roles?.length || s.isSuppressRolesEnabled?.(guildId)) return false;
    const roles = GuildMemberStore.getMember(guildId, me)?.roles ?? [];
    return m.mention_roles.some((r: string) => roles.includes(r));
}

function isMuted(ch: any, guildId?: string): boolean {
    const s = UserGuildSettingsStore;
    if (s.isChannelMuted?.(guildId ?? null, ch.id)) return true;
    if (!guildId) return false;
    return !!(s.isMuted?.(guildId) || (ch.parent_id && s.isChannelMuted?.(guildId, ch.parent_id)));
}

function onMessage({ message: m, optimistic }: any) {
    if (optimistic || !m?.id || !settings.store.barkLink) return;
    const me = UserStore.getCurrentUser()?.id;
    if (!me || !m.author || m.author.id === me || (m.flags & SILENT)) return;
    if (RelationshipStore.isBlocked(m.author.id) || (RelationshipStore as any).isIgnored?.(m.author.id)) return;

    const ch: any = ChannelStore.getChannel(m.channel_id);
    if (!ch) return;
    const guildId: string | undefined = ch.guild_id || undefined;
    const pinged = pingsMe(m, me, guildId);

    if (guildId ? !(settings.store.serverPings && pinged)
        : ch.type === GROUP_DM ? !(settings.store.groupChats || pinged)
            : !(ch.type === DM && settings.store.dms)) return;
    if (isMuted(ch, guildId)) return;
    // you're already looking at this chat on the PC
    if (settings.store.skipOpenChat && WindowStore.isFocused() && SelectedChannelStore.getChannelId() === ch.id) return;

    const author = (guildId && (m.member?.nick || GuildMemberStore.getNick(guildId, m.author.id))) || nameOf(m.author);
    const guildName = guildId && GuildStore.getGuild(guildId)?.name;
    const where = guildId ? `#${ch.name} · ${guildName}` : ch.type === GROUP_DM ? ch.name || "Group chat" : "";
    sendOrHold(ch.id, m.id, () => void (tooMany() || send(
        where ? `${author} (${where})` : author,
        settings.store.showText ? readable(m, guildId) : "New message",
        `discord://-/channels/${guildId ?? "@me"}/${ch.id}${settings.store.jumpToMessage ? `/${m.id}` : ""}`,
        guildName || where || author,
        IconUtils.getUserAvatarURL(m.author, false, 128),
    )));
}

const rung = new Set<string>();
function onCall(e: any) {
    const channelId = e?.channelId ?? e?.call?.channel_id;
    const ringing = e?.ringing ?? e?.call?.ringing;
    const me = UserStore.getCurrentUser()?.id;
    if (!me || !channelId) return;
    if (!ringing?.includes(me)) return void rung.delete(channelId);
    if (rung.has(channelId) || !settings.store.calls || !settings.store.barkLink) return;
    rung.add(channelId);
    const ch: any = ChannelStore.getChannel(channelId);
    if (!ch || isMuted(ch) || tooMany()) return;
    const who = ch.name || nameOf(UserStore.getUser(ch.recipients?.[0]));
    send(who, "Incoming call", `discord://-/channels/@me/${channelId}`, who, undefined, true);
}

export default definePlugin({
    name: "PhonePings",
    description: "Sends your DMs and pings to your iPhone (Bark app). Tapping one opens that exact chat in Rain.",
    authors: [{ name: "napatc1", id: 0n }],
    settings,

    settingsAboutComponent: () => (
        <Button
            onClick={async () => {
                const id = SelectedChannelStore.getChannelId();
                const ch: any = id && ChannelStore.getChannel(id);
                const res = await send("Phone Pings works!", "Tap me: this should open the chat you have open on your PC.",
                    ch ? `discord://-/channels/${ch.guild_id || "@me"}/${ch.id}` : "discord://-/channels/@me", "Test");
                showToast(res.ok ? { text: "Sent! Check your phone", variant: "success" } : { text: `Didn't work: ${res.error}`, variant: "critical" });
            }}
        >
            Send a test to my phone
        </Button>
    ),

    start() {
        Native.note("started");
        // also look every 15 seconds, in case Discord doesn't announce a change
        poll = setInterval(checkPhone, 15_000);
    },
    stop() {
        clearInterval(poll);
        try { SessionsStore.removeChangeListener(checkPhone); } catch { }
        listening = false;
        held = [];
    },

    flux: {
        MESSAGE_CREATE(e: any) { try { onMessage(e); } catch (err) { console.error("[PhonePings]", err); } },
        CONNECTION_OPEN() { setTimeout(checkPhone, 3000); },
        CALL_CREATE(e: any) { try { onCall(e); } catch (err) { console.error("[PhonePings]", err); } },
        CALL_UPDATE(e: any) { try { onCall(e); } catch (err) { console.error("[PhonePings]", err); } },
        CALL_DELETE(e: any) { rung.delete(e?.channelId ?? e?.call?.channel_id); },
    },
});
