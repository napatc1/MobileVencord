/*
 * Ping Feed - a Vencord user plugin
 * Shows every channel you have an unread ping in - from every server - in the empty space under your
 * server list: the server's icon, the channel name and a red count. Click one to jump straight to the
 * ping (not the newest message). It disappears once you've read that channel.
 */

import { definePluginSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import definePlugin, { OptionType } from "@utils/types";
import { findStoreLazy } from "@webpack";
import {
    ActiveJoinedThreadsStore, ChannelStore, createRoot, FluxDispatcher, GuildChannelStore, GuildMemberStore,
    GuildReadStateStore, GuildStore, IconUtils, MessageStore, NavigationRouter, React, ReadStateStore, RestAPI, showToast, Tooltip,
    UserStore
} from "@webpack/common";

const settings = definePluginSettings({
    hideMuted: {
        type: OptionType.BOOLEAN,
        description: "Don't show pings from muted channels (or channels in a muted category)",
        default: true,
    },
    hideMutedServers: {
        type: OptionType.BOOLEAN,
        description: "Also hide pings from servers you've muted",
        default: false,
    },
    showChannelName: {
        type: OptionType.BOOLEAN,
        description: "Show the channel name under each server icon",
        default: true,
    },
});

// ── muted channels ──
const UserGuildSettingsStore: any = findStoreLazy("UserGuildSettingsStore");
/** True when this channel, its category or (if the setting is on) its whole server is muted. */
function isMutedChannel(guildId: string, ch: any): boolean {
    if (!settings.store.hideMuted) return false;
    try {
        const s = UserGuildSettingsStore;
        if (s.isChannelMuted?.(guildId, ch.id)) return true;
        if (ch.parent_id && s.isChannelMuted?.(guildId, ch.parent_id)) return true; // muted category (or a thread's channel)
        if (settings.store.hideMutedServers && s.isMuted?.(guildId)) return true;
    } catch { }
    return false;
}

// ── pings recorded live (exact message ids, so a click lands right on the ping) ──
const livePings = new Map<string, { ids: string[]; at: number; author?: string; text?: string; }>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

function pingsMe(m: any, guildId: string | undefined) {
    const me = UserStore.getCurrentUser()?.id;
    if (!me || m?.author?.id === me) return false;
    if (m.mention_everyone) return true;
    if ((m.mentions ?? []).some((u: any) => (u?.id ?? u) === me)) return true;
    const roles: string[] = guildId ? GuildMemberStore.getMember(guildId, me)?.roles ?? [] : [];
    return (m.mention_roles ?? []).some((r: string) => roles.includes(r));
}

function onMessageCreate(e: any) {
    try {
        const m = e?.message;
        const channelId = e?.channelId ?? m?.channel_id;
        const guildId = e?.guildId ?? m?.guild_id ?? ChannelStore.getChannel(channelId)?.guild_id;
        if (!m?.id || !channelId || !guildId || e.optimistic) return;
        if (!pingsMe(m, guildId)) return;
        const entry = livePings.get(channelId) ?? { ids: [], at: 0 };
        if (!entry.ids.includes(m.id)) entry.ids.push(m.id);
        if (entry.ids.length > 50) entry.ids.shift();
        entry.at = Date.now();
        entry.author = m.member?.nick ?? m.author?.global_name ?? m.author?.username;
        entry.text = typeof m.content === "string" ? m.content.slice(0, 120) : undefined;
        livePings.set(channelId, entry);
        // let the read-state store count the mention first, then redraw
        setTimeout(emit, 0);
    } catch { }
}

// ── which channels have pings right now (Discord's own red-badge counts) ──
interface Ping {
    guildId: string;
    channelId: string;
    channelName: string;
    count: number;
    sortKey: number;
}

const snowflakeTime = (id?: string | null) => (id ? Number(BigInt(id) >> 22n) + 1420070400000 : 0);

function collectPings(): Ping[] {
    const out: Ping[] = [];
    const guilds = Object.values(GuildStore.getGuilds() ?? {}) as any[];
    for (const g of guilds) {
        if (!GuildReadStateStore.getMentionCount(g.id)) continue; // skip servers with no pings fast
        const data: any = GuildChannelStore.getChannels(g.id);
        const chans: any[] = [...(data?.SELECTABLE ?? []), ...(data?.VOCAL ?? [])].map(c => c?.channel ?? c);
        const threads = Object.values(ActiveJoinedThreadsStore.getActiveJoinedThreadsForGuild?.(g.id) ?? {})
            .flatMap((byParent: any) => Object.values(byParent ?? {}))
            .map((t: any) => t?.channel ?? t);
        for (const ch of [...chans, ...threads]) {
            if (!ch?.id) continue;
            const count = ReadStateStore.getMentionCount(ch.id);
            if (!count) continue;
            if (isMutedChannel(g.id, ch)) continue;
            const live = livePings.get(ch.id);
            out.push({
                guildId: g.id,
                channelId: ch.id,
                channelName: ch.name ?? "channel",
                count,
                sortKey: live?.at || snowflakeTime(ReadStateStore.lastMessageId(ch.id)),
            });
        }
    }
    // forget recorded pings for channels you've read
    for (const id of [...livePings.keys()]) if (!ReadStateStore.getMentionCount(id)) livePings.delete(id);
    return out.sort((a, b) => b.sortKey - a.sortKey); // newest ping first
}

const samePings = (a: Ping[], b: Ping[]) =>
    a.length === b.length && a.every((x, i) => x.channelId === b[i].channelId && x.count === b[i].count);

/** Like useStateFromStores, but recomputes at most once every `ms` (Discord's read-state store fires on
 *  every message in every channel, and recomputing on each one wastes CPU in busy servers). */
function useThrottledStores<T>(stores: any[], get: () => T, deps: any[], same: (a: T, b: T) => boolean, ms = 600): T {
    const getRef = React.useRef(get);
    getRef.current = get;
    const [value, setValue] = React.useState<T>(get);
    React.useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        let last = 0;
        const run = () => {
            timer = null;
            last = Date.now();
            const next = getRef.current();
            setValue(prev => (same(prev, next) ? prev : next));
        };
        const onChange = () => {
            if (timer) return;
            timer = setTimeout(run, Math.max(0, ms - (Date.now() - last)));
        };
        stores.forEach(s => s.addChangeListener(onChange));
        run();
        return () => {
            stores.forEach(s => s.removeChangeListener(onChange));
            if (timer) clearTimeout(timer);
        };
    }, deps);
    return value;
}

