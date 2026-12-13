# Remote Code: VS Code Integration

Remote Code is a developer tool for monitoring and interacting with explicitly shared workstation applications and terminal sessions from an Android phone.

## Planned scope

An optional extension for richer controls where supported, such as status, questions with choices, responses and follow-ups. It complements rather than replaces sharing existing editor windows or supported terminals. It cannot expose private assistant reasoning or promise that every assistant accepts input mid-run.

## Status

The command palette offers **Remote Code: Share AI Workspace**, **Remote Code: Select AI Panel**, **Remote Code: Share Existing tmux Pane**, and **Remote Code: Toggle Keep Computer Unlocked While Sharing**. The extension launches the paired workstation agent in a terminal. Choose view-only access or allow remote input when starting a share.

## Share an application window

Run **Remote Code — Share Application Window**, choose a window from the list, then choose the access level. On Wayland there is no list: choose the access level, then pick the window in the system picker and turn on **Allow Remote Interaction** there. If the extension cannot run the agent itself, it lists the windows in a terminal and asks for the ID. Questions stay open while you look at other windows.

Remote input is available on Windows, macOS, and Linux. X11 requires xdotool, xclip, and x11-utils. macOS requires Accessibility and Screen Recording permission. On GNOME, run `remote-code setup` once so the shared window can come to the front. The agent documents portal backend compatibility.

### Keep the computer unlocked

A locked computer refuses input to shared windows. **Remote Code — Toggle Keep Computer Unlocked While Sharing** stops it from locking itself while a window is shared. It is off by default, because anyone at the computer can use it in the meantime. The choice is saved as the `remoteCode.keepUnlocked` setting, which an opened project cannot change, and applies to windows you share afterwards. For a window that is already shared, use the lock button in the web or phone app. Shared terminals work while the computer is locked.

The command can share the selected VS Code window, another editor, or another application exposed by the workstation agent. The agent and display must run on the same host. The extension is optional for standalone application sharing.

## Build and install

Requires Node.js 24 or newer. Install tmux and build, link, and pair the workstation agent on the same extension host. When using WSL or Remote SSH, install the extension and agent on that remote host.

```sh
nvm use
npm ci
npm run build
npm run package
```

The `.nvmrc` selects Node 24 for development and packaging. The packaging tool uses a scoped minimatch 11.0.12 override to cover its published security advisories; remove it when `@vscode/vsce` adopts a patched version. Local VSIX packaging does not require the `@vscode/vsce-sign` installer. Its unapproved install-script warning can remain while using the local packaging command; signed publishing requires a separate review of that installer. Deprecation notices from packaging-tool dependencies do not indicate that the extension installation failed.

Install the generated `remote-code-vscode-0.4.0.vsix` through VS Code's **Extensions — Install from VSIX** command. Run **Remote Code — Share Existing tmux Pane**, choose the existing pane, and select the access level. Run the command again to share more sessions at the same time; each one gets its own named terminal. Stop a sharing terminal's process to stop sharing that session.

## Share an AI session

Run **Remote Code: Share AI Workspace** once for the current project. The web and phone workspace lists both providers and offers **New Claude Code**, **New Codex**, and existing conversations. No provider or conversation selection is needed on the computer. Opened conversations stay independently shared; use **AI workspace** to return and switch. The shared source is labelled **AI session** on the web and Android. The message box submits complete prompts, and the text view shows conversation history, responses, command output and status.

Use `/new` to start a fresh conversation in the same project, or `/stop` to interrupt the current response. Approval requests show `/approve <id>` and `/decline <id>`. Codex questions show an `/answer` command with the required question IDs.

For Codex conversations open in VS Code, the command configures `chatgpt.cliExecutable` to a local transport wrapper. Reload the window once when prompted. The wrapper preserves the installed Codex executable and IDE startup options, and Remote Code connects to the same server that owns the conversation. Remove that setting to restore default Codex startup. New or unloaded conversations use the local app-server control socket. Start it with `codex app-server daemon start` if it is unavailable. Claude Code uses its installed CLI or the binary bundled with its VS Code extension and keeps the same session ID when resuming. The bridge uses the local provider's existing sign-in. Remote Code keeps conversations in the provider's local session store. The VS Code provider determines when its own panel refreshes an externally continued session. Copilot Chat support remains pending.

The older **Select AI Panel** command remains available for image capture. **Share AI Chat** uses the session's text protocol.
