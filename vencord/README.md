# Installing the Vencord plugins (Windows)

Vencord can't add plugins from a link. You copy them into Vencord's folder and build it yourself. It takes about 10 minutes the first time.

## 1. Install these first

- [Git](https://git-scm.com/downloads)
- [Node.js](https://nodejs.org) (the LTS version)

Then open **PowerShell** and run:
```
npm install -g pnpm
```
If it says running scripts is disabled, run this, then try again:
```
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## 2. Download Vencord

```
cd $HOME\Documents
git clone https://github.com/Vendicated/Vencord
cd Vencord
pnpm install --frozen-lockfile
```

## 3. Add the plugins

1. [Download this repo as a ZIP](https://github.com/napatc1/MobileVencord/archive/refs/heads/main.zip) and unzip it.
2. Open its `vencord` folder and copy the plugin folders you want: `pingBox`, `pingFeed`, `phonePings`, `readAsYouGo`, `secondsTimestamps`.
3. Paste them into `Documents\Vencord\src\userplugins`. Create the `userplugins` folder if it isn't there.

It should look like this: `Vencord\src\userplugins\pingBox\index.tsx`

## 4. Put it into Discord

Fully quit Discord (right-click its icon by the clock → **Quit Discord**), then run:
```
cd $HOME\Documents\Vencord
pnpm build
pnpm inject
```
Choose your Discord, then **Install**.

## 5. Turn them on

Open Discord → **Settings → Vencord → Plugins** and switch on **PingBox**, **PingFeed**, **PhonePings**, **ReadAsYouGo** and **SecondsTimestamps**.

## PhonePings: Discord pings on your iPhone that open the exact chat

1. Install **Bark** from the App Store, open it and allow notifications.
2. In Bark press **Copy**. Send that to your PC (keep it private: anyone with it can send you notifications).
3. In Discord on your PC open the **PhonePings** settings and paste it.
4. Press **Send a test to my phone**.

Your PC has to be on with Discord open. Everything it sends passes through Bark's server; turn off "Include the message text" to send only who and where.

## Good to know

- **Discord updated and everything is gone?** Do step 4 again. Your settings are still saved.
- **Changed or updated a plugin?** Do step 4 again.
- **Don't use the normal Vencord installer afterwards.** It replaces this version, and the custom plugins disappear.
- **Already used Vencord before?** This version keeps its settings in `Documents\Vencord\settings`. To keep your old ones, copy the `settings` and `themes` folders from `%APPDATA%\Vencord` into `Documents\Vencord`.