function usePings() {
    const [, force] = React.useReducer((x: number) => x + 1, 0);
    React.useEffect(() => {
        listeners.add(force);
        return () => void listeners.delete(force);
    }, []);
    const [tick, force2] = React.useReducer((x: number) => x + 1, 0);
    React.useEffect(() => {
        listeners.add(force2);
        return () => void listeners.delete(force2);
    }, []);
    return useThrottledStores([ReadStateStore, GuildReadStateStore, GuildChannelStore, UserGuildSettingsStore], collectPings, [tick], samePings, 750);
}

// ── finding the exact ping ──
async function search(guildId: string, query: Record<string, string | number | boolean>): Promise<any[]> {
    const run = () => RestAPI.get({ url: `/guilds/${guildId}/messages/search`, query });
    let res: any = await run();
    if (res?.status === 202) { // Discord is still indexing that channel
        await new Promise(r => setTimeout(r, 1500));
        res = await run();
    }
    const groups: any[] = res?.body?.messages ?? [];
    return groups.map(g => (Array.isArray(g) ? g.find(m => m?.hit) ?? g[0] : g)).filter(Boolean);
}

const older = (a: string | null, b: string | null) => (!a ? b : !b ? a : BigInt(a) < BigInt(b) ? a : b);

const foundPings = new Map<string, { ack: string | null; id: string | null; }>();

async function findPing(guildId: string, channelId: string): Promise<string | null> {
    const lastRead = ReadStateStore.ackMessageId(channelId);
    const cached = foundPings.get(channelId);
    if (cached && cached.ack === lastRead && cached.id) return cached.id;
    const id = await findPingUncached(guildId, channelId, lastRead);
    if (id) foundPings.set(channelId, { ack: lastRead, id });
    return id;
}

