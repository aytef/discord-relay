# discord-audio-relay

Plays the audio of your Windows or macOS computer in a Discord voice channel through your own Discord bot.

```
Windows: program → companion app (capture, Opus) ──wss──▶ reverse proxy ──ws──▶ bot (VPS, Go) ──▶ Discord voice channel
```

**What it does**

- **Plays any audio of your computer** in a Discord voice channel: one program, everything except Discord, or everything.
- **Runs with your own bot**, either on a server (Docker, behind a reverse proxy) or as a **local bot** that the app starts itself, without any server.
- **Soundboard:** buttons with your own sounds, global shortcuts, folders (groups) with drag and drop, a see-through window you can pin and lock, and control from a phone through a QR code. See [Soundboard](#soundboard).
- English and German, light and dark, your own accent colour; several people can use one bot.

| Folder | Contents |
|---|---|
| `bot/` | Discord bot and WebSocket relay in **Go**. Passes the Opus packets through without re-encoding (no FFmpeg). See [The bot](#the-bot) |
| `app/core/` | Platform-independent core of the app (timing, Opus, connection, program selection, soundboard decoding, mixing and storage), testable on Linux |
| `app/src-tauri/`, `app/ui/` | Desktop app (Tauri): capture through WASAPI process loopback on Windows and Core Audio on macOS, plus the user interface |
| `docs/` | Release notes |

> **Note:** The app and the bot speak English and German (see [Languages](#languages)). The app's labels are quoted below in their English wording; in German the same labels
> read "server-adresse", "lokaler bot", "muted here" and so on.

`DISCORD_OWNER_ID` is the **manager**. The manager can allow further users (see [Several users](#several-users)). Each user has exactly one paired device. The bot runs on
**any number of servers**: it joins the voice channel you are in and follows you when you switch, also to another server.

## 1. Create the Discord application

1. <https://discord.com/developers/applications> → **New Application** → page **Bot** → **Reset Token**. Put the token only into `.env`.
   "Privileged Gateway Intents" are **not** needed. Turn "Public Bot" off (then only you can invite it, to any server where you have the required permissions).
2. Invite the bot (insert your application ID). Permissions: view channel, connect, speak:
   `https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot%20applications.commands&permissions=3146752`
   Open the same link again for every further server (the bot also prints it to its log on startup).
   Only someone with "Manage Server" on that server can invite it.
3. Turn on developer mode in Discord and copy **your user ID**.

## 2. Bot on a VPS

    cp .env.example .env && chmod 600 .env     # fill in
    docker compose up -d --build
    docker compose logs -f                     # "Logged in as …"
    curl http://127.0.0.1:8790/health          # ok

Then in Discord: join a voice channel → **`/test`**. If you hear two tones, the connection and the encryption work.
More commands on a server: `/join`, `/leave`, `/status`. **In a direct message to the bot:** `/relay` (status with buttons to pair, unpair and
refresh), `/pair`, `/unpair` (also `/status`). As soon as the app has redeemed a code, the bot confirms it (like the other replies, visible only to you and dismissible).
Open the DM by clicking the bot in the member list; direct messages from server members must be allowed for that. Discord sometimes shows global commands only
after a reload (Ctrl+R). Only you see the replies.

**Following:** While the bot is in a channel it follows you when you change channel or server; a running playback continues once the
connection is up again. After `/leave` it stays away until you start again or run `/join`. If you leave the voice channel, or go to a server without
the bot (or into a channel it may not enter), it stays where it is.

Without Docker: see [The bot](#the-bot).

### Several users

Only the manager, in the DM: **`/relay` → "Manage users"**. **Add** opens an input for a user name or user ID (the person
must be on a server with the bot; if only a nickname matches, you choose from the hits). Users are removed through the selection menu.
At most 25 users, stored in `allowed.json` in the data folder. Allowed users use everything else like you: they pair their own app by DM
(`/relay`) and need the companion app and network access to the relay address (for example your VPN if the address is private). If you withdraw access,
their app is signed out immediately.

**Status display** on the bot: green "Free", red "Busy: display name". Busy means someone is sending right now. **Everyone** on the bot's servers can see this.

**Invite the bot** (manager only, server operation only): the link button under `/relay` opens Discord's page to bring the bot to another server.

**Follow servers** (manager only, button under `/relay`, applies to everyone, on by default): off means the bot only follows by itself when the channel changes on
the same server. A new start in the app or `/join` still brings it to any server.

There is **only one voice connection**:
- While someone is sending, others are turned away; **only the manager can take over** (only if they are in a voice channel themselves).
- If nobody is sending, the bot goes to whoever starts next or runs `/join`. It follows only that person.
- Other people's channel names and measurements are not shown. `/relay` and `/status` do show who currently occupies the bot.

## 3. Reverse proxy

The bot speaks plain text and belongs **behind a proxy with TLS**; it must pass WebSockets through. The path `/relay` is enough
(optionally `/health`). If the proxy runs on the same server, keep `BIND_IP=127.0.0.1`; otherwise enter the private address (for example a VPN address),
**not** `0.0.0.0`.

Caddy:

    music.example.org {
        reverse_proxy 127.0.0.1:8790
    }

nginx (inside the `server` block with TLS):

    location /relay {
        proxy_pass http://127.0.0.1:8790;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 1h;
    }

The certificate must be trusted by the computer running the app. With your own certificate authority, install its root certificate in the system
certificate store (the app uses it). `PUBLIC_URL=wss://…/relay` in `.env` shows the address together with the code on `/pair`.

## 4. Build the companion app

Requirements on **Windows**:
- **Windows 11** (capturing single programs is supported by Microsoft from build 20348; Windows 10 is below that and untested)
- [Rust](https://rustup.rs) (default: MSVC)
- Visual Studio Build Tools with **"Desktop development with C++"**
- **CMake** on the PATH (`winget install Kitware.CMake`), for the Opus codec. LLVM is not needed.
- WebView2 (included in Windows 11)
- [Bun](https://bun.sh) on the PATH, for the interface (`winget install Oven-sh.Bun`)
- [Go](https://go.dev/dl) 1.26 or later on the PATH, for the bot (`winget install GoLang.Go`)

On **macOS** (14.4 or later, Apple Silicon) see [macOS](#macos).

Then:

    cargo install tauri-cli --version "^2" --locked
    cd app\src-tauri
    cargo tauri build          # installer: app\target\release\bundle\nsis\
    cargo tauri dev            # for development

Tauri builds the interface itself (`app/ui`: Vite, React, Tailwind, shadcn/ui). If you build or check without `cargo tauri`, run
`bun install && bun run build` in `app/ui` once first, because the Rust part embeds `app/ui/dist`. The sidecar program must also exist
(`app/src-tauri/binaries/`; `go run ./tools/sidecar` in `bot/` builds it for your own machine; to merely check a foreign target an empty file
with the right name is enough).

**With the build script** (from the project folder, Windows and macOS):

    bun tools/build-app.ts         # → build/

`build/` then holds the installer (Windows) or the app and DMG (macOS) **and both programs separately**: `relay-companion` and
`relay-bot` (with `.exe` on Windows). If both are in the same folder, the app finds its bot even without installing. Used separately, what the installer
does is missing: on Windows WebView2 must be present (it comes with Windows 11), and the bot alone needs an `.env` and the settings `ENV_FILE` and `DATA_DIR`
(see the installer's `start-bot.cmd`: it writes exactly these). On macOS the `.app` is the right way, because of the permission for audio capture. Additional arguments are passed on to `cargo tauri build`.

**Parts of the Windows installer.** On the "Components" page you choose **companion app** and **Discord bot**, at least one of them. Updates and a
reinstall keep the choice; deselected parts are removed. Unattended: `/S`, plus `/NOBOT` or `/NOAPP`. The download is always the same
size, only the installation differs.
- **App only:** for use with a bot on a server. The "local bot" tab then shows how to install it later.
- **Bot only:** Start menu → **"Discord Relay Bot"** (`start-bot.cmd`). On first start an `.env` is created and opens in the editor: enter `DISCORD_TOKEN` and
  `DISCORD_OWNER_ID`, save, close the editor. The bot runs as long as the window is open (no autostart). By default it listens only on
  this computer (`ws://127.0.0.1:8790/relay`); other devices need a reverse proxy with TLS. `.env` and data (`bot-data/`) are in the
  installation folder; uninstalling deletes them only with the checkbox for deleting app data.

For this the installer uses an adapted copy of Tauri's NSIS template (`app/src-tauri/windows/installer.nsi`, based on Tauri CLI **2.12.6**, own parts
marked "RELAY"). **With a different Tauri CLI version** fetch that version's template and carry these parts over.

The installer is **not signed**: Windows SmartScreen warns on first start.

### Local bot in the app (without a server)
When setting up, choose the tab **"local bot"** instead of "server address". The app then starts the bundled bot on your computer; it runs only
while the app runs and needs neither a server nor a reverse proxy.

1. <https://discord.com/developers/applications> → **New Application** → **Bot** → **Reset Token** and copy it. "Privileged Gateway Intents" are not needed.
   Do **not** use the token of a bot that is already running elsewhere.
2. Turn on developer mode in Discord, right-click yourself → **Copy User ID**.
3. Enter both in the app. The token is kept in the system's secret store.
4. **Settings → "connection" → "invite"** opens the link in the browser (the icon next to it copies it); invite the bot to your server. There you can also stop the bot ("stop bot") and start it again; "Start" in the player and the next program start start it as well.

**Settings → "connection"** also has the bot's **name**: type a new one and press "rename" (2 to 32 characters; Discord allows only a few changes per hour and says so if it refuses).

You do not have to pair anything; `/pair` is disabled for this bot. Under `/relay` "Pair", "Unpair" and "Manage users" are therefore missing (other devices cannot reach the bot), "Follow servers" stays. The field "Operation" shows whether the bot runs locally or through a server.

### Release packages

`bun tools/release.ts` builds all release packages into `release/` (with `SHA256SUMS`):

| File | Contents |
|---|---|
| `discord-audio-relay-bot_<version>_windows_x64.zip`, `…_windows_arm64.zip`, `…_linux_x64.zip`, `…_linux_arm64.zip` | the bot (`relay-bot`), `.env.example`, `LICENSE` |
| `discord-audio-relay-companion_<version>_windows_x64.zip`, `…_windows_arm64.zip` | the companion app (`relay-companion.exe`), `LICENSE` |
| `discord-audio-relay_<version>_windows_x64-setup.exe`, `…_windows_arm64-setup.exe` | the installer with companion app and bot |

Run it on a Windows PC with the requirements above. The ARM64 build also needs **"MSVC v143 – VS 2022 C++ ARM64 build tools"** in the Visual Studio Build Tools installer
(the script adds the Rust targets itself). `--no-arm64` skips ARM64. `bun tools/release.ts --bots-only` builds only the bot zips and works on any system with Go.
There is no Linux companion app: capturing a single program's audio needs WASAPI (Windows) or Core Audio (macOS). macOS packages are built on a Mac with `bun tools/build-app.ts`.

## 5. Use it

1. Send `/pair` to the bot in a direct message → enter the address and the code in the app (code: 5 minutes, single use). The key is then kept in the
   system's credential store.
2. Choose the audio source:
   - **one program** (including its child processes; with browsers all tabs). The list shows programs that play sound on any active output device.
   - **everything except Discord**: no echo. Windows can exclude only *one* program; Discord in the browser cannot be left out this way.
   - **all computer audio**: including Discord, which causes an echo.
3. Optional **"muted here"** (only for a single program): while the bot plays, the app sets the program in the Windows volume mixer to 0.1 %
   (−60 dB, practically inaudible on the computer) and amplifies the capture by the same amount. A real mute is not possible because then the capture is silent too.
   This applies to the whole program, so with browsers to all tabs and windows. On stopping, on a lost connection, when changing the source and on quitting the
   old volume comes back. If you raise the slider yourself meanwhile, the app stops amplifying and keeps your setting. A safeguard
   prevents the amplification if the capture stays loud despite the lowering. The old values are written to `quiet.json` first and are restored after a crash at the
   next start (if something still stays quiet or muted: volume mixer).
4. The window has a fixed size and its own buttons to minimise and close. **Closing puts the app into the notification area**, it keeps sending. There:
   left click shows the window, right click the menu (show window, start/stop, leave channel, **quit**). A second start only brings the window forward.
   A click on the connection status at the bottom left shows buffer, dropouts and dropped packets.
   **Two views:** the orbit icon in the title bar (or Settings → "appearance" → "view") switches between **player** and **orb**. In the
   orb view the orb is the start/stop button; its ring and motion follow the measured level, next to it are level, buffer, losses and bitrate.
   The grid icon opens the [soundboard](#soundboard). The slider icon opens the settings: **"appearance"** (view, theme, **language** as a drop-down, accent colour), **"connection"** (server or local bot; for the local bot also its **name**, see [Local bot](#local-bot-in-the-app-without-a-server)) and **"info"**. Hovering over an icon shows what it does. The window grows to fit the settings and returns to its size afterwards.
   The dot on the icon shows the state: **green** connected and in a voice channel, **yellow** connected without a voice channel, **red** no connection.
5. Join a voice channel → **start**. The bot joins you. After **stop** it stays for 5 minutes.

### Soundboard

Buttons with your own sounds, played into the voice channel through the bot. Open it with the grid icon in the title bar or **Soundboard** in the tray menu; it is a separate window.

#### Sounds and playing

- **Add sounds** with the **+** button or by dropping files on the window (mp3, wav, ogg, flac, m4a; at most 40 MB and 2 minutes each, 60 sounds). The app copies them into its own folder (`sounds/` next to `settings.json`), so the originals can go.
- **Play** by clicking a button or by its **global shortcut**, which also works while another program has the focus (a game, for example) and while the window is closed. The pencil on a button (or a right click) edits its name, shortcut and volume and moves or removes it. A shortcut needs Ctrl, Alt or Shift, except F1–F24 and the number pad: a bare letter would block typing everywhere. If another program already uses a shortcut, a warning sign shows on the button. A second shortcut, set in the settings of the window, stops all sounds.
- **Sounds play only while the transmission runs** ("Start", also the ▶ button in the soundboard). They are mixed into the same stream as the program's audio, **after** the volume slider and "muted here", so they are neither amplified nor lowered by those. Pressing a sound that is already playing starts it again.

#### Groups

Groups work like folders. **New group** (folder icon in the title bar); click a group's name to fold or unfold it, the pencil renames it, the bin removes it (its sounds stay). **Drag** buttons to reorder them, onto a group's name or into its area to move them in, and drag a group's name to move the whole group; Esc cancels a drag. Dragging uses the pointer, not the browser's drag and drop, so it does not clash with dropping files from Explorer. Sounds also have a group choice in their editor, and arrow buttons for the order, for use without a mouse.

#### The window

It can be resized, **kept on top** of other windows (pin) and **locked** (no more moving or resizing by accident). The slider icon sets the **transparency** of the background (at 0 only the buttons stay visible), the overall volume of the sounds and the stop shortcut. Size, position and all of this are remembered. If a saved position is no longer on a screen, the window opens in the middle. On macOS the transparent window needs Tauri's `macos-private-api` (switched on in the project); this rules out the Mac App Store, which this app does not use.

#### Control from a phone

The slider icon → **Control from a phone** starts a small web server in the local network and shows a **QR code**. Scanning it opens a page with the same buttons and groups, where a tap plays a sound and "Stop all" stops them. The phone can do nothing else: no adding, no shortcuts, no settings.

- **Access:** a random code that sits in the part of the address after `#`, so it never reaches a server or a log; the page sends it with every request. **New code** locks every phone out at once. Too many wrong attempts block the server for a minute.
- **Network:** the server speaks plain HTTP on port 8787 (changeable under "advanced") and only runs while the switch is on, so use it in a network you trust. For HTTPS put your own reverse proxy or VPN in front and enter its address as **public address**: the QR code then points to it. Windows asks once to allow the app through the firewall. If the PC has several network cards, the address in the QR code may be the wrong one: enter the right one as public address.
- Like the sounds on the PC, the page needs the transmission to be running ("Start" on the PC) and says so.
- The server lives in the app core (`app/core/src/remote.rs`, with the page in `remote_page.html`).

#### Backup (export and import)

Settings → **backup** writes your settings and the whole soundboard (sounds, groups, shortcuts, window look) into one `.relaybackup` file, and restores them from it, for example on a new PC. Importing **replaces** the sounds and groups (after a confirmation); a sound that cannot be played or a shortcut that is invalid or used twice is skipped, and the dialog says how many. If anything fails, nothing is changed. **Not included** because it belongs to the PC or is secret: the bot pairing, the Discord token, the chosen program, window position and the phone access code. The format and its checks are in `app/core/src/backup.rs` (file names in the file may not leave the sounds folder).

Latency: the bot buffers about 120 ms against network jitter (at most 500 ms, then old data is dropped); network and Discord come on top.

## Languages

The app and the bot speak **English** and **German**. A new language is one file in each of three places; nothing else has to change.

| Part | File | How it picks the language |
|---|---|---|
| App interface | `app/ui/src/i18n/locales/<code>.json` | Settings → "appearance" → "language": automatic (the language of the system) or a fixed one |
| App tray menu and messages | `app/core/locales/<code>.json` | follows the interface (it tells the Rust side) |
| Bot | `bot/internal/i18n/locales/<code>.json` | each user sees the language of their own Discord client; `BOT_LANGUAGE` in `.env` is the default where that is unknown (the "Free"/"Busy" status) |
| Windows installer | `LangString` lines in `app/src-tauri/windows/installer.nsi` and `"languages"` in `tauri.conf.json` | the language of Windows |

**Adding a language, for example French (`fr`):**

1. Copy `en.json` to `fr.json` in the three folders above and translate the values. Keep the keys and the `{placeholders}`. `"_name"` is the language's name in itself ("Français"); in the bot's file `"_discord"` lists the Discord locales it serves (`["fr"]`).
2. Run the checks: `bun run build` in `app/ui` (`scripts/check-locales.ts` fails on a missing key), `cargo test -p relay-core`, `go test ./...` in `bot/`. The tests compare every file with `en.json`.
3. For the installer add the `LangString` lines for `LANG_FRENCH` and `"French"` to `"languages"`.

Files are found automatically (Vite's glob in the interface, `build.rs` in the app core, `go:embed` in the bot). A text missing in a language falls back to English.

## The bot

Layout of `bot/`:

| Folder | Contents |
|---|---|
| `cmd/relay-bot/` | Entry point and wiring; `relay-bot health` is used by Docker |
| `internal/config/`, `internal/local/` | Settings; operation as a sidecar of the app (messages to the app, commands from the app) |
| `internal/store/` | Pairing, allowed users, settings (`pairing.json`, `allowed.json`, `settings.json`) |
| `internal/relay/` | WebSocket to the app, see [Protocol](#protocol) |
| `internal/voice/` | Voice connection, who owns the bot, jitter buffer, test tone; only `disgo.go` knows the library |
| `internal/discordapp/` | Commands, embeds, management, status display |
| `tools/sidecar/` | Builds the sidecar program of the app |

**Without Docker:** `CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o dist/relay-bot ./cmd/relay-bot`, then start it with a `.env`.
**Never run two bots with the same token at the same time.**
`RELAY_DEBUG=1` additionally logs the *steps* of the voice encryption, without values.
**Never enable the library's debug log level:** disgo would then write every message including the bot token to the log, and dave-go the beginnings of secret keys. Keep this in mind when changing
logging (`internal/voice/davelog.go`).

**As a sidecar of the app:** `bun tools/build-app.ts` builds the app together with the bot (result in `build/`). The bot alone: `go run ./tools/sidecar`
(any target from any machine through `TAURI_ENV_TARGET_TRIPLE`); `cargo tauri build` builds it itself. The app starts it with `RELAY_LOCAL=1`, `DISCORD_TOKEN`,
`DISCORD_OWNER_ID` and `DATA_DIR`, keeps its standard input open as a lifeline (the bot ends when it closes) and reads `@relay {JSON}` lines (`ready`, `servers`, `renamed`, `renamefailed`, `error`) from its standard output. One JSON command per line on its standard input is accepted as well: `{"cmd":"rename","name":"…"}` changes the bot's name at Discord.
A channel change, also on the same server, rebuilds the voice connection: a short gap and a new key exchange.

**Size:** Windows x64 12.2 MB, macOS arm64 11.4 MB, Docker image 22.7 MB.

**Libraries:** [disgo](https://github.com/disgoorg/disgo) (Discord and voice connection) and for DAVE encryption [dave-go](https://github.com/thomas-vilte/dave-go) (Apache 2.0) with [mls-go](https://github.com/thomas-vilte/mls-go) (MIT).
**Risk:** the two DAVE libraries come from a single author, are young, and I found no independent audit. They were only checked roughly: no network or CGO access outside the tests;
file access only in mls-go's storage package, which dave-go does not use. The versions are pinned in `go.mod`/`go.sum`; look at the difference before updating.

## Protocol

One WebSocket connection on `/relay`, through the reverse proxy with TLS (`wss://`). Text messages are JSON, binary messages are **exactly one Opus packet**: 20 ms, 48 kHz, stereo, at most 4000 bytes.

**Login (first message, within 5 s)**

| App → bot | Reply |
|---|---|
| `{"type":"pair","version":1,"code":"ABCD-EFGH","lang":"en"}` | `{"type":"paired","token":"…"}`, then `ready` |
| `{"type":"hello","version":1,"token":"…","lang":"en"}` | `ready` |

`lang` is optional: it is the language of the app, and the bot answers texts for the user (the message of an `error`) in it.

The key is never part of the address (proxies log addresses). Requests with an `Origin` header (browsers) are rejected.

**Afterwards**

| App → bot | Effect |
|---|---|
| `{"type":"start"}` | The bot joins your voice channel if needed and plays |
| binary message | one Opus packet (dropped before `start`) |
| `{"type":"stop"}` | Playback off, the bot stays in the channel for another 5 minutes |
| `{"type":"leave"}` | The bot leaves the channel |

Bot → app: `ready` and `status` (every 2 s and after commands):
`{"type":"status","streaming":true,"channel":"Lounge","buffered":6,"dropped":0,"underruns":0}`.
Errors: `{"type":"error","code":"…","message":"…"}`.

A key belongs to one user; several users can be connected at once. Only whoever currently owns the bot sees `channel` and the measurements. If the manager takes over the bot while the app is sending,
`status` with `streaming:false` comes first, then `error` with `code:"taken"`.

| Close code | Meaning | Should the app reconnect? |
|---|---|---|
| 4000 | Protocol error / wrong version | no |
| 4001 | Not (or no longer) allowed, wrong code | no, pair again |
| 4002 | Another device **of the same user** took over | no |
| 4003 | Login too late | yes |
| anything else | Network, restart, proxy | yes, with a growing pause |

While the computer is silent the app keeps sending (Opus packets with silence) so the buffer does not run empty.

## macOS

Requirements: macOS 14.4 or later on Apple Silicon (`aarch64-apple-darwin`), Command Line Tools (`xcode-select --install`), [Rust](https://rustup.rs), [Bun](https://bun.sh), [Go](https://go.dev/dl) 1.26 or later and CMake (`brew install cmake`).

    cargo install tauri-cli --version "^2" --locked
    cd app/src-tauri
    cargo tauri dev            # to try it out
    cargo tauri build          # app and DMG: app/target/release/bundle/

Capture and "muted here" use Core Audio process taps, which can mute the original themselves (no 0.1 % workaround as on Windows). macOS asks for permission to capture audio on first use
(text in `app/src-tauri/Info.plist`); with `cargo tauri dev` it may attribute the request to the terminal, so test with the built app. Helper processes (Safari, Chrome) are grouped under their program through
`responsibility_get_pid_responsible_for_pid`, which is **not a public Apple interface**: if it goes away, each helper process appears on its own. The key is kept in the keychain.

## Legal

Many music and video services do not allow their content to be forwarded to others in their terms. Check that and Discord's rules
before you share content that is not yours.

- Everyone is responsible for the content they stream. The app and the bot only pass on the audio you choose; the author does not provide, host, store or check any of it.
- The author expressly distances themselves from using discord-audio-relay to play copyrighted material without the rights holder's permission. Do not use it for that.
- Follow the laws that apply to you, the terms of the services whose audio you play, and Discord's Terms of Service and Community Guidelines.
- The software is provided as is, without warranty (MIT license). This notice is not legal advice.

## Development and tests

    cd bot && go vet ./... && go test -race ./...
    cd app && cargo test                      # core (also runs on Linux; needs CMake)
    cd app/ui && bun run build                # types, language files, the drag and drop rules (scripts/drop.test.ts), then the build
    cargo clippy --all-targets --target x86_64-pc-windows-gnu -p relay-companion -p relay-core -- -D warnings   # check the Windows part from Linux

The core tests include the soundboard (decoding, mixing, storage of sounds, groups and shortcuts) and the phone server over real sockets. Without Rust on your machine,
run the Rust commands in a throw-away container with CMake and the mingw target. A newer Clippy than the one the code was written with may flag
`chunks_exact` in `resample.rs` and `status_icon.rs` (`clippy::chunks_exact_to_as_chunks`); that does not affect the app.
The interface can be tried in a normal browser against a simulated Tauri bridge (`window.__TAURI__` with `core.invoke`, `event.listen` and `dialog.open`); open `/?view=soundboard` for the soundboard.

`app/core/examples/probe.rs` behaves like the app (with a test tone) and checks a running bot:
`RELAY_URL=ws://127.0.0.1:8790/relay RELAY_CODE=<from /pair> cargo run -p relay-core --example probe`

## Status and limits

Verified on Linux: bot and relay (tests), Opus and timing, app core against the real relay and the audio player including a restart of the bot,
Windows code with compiler and linter (target `x86_64-pc-windows-gnu`), interface (built, with the app's CSP) against a simulated Tauri bridge.
Soundboard: decoding of mp3, ogg, flac, m4a/aac and wav (also with other sample rates), mixing, storage, shortcut rules, groups and moving, the phone server (access, limits, playing, stopping) with real sockets and the phone page in a mobile browser;
the soundboard window, drag and drop, tooltips, settings and the remote panel in a browser against the simulated bridge.
Verified in Discord with the Go bot: slash commands, embeds, user management, status display, playback from the app, following across channel and server changes.
Verified on Windows: "muted here", including volume and sound in the channel and the restore of the old volume.

**Not yet verified on a real Windows or macOS run** (they depend on the system): the see-through soundboard window, resizing it at its borders, pinning it on top of a game, global shortcuts while another program has the focus,
dropping files from Explorer, the save/open dialogs of the backup, the window fitting its content, changing the bot's name at Discord, and scanning the QR code with a phone through the firewall. The macOS capture
and soundboard code is written alongside the Windows code but was not compiled.

## Support

discord-audio-relay is free and made in my spare time. If it is useful to you, you can support its development with a small donation on [Ko-fi](https://ko-fi.com/aytef). Thank you!

## License

[MIT](LICENSE)
