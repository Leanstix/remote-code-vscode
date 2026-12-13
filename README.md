# Remote Code: VS Code Integration

Remote Code is a developer tool for monitoring and interacting with explicitly shared workstation applications and terminal sessions from an Android phone.

## Planned scope

An optional extension for richer controls where supported, such as status, questions with choices, responses and follow-ups. It complements rather than replaces sharing existing editor windows or supported terminals. It cannot expose private assistant reasoning or promise that every assistant accepts input mid-run.

## Status

The command palette offers **Remote Code: Share AI Chat**, **Remote Code: Share Application Window**, **Remote Code: Share Existing tmux Pane**, and **Remote Code: Toggle Keep Computer Unlocked While Sharing**. The extension launches the paired workstation agent in a terminal. Choose view-only access or allow remote input when starting a share.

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

Install the generated `remote-code-vscode-0.2.1.vsix` through VS Code's **Extensions — Install from VSIX** command. Run **Remote Code — Share Existing tmux Pane**, choose the existing pane, and select the access level. Run the command again to share more sessions at the same time; each one gets its own named terminal. Stop a sharing terminal's process to stop sharing that session.

## Share an AI chat

Run **Remote Code: Share AI Chat** from a local VS Code window and choose **Codex**, **Claude Code**, or **Copilot Chat**. The extension opens the provider's chat in a detached VS Code window. Choose that chat window and open it from Remote Code on the web or Android. The editor, Explorer, and integrated terminal stay in the main VS Code window. Keep the detached window dedicated to chat while sharing. You can send follow-ups and use the provider's available new-chat and history controls there.

On GNOME Wayland, run `remote-code setup` once, sign out and back in, then choose the detached chat in the system picker. Turn on **Allow Remote Interaction** for remote typing and **Allow Clipboard Access** when shown for multiline paste. If GNOME finds more than one window of the selected size, resize the chat and retry. Copilot Chat can move the current Chat view into the detached window. Codex opens a separate chat tab, and Claude Code uses its own **Open in New Window** command.

The standalone agent also works outside VS Code. Use **Remote Code: Share Existing tmux Pane** for a Codex or Claude Code CLI session running inside tmux.

## Operational tests

Run `npm test && npm run package`. Tests execute the compiled commands against VS Code API/exec ports, covering cancellation, CLI arguments, access choices, and injection rejection. Real extension-host acceptance remains pending.

See the [shared test catalogue and pending device/desktop acceptance cases](https://github.com/Leanstix/remote-code-server/blob/main/docs/operational-integrity.md). CI runs on pull requests. Preserve individual micro commits.

## Related repositories

- [remote-code-web](https://github.com/Leanstix/remote-code-web)
- [remote-code-android](https://github.com/Leanstix/remote-code-android)
- [remote-code-server](https://github.com/Leanstix/remote-code-server)
- [remote-code-agent](https://github.com/Leanstix/remote-code-agent)

## License

License selection is pending. No open-source license has been granted yet.