async function findPingUncached(guildId: string, channelId: string, lastRead: string | null): Promise<string | null> {
    const after = (id: string) => !lastRead || BigInt(id) > BigInt(lastRead);
    // no network: pings we saw arrive, or messages Discord already has loaded
    let best: string | null = null;
    for (const id of livePings.get(channelId)?.ids ?? []) if (after(id)) best = older(best, id);
    for (const m of ((MessageStore.getMessages(channelId) as any)?._array ?? []) as any[])
        if (m?.id && after(m.id) && pingsMe(m, guildId)) best = older(best, m.id);
    if (best) return best;
    // otherwise ask Discord's search, all at once (one round trip)
    const me = UserStore.getCurrentUser()?.id;
    const quiet = (q: Promise<any[]>) => q.catch(() => [] as any[]);
    const base: Record<string, string | number | boolean> = { channel_id: channelId, sort_by: "timestamp", sort_order: "asc" };
    if (lastRead) base.min_id = lastRead;
    const [unread, named, everyone] = await Promise.all([
        quiet(search(guildId, base)),
        quiet(search(guildId, { ...base, mentions: me })),
        quiet(search(guildId, { ...base, mention_everyone: true })),
    ]);
    for (const m of unread) if (pingsMe(m, guildId)) best = older(best, m.id);
    if (named[0]) best = older(best, named[0].id);
    if (everyone[0]) best = older(best, everyone[0].id);
    return best ?? ReadStateStore.getOldestUnreadMessageId(channelId) ?? lastRead ?? null;
}

// Background scan: look up every ping in the feed ahead of time, one at a time with a gap
// (Discord rate-limits search), so clicking a tile opens it instantly.
const scanQueue: Ping[] = [];
const scanned = new Map<string, string | null>(); // channel -> last-read point it was scanned at
let scanning = false;
let scanStopped = false;
function scanAll(pings: Ping[]) {
    for (const p of pings) {
        const ack = ReadStateStore.ackMessageId(p.channelId);
        if (scanned.has(p.channelId) && scanned.get(p.channelId) === ack) continue;
        scanned.set(p.channelId, ack);
        scanQueue.push(p);
    }
    void pumpScan();
}
async function pumpScan() {
    if (scanning) return;
    scanning = true;
    scanStopped = false;
    while (scanQueue.length && !scanStopped) {
        const p = scanQueue.shift()!;
        if (!ReadStateStore.getMentionCount(p.channelId)) continue;
        const ack = ReadStateStore.ackMessageId(p.channelId);
        if (foundPings.get(p.channelId)?.ack === ack) continue;
        await findPing(p.guildId, p.channelId).catch(() => null);
        await new Promise(r => setTimeout(r, 1200));
    }
    scanning = false;
}

async function jump(p: Ping) {
    const quick = livePings.get(p.channelId)?.ids.length || foundPings.get(p.channelId)?.ack === ReadStateStore.ackMessageId(p.channelId);
    if (!quick) showToast({ text: `Finding the ping in #${p.channelName}…`, variant: "secondary" });
    const id = await findPing(p.guildId, p.channelId);
    NavigationRouter.transitionTo(`/channels/${p.guildId}/${p.channelId}${id ? "/" + id : ""}`);
}

// ── UI ──
const badge: React.CSSProperties = {
    position: "absolute", right: -4, bottom: -4, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 8,
    background: "var(--status-danger, #f23f43)", color: "#fff", fontSize: 11, fontWeight: 800, lineHeight: "16px",
    textAlign: "center", boxShadow: "0 0 0 3px var(--background-tertiary, #1e1f22)", boxSizing: "border-box",
};

