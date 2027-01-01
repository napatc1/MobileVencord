# Mobile Vencord

Discord plugins, themes and a font for **Rain** and **Kettu** (iPhone), plus a few plugins for **Vencord** (PC).

**Pick what you use:**
[Rain](#rain-iphone) · [Kettu](#kettu-iphone) · [Vencord](#vencord-pc) · [Themes and font](#themes-and-font) · [Problems?](#problems)

> Changing Discord with mods is against Discord's Terms of Service. Use them at your own risk.

---

## Rain (iPhone)

Rain can't add plugins from a link, so this is a copy of Rain with all the plugins already inside.

### Step 1: Install Rain

1. Download the newest `.ipa` from the official page: **[RainTweak releases](https://codeberg.org/raincord/RainTweak/releases/latest)**
2. Put it on your iPhone with a sideloading app, such as [iloader](https://github.com/nab138/iloader).
3. Open it and log in.

Already have Rain? Skip to step 2.

### Step 2: Add the plugins

1. Open Rain and **shake your phone**. The Recovery Menu opens.
2. Tap **Load Custom Bundle** and paste this:
   ```
   https://mobilevencord.onrender.com/rain/rain.js
   ```
3. Tap **Load**, then fully close Rain and open it again.

### Step 3: Turn them on

Go to Discord settings → **My Plugins** and switch on the ones you want. Each one shows how to use it and if it's working.

| Plugin | What it does | How to use it |
|---|---|---|
| **Ping Box** | Shows channels where you were pinged, and who said what | Look at the top of a server's channel list. Tap one to jump to the ping, or **✓** to mark it as read. |
| **Ping Feed** | Shows pings from all your servers, plus unread DMs | Tap the bell. Tap one to open it, or **✓** to mark it as read. |
| **Voice Transcriber** | Turns voice messages and videos into text | Hold the message → **Transcribe**. The first time, it helps you [add a free key](#voice-transcriber-setup). |
| **ValidUser** | Fixes `@unknown-user` | Hold the message → **Fix @Mentions**. |
| **ValidChannel** | Fixes `#unknown` | Hold the message → **Fix #Channels**. |
| **Battery Saver** | Makes Discord lighter, and finds what makes it slow | Just turn it on. If Discord feels slow, open its settings and run the 20-second test. |
| **Lift Bottom Buttons** | Makes the bottom buttons on your profile open on the first tap | Just turn it on. |
| **No Suggested** | Hides the Suggested channels section | Just turn it on. |
| **Better Folders (napatc1)** | Opens server folders in a panel | Tap a folder. Leave this off if you use ServerDrawer. |
| **Midnight Layout** | Rounded panels | Just turn it on. Looks best with the Midnight theme. |

**Updating:** Discord settings → **My Plugins** → **Check for update** → **Restart Rain**. If that doesn't work, do step 2 again.

**New version acting weird?** Do step 2 with `https://mobilevencord.onrender.com/rain/rain-previous.js` to go back one version.

**Going back to normal Rain:** shake your phone → **Reset Bundle**.

---

## Kettu (iPhone)

1. Open Discord settings → Kettu → **Plugins**.
2. Tap **+** and paste one of these links.
3. Turn the plugin on.

**Ping Box**: pinged channels at the top of each server
```
https://mobilevencord.onrender.com/plugins/ping-box/
```

**Ping Feed**: pings from all your servers when you tap the bell
```
https://mobilevencord.onrender.com/plugins/ping-feed/
```

**Voice Transcriber**: turns voice messages into text ([needs a free key](#voice-transcriber-setup))
```
https://mobilevencord.onrender.com/plugins/voice-transcriber/
```

**Better Folders**: tap a folder to see its servers in a panel
```
https://mobilevencord.onrender.com/plugins/better-folders/
```

**No Suggested**: hides the Suggested channels section
```
https://mobilevencord.onrender.com/plugins/no-suggested/
```

**Midnight Layout**: rounded panels
```
https://mobilevencord.onrender.com/plugins/midnight-layout/
```

*Read As You Go is in this repo too, but the phone version isn't finished and doesn't do anything yet.*

---

## Voice Transcriber setup

You only do this once.

1. Turn on **Voice Transcriber** and open its settings.
2. Tap **Get a free key**. Sign in to Groq, create an API key and copy it.
3. Paste it in the box and tap **Test key**.

Now hold any voice message and tap **Transcribe**.

- Keep your key private. Don't share it with anyone.
- Tapping Transcribe sends that one voice message to Groq to turn it into text. Nothing is sent unless you tap it.

---

## Themes and font

Copy a link, then paste it in the **Themes** or **Fonts** page of Rain or Kettu.

**Midnight theme**
```
https://mobilevencord.onrender.com/midnight-theme.json
```

**Midnight Glass theme** (see-through look)
```
https://mobilevencord.onrender.com/midnight-glass-theme.json
```

**Figtree font**
```
https://mobilevencord.onrender.com/fonts/figtree.json
```

---

## Vencord (PC)

| Plugin | What it does |
|---|---|
| **PingBox** | Pinged channels at the top of the channel list |
| **PingFeed** | Pings from every server, under your server list |
| **ReadAsYouGo** | Marks messages read as you scroll, only up to what you've seen |
| **SecondsTimestamps** | Shows seconds on message times |

Vencord can't add plugins from a link either. Follow the steps in **[vencord/README.md](vencord/README.md)**.

---

## Problems?

| Problem | Try this |
|---|---|
| A new plugin isn't in Rain | Shake → **Load Custom Bundle** → paste the link again → close and reopen Rain |
| Rain won't open properly | Shake → **Reset Bundle** |
| Kettu says it can't find the plugin | Copy the whole link, including the `/` at the end |
| "Transcribe" isn't there | Check the plugin is on, and that you're holding a voice message |
| PC plugins disappeared | Discord updated itself. Run `pnpm inject` again |

---

## Credits

- [Rain](https://codeberg.org/raincord/rain) by the raincord team. The version here is an unofficial copy, so please don't report its bugs to them.
- ValidUser by fshin, o.oer and kmmiio99o ([source](https://github.com/fshinz/Revenge-Plugins))
- Midnight look based on [midnight-discord](https://github.com/refact0r/midnight-discord) by refact0r
