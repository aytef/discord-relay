# discord-audio-relay 1.0.0

First public release. discord-audio-relay plays the audio of your computer in a Discord voice channel through your own Discord bot. It consists of a Go bot (with a
WebSocket relay) and a desktop companion app (Tauri) for Windows and macOS.

The project was developed privately as "discord-relay" (companion app 0.1.0 and 0.2.0); with 1.0.0 it is published under the name **discord-audio-relay** under the MIT license.

## Highlights

**Choose any audio source**
- A single program including its child processes (with browsers all tabs)
- Everything except the Discord app
- All computer audio

**Player**
- Start/stop with a level meter
- Volume in the channel (0 to 150 %)
- Quality: 64, 96, 128 or 192 kbit/s
- "Muted here": the chosen program is almost inaudible on your computer and normally loud in the channel
- Leave the channel straight from the app
- Two views: a compact player and an orb that is the start/stop button and reacts to the level

**Connection**
- Pair with a one-time code: send `/relay` or `/pair` to the bot in a direct message
- Encrypted connection to the bot (`wss://`), the key lives in the system's credential store
- Automatic reconnect after dropouts
- A click on the status shows voice channel, buffer, dropouts and dropped packets

**Own bot without a server**
- Choose "server address" or "own bot" when setting up
- The app starts the bundled bot itself and pairs automatically; the bot ends with the app
- The bot token is kept in the system's secret store
- Invite (in the browser or copy the link), stop, restart or remove the bot; switch between server and own bot without removing anything

**Bot**
- Written in Go, passes the Opus packets through without re-encoding (no FFmpeg)
- Runs on any number of servers and follows you when you change channel or server
- One voice connection at a time with a free/busy status; the manager can take over
- Manager and up to 25 allowed users, one paired device each
- `/relay` shows whether the bot runs locally or on a server
- Docker image (distroless-style Go build) and `compose.yaml` for a server

**Languages**
- Interface, tray menu and Windows installer in English and German, automatic from the system language or chosen in the settings
- The bot answers each user in the language of their own Discord client (slash command descriptions included); `BOT_LANGUAGE` sets the default
- A new language is one file per part, checked by the tests; see the README, section "Languages"

**Platforms**
- Windows 11 with WebView2 (Windows 10 is untested): capture through WASAPI process loopback, installer with selectable parts (companion app, Discord bot), unattended with `/S`, `/NOBOT`, `/NOAPP`
- macOS 14.4 or later on Apple Silicon: capture and "muted here" through Core Audio, menu bar icon, key in the keychain

## What changed since 0.2.0

- The bot is Go only. The earlier Bun variant was removed; the Go bot lives in `bot/`
- One `compose.yaml` and one build script (`bun tools/build-app.ts`, result in `build/`)
- English README (protocol, bot and macOS notes folded into it) and release notes, MIT license, public repository address in the app's info tab
- Multilingual interface and bot (English and German)

## Requirements

- Windows 11 with WebView2, or macOS 14.4 or later on Apple Silicon
- Your own Discord application with a bot token and your user ID
- For a server bot: a VPS, Docker and a reverse proxy with TLS that passes WebSockets (examples in the README)

## Known limitations

- The packages are not signed: Windows SmartScreen can warn, and on macOS notarisation is missing.
- Own bot: do not use the token of a bot that is already running elsewhere.
- macOS: the grouping of helper processes uses a non-public Apple interface. If it goes away, each helper process appears on its own.
- Windows: "muted here" works only for a single program and affects the whole program. Do not change its volume meanwhile. If it stays quiet afterwards, correct it in the Windows volume mixer.
- Windows: Discord in the browser cannot be excluded with "everything except Discord".
- "All computer audio" also contains the voices from Discord and causes an echo.
- The bot has one voice connection only: while someone is sending, only the manager can take over.
- Sound quality in the channel is also limited by the bitrate of the Discord voice channel.

## Legal

Many music and video services do not allow their content to be forwarded to others in their terms. Check that and Discord's rules before you share content that is not yours.