function Tile({ p }: { p: Ping; }) {
    const g: any = GuildStore.getGuild(p.guildId);
    const icon = g?.icon ? IconUtils.getGuildIconURL({ id: g.id, icon: g.icon, canAnimate: false, size: 96 }) : null;
    const initials = (g?.name ?? "?").split(/\s+/).map((w: string) => w[0]).join("").slice(0, 3);
    const live = livePings.get(p.channelId);
    const tip = `${g?.name ?? "Server"} · #${p.channelName}` + (live?.author ? `\n${live.author}: ${live.text || "(attachment)"}` : "");
    return (
        <Tooltip text={tip} position="right">
            {(tp: any) => (
                <div
                    {...tp}
                    role="button"
                    tabIndex={0}
                    onClick={() => jump(p)}
                    style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, cursor: "pointer", width: 64, marginBottom: 8 }}
                >
                    <div style={{ position: "relative", width: 40, height: 40 }}>
                        {icon
                            ? <img src={icon} alt="" style={{ width: 40, height: 40, borderRadius: 12, objectFit: "cover", display: "block" }} />
                            : <div style={{ width: 40, height: 40, borderRadius: 12, background: "var(--background-primary)", color: "var(--header-primary)", fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{initials}</div>}
                        <span style={badge}>{p.count > 99 ? "99+" : p.count}</span>
                    </div>
                    {settings.store.showChannelName && (
                        <div style={{ maxWidth: 64, color: "var(--text-normal, #dbdee1)", fontSize: 10, fontWeight: 600, lineHeight: "12px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            #{p.channelName}
                        </div>
                    )}
                </div>
            )}
        </Tooltip>
    );
}

function PingFeed() {
    const pings = usePings();
    React.useEffect(() => {
        if (pings.length) scanAll(pings);
    }, [pings]);
    if (!pings.length) return null;
    return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%", paddingTop: 6 }}>
            <div style={{ width: 32, height: 2, borderRadius: 1, background: "var(--background-modifier-accent, #3f4147)", marginBottom: 8 }} />
            <div style={{ color: "var(--status-danger, #f23f43)", fontSize: 10, fontWeight: 800, letterSpacing: ".05em", marginBottom: 6 }}>PINGS</div>
            {pings.map(p => <Tile key={p.channelId} p={p} />)}
        </div>
    );
}

// ── keep our box right under the last button of the server list (+ / Discover) ──
// Found by Discord's keyboard-navigation ids, not class names (those change every update).
let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
let observer: MutationObserver | null = null;
let scheduled = 0;

function anchor(): Element | null {
    const last = document.querySelector('[data-list-item-id="guildsnav___guild-discover-button"]')
        ?? document.querySelector('[data-list-item-id="guildsnav___create-join-button"]');
    if (!last) return null;
    // climb to the wrapper that sits next to the servers (stop when a sibling holds server items)
    let el: Element = last;
    while (el.parentElement) {
        const sibs = Array.from(el.parentElement.children);
        if (sibs.some(s => s !== el && s.querySelector?.('[data-list-item-id^="guildsnav___"]'))) return el;
        el = el.parentElement;
    }
    return null;
}

let lastAnchor: Element | null = null;
function ensureHost() {
    scheduled = 0;
    // fast path: still in place, nothing to look up
    if (host?.isConnected && lastAnchor?.isConnected && host.previousElementSibling === lastAnchor) return;
    const a = anchor();
    if (!a?.parentElement) return;
    lastAnchor = a;
    if (host?.isConnected && host.previousElementSibling === a) return;
    if (!host) {
        host = document.createElement("div");
        host.id = "vc-pingfeed";
        host.style.cssText = "display:flex;justify-content:center;width:100%;";
        root = createRoot(host);
        root.render(<ErrorBoundary noop><PingFeed /></ErrorBoundary>);
    }
    a.parentElement.insertBefore(host, a.nextSibling);
}

export default definePlugin({
    name: "PingFeed",
    description: "Every unread ping, from every server, under your server list: server icon, channel and a red count. Click to jump straight to the ping.",
    authors: [{ name: "napatc1", id: 0n }],
    settings,

    start() {
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessageCreate);
        observer = new MutationObserver(() => {
            // at most ~4 checks a second, however busy the page is
            if (!scheduled) scheduled = setTimeout(ensureHost, 250) as unknown as number;
        });
        observer.observe(document.body, { childList: true, subtree: true });
        ensureHost();
    },

    stop() {
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessageCreate);
        observer?.disconnect();
        observer = null;
        if (scheduled) clearTimeout(scheduled);
        scheduled = 0;
        root?.unmount();
        root = null;
        host?.remove();
        host = null;
        livePings.clear();
        foundPings.clear();
        scanned.clear();
        scanQueue.length = 0;
        scanStopped = true;
    },
});
