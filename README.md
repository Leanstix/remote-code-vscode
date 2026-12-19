# Remote Code

Leave the desk while your coding assistant works. When Claude Code or Codex needs you, answer from your phone or any browser.

This extension shares things from the computer VS Code runs on. You open them on the Remote Code website or in the Android app.

| Command | What it shares |
| --- | --- |
| **Remote Code: Share All AI Workspaces** | Discovered Claude Code and Codex conversations across projects on this computer. |
| **Remote Code: Share Current AI Workspace** | Conversations in only the first folder of the current VS Code workspace. |
| **Remote Code: Share App Window** | One window, as a live picture you can click and type in. |
| **Remote Code: Share Terminal** | A terminal that is already running in tmux. |
| **Remote Code: Toggle Keep Computer Unlocked While Sharing** | Stops the computer locking itself while a window is shared. Off by default. |

Nothing is visible until you share it. For windows and terminals you choose **Watch only** or **Allow control** each time.

## Install the extension

Find **Remote Code** by **Aleshinloye Olamilekan** in VS Code's Extensions view, or install it from a terminal:

```sh
code --install-extension AleshinloyeOlamilekan.remote-code-vscode
```

## Before you start

The extension starts the [Remote Code agent](https://github.com/Leanstix/remote-code-agent), so install that first. It needs Node.js 24 or newer.

```sh
npm install -g @remote-code/agent
remote-code --help
remote-code pair --server https://your-server.example
```

Enter the code it shows on the website, under **Computers**. You do this once for each computer.

Use the HTTPS address of your Remote Code backend. Installing the agent does not host a server or create an account. Restart VS Code if it was already open when you installed the agent, so it can find the new command on your PATH. To update the agent, run `npm install -g @remote-code/agent@latest`.

You do not need tmux, unless you want to share a terminal that is already open. With WSL or Remote SSH, install the agent and this extension on the remote host.

## Share an AI workspace

Run **Remote Code: Share All AI Workspaces** from the command palette (Ctrl+Shift+P, or Cmd+Shift+P on a Mac). A single terminal keeps the computer’s discovered AI projects shared until you press Ctrl+C in it. Every root folder in the current multi-root window is included, along with projects discovered from Codex and Claude Code on this extension host. Update the agent to a version supporting `remote-code share --all-ai-workspaces` first. Use **Share Current AI Workspace** if you only want one project accessible.

On your phone choose a workspace first, then continue its conversations or start a new Claude Code or Codex one. You can also approve or decline a command, answer a question, or stop a response.

If the Claude Code extension is installed, VS Code asks to reload the window once; reload other windows using that assistant to activate the new wrapper there too. The command points `claudeCode.claudeProcessWrapper` to a small local wrapper, so that you can reply to conversations that are open in VS Code. Your replies show there too. A wrapper you already use stays in place, and those conversations can then only be watched. The Claude Code extension leaves out a few extras while a wrapper is set, such as letting Claude read the output of VS Code's terminals. Remove the setting to go back. This needs Linux or macOS and version 0.3.0 of the agent.

If the Codex extension is installed, VS Code asks to reload the window once; reload other windows using that assistant to activate the new wrapper there too. The command points `chatgpt.cliExecutable` to a small local wrapper, so that Remote Code and the Codex panel use the same conversation instead of competing for it. The wrapper runs your installed Codex with its usual options. Remove the setting to go back. This needs Linux or macOS.

Conversations that are not open in VS Code use the local Codex app server. If it is unavailable, start it with `codex app-server daemon start`. Claude Code uses the binary that comes with its extension, or `claude` from your PATH. Both use the sign-in you already have on the computer. Copilot Chat is not supported yet.

## Share an app window

Run **Remote Code: Share App Window**, choose a window, then the access. On Wayland there is no list: choose the access first, then the window in your desktop's own picker, and turn on **Allow Remote Interaction** there if you want control.

- Windows: nothing else to install.
- macOS: allow Screen Recording, and Accessibility for control.
- Linux with X11: `xdotool`, `xclip` and `x11-utils` for control.
- GNOME on Wayland: run `remote-code setup` once, so the shared window can come to the front.

A locked computer refuses input to app windows. **Toggle Keep Computer Unlocked While Sharing** prevents that for windows you share afterwards. It is off by default, because anyone at the computer can use it in the meantime, and a project you open cannot turn it on. For a window that is already shared, use the lock button in the web or phone app. Terminals keep working while the computer is locked.

## Share a terminal

Start your work inside tmux, for example with `tmux new -s work`. Run **Remote Code: Share Terminal**, choose the terminal, then the access. Run it again to share more. Each one gets its own named terminal in VS Code; press Ctrl+C there to stop.

## Build and install from source

You can also build an installable VSIX locally:

```sh
git clone https://github.com/Leanstix/remote-code-vscode.git
cd remote-code-vscode
npm ci && npm run package
code --install-extension remote-code-vscode-*.vsix
```

`.nvmrc` selects Node 24. The packaging tool uses a scoped minimatch 11.0.12 override to cover its published security advisories; remove it when `@vscode/vsce` adopts a patched version. Packaging does not need the `@vscode/vsce-sign` installer, so its unapproved install-script warning can stay. Signed publishing needs a separate review of that installer.

Run `npm test` before opening a pull request. CI runs the same tests. Preserve individual micro commits.

## Related repositories

- [remote-code-agent](https://github.com/Leanstix/remote-code-agent)
- [remote-code-web](https://github.com/Leanstix/remote-code-web)
- [remote-code-android](https://github.com/Leanstix/remote-code-android)
- [remote-code-server](https://github.com/Leanstix/remote-code-server)

## License

MIT. See [LICENSE](LICENSE).
