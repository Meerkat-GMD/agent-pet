<p align="center"><img src="build/icon.png" width="128" alt="Agent Pet"></p>

<h1 align="center">Agent Pet 🐹</h1>

<p align="center">
A tiny desktop pet that wanders around your screen and <b>runs to your cursor and jumps</b><br>
when <b>Claude Code · Codex · Antigravity</b> finishes a task or needs your input.<br>
Windows · macOS
</p>

<p align="center"><a href="README.md">한국어</a></p>

---

While an AI agent works, it's easy to switch to something else and miss that it's done or waiting for approval. Agent Pet quietly walks along the bottom of your screen and gets your attention the moment an agent needs you.

- **Done** → `!` above its head, a bright chime
- **Question / approval needed** → `?`, a "ding-ding" chime
- **Error / stopped** → red speech bubble
- The leaf and bubble color shows which tool sent the alert: Claude (orange), Codex (purple), Antigravity (blue)
- The bubble shows the project folder name and a summary of the last message
- With multiple monitors, it comes to the screen your cursor is on

## Install

### 1. Install the app

Download the file for your OS from [Releases](../../releases).

| OS | File |
|---|---|
| Windows | `AgentPet-Setup-x.y.z.exe` |
| macOS (Apple Silicon) | `AgentPet-x.y.z-arm64.dmg` |
| macOS (Intel) | `AgentPet-x.y.z-x64.dmg` |

> **macOS:** the app is not signed with an Apple Developer certificate. If macOS says the app "is damaged and can't be opened", move it to `Applications` and run this once:
>
> ```bash
> xattr -cr "/Applications/Agent Pet.app"
> ```

> **Windows:** if SmartScreen warns you, click `More info` → `Run anyway`.

### 2. Connect your agents

On first launch, Agent Pet detects the installed tools and asks **whether to connect them**. Click the connect button and you're done.

To change it later, open the **tray icon** (menu bar on macOS) or **right-click the pet** → `에이전트 연결` (Connect agents) and toggle each tool.

You don't need Node.js: the hooks run through the Agent Pet executable itself.

### 3. Per-tool notes

| Tool | What to do |
|---|---|
| **Claude Code** | Nothing. Restart sessions that were already open. |
| **Codex** | Nothing. Codex only runs a new hook after it has been **trusted once**; when connecting, Agent Pet asks Codex to trust **only the hooks it added**. If that fails you'll see a notice: run `codex` (`codex.cmd` in PowerShell), open `/hooks` and trust the `agent-pet` entries yourself. |
| **Antigravity** | Nothing. Antigravity has no "waiting for approval" event, so only **completion and questions (`ask_question`)** are reported. Keep Antigravity's own notifications on for approvals. |

## Usage

| Action | Result |
|---|---|
| Click the pet or the bubble | Brings up the window that sent the alert (terminal, VS Code, Antigravity, the Claude app, ...) and marks it as read. In the Claude and Codex apps it also **opens that conversation**. The next alert, if any, is shown |
| Go to the alert's window yourself | The alert goes away once you type or move the mouse in that window (Windows). For apps with many conversations in one window (Claude app, Codex app) you need to switch to that window after the alert came in |
| Drag the pet | Picks it up (it falls when you let go) |
| Right-click the pet / tray icon | Menu: connect agents, test alert, sound, run to cursor, launch at login, hide, quit |

Clicks on empty space pass through to the windows behind it.

> **How the window is found:** on Windows, Agent Pet walks up the hook's parent processes to the first one that owns a window. On macOS it activates the app that ran the hook (Terminal, iTerm, VS Code, ...), so it cannot pick a specific tab. Linux does not support this yet.
>
> **Opening the session:** the Claude desktop app is sent `claude://code/continue?session=local_…` and the Codex desktop app `codex://threads/<thread id>`. Terminal tabs and Antigravity conversations can't be picked; only their window comes up.

## Events

| Tool | Config file | Done | Question / approval | Error |
|---|---|---|---|---|
| Claude Code | `~/.claude/settings.json` | `Stop` | `Notification` (permission prompt, idle) | `StopFailure` |
| Codex | `~/.codex/hooks.json` | `Stop` | `PermissionRequest` | — |
| Antigravity | `~/.gemini/config/hooks.json` | `Stop` (fully idle) | `PreToolUse: ask_question` | `Stop` (error) |

- Your other hooks are **kept as they are**.
- The original file is backed up once as `*.agent-pet.bak` before the first change.
- Disconnecting removes exactly the entries Agent Pet added.
- In Codex's `config.toml`, only the trust records for Agent Pet's hooks (`[hooks.state]`) are added, written by Codex itself through `codex app-server`. The `notify` setting and other hooks' trust are left untouched.
- On every start the app checks the Codex hooks and re-trusts Agent Pet's hooks if a change to `hooks.json` made them untrusted.

## How it works

```
Claude Code / Codex / Antigravity
        │  hook (JSON on stdin)
        ▼
~/.agent-pet/notify.cmd|sh  →  notify.js  ──POST──▶  127.0.0.1:47321  ──▶  Agent Pet
```

- The server listens on `127.0.0.1` only and accepts only requests with the `x-agent-pet` header, so web pages can't send fake alerts.
- If the app isn't running, the hook exits within 1–2 seconds and never delays the agent.
- When the app is updated or moved, it refreshes the hook launcher path on the next start.
- To change the port, set `AGENT_PET_PORT` for both the app and the hooks.

## Troubleshooting

- **No alerts:** send a test alert from the tray menu; check the tool is ticked under `에이전트 연결`; restart the agent session (and check the `agent-pet` hooks are trusted in Codex `/hooks`); or run `~/.agent-pet/notify.sh test` (Windows: `%USERPROFILE%\.agent-pet\notify.cmd test`).
- **"Config file error":** the tool's config file isn't valid JSON. Agent Pet won't modify it; fix the file and connect again.
- **Uninstall completely:** tray menu → `에이전트 연결` → `모두 연결 해제` (Disconnect all), then remove the app.

## Development

Requires Node.js 18+.

```bash
npm install
npm start                 # run in dev mode
npm run install-hooks     # connect hooks from the CLI (--dry-run, --only codex, --status)
npm run uninstall-hooks
npm run test-alert
npm run icon              # regenerate build/icon.png
npm run dist:win          # Windows installer (dist/)
npm run dist:mac          # macOS dmg (on macOS)
```

Pushing a `v*` tag makes GitHub Actions build the Windows and macOS installers and attach them to a Release.

### Adding another agent tool

1. Add a `fromXxx(payload)` mapper in `hooks/notify.js` that returns `{ kind: 'done' | 'question' | 'error', title, message }`.
2. Add the config location and install/remove logic to `paths().tools` and `TOOLS` in `src/hooks-installer.js`.
3. Add a label to `SOURCE_LABELS` in `src/main.js` and a color to `ACCENTS` in `src/renderer/pet.js`.

Pull requests welcome!

## License

[MIT](LICENSE)
