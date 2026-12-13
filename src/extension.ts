import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout } from 'node:timers/promises';

const execute = promisify(execFile);
const windowId = /^(window:\d+:\d+|portal:window)$/;
const accessModes = ['View only', 'Allow remote input'];
// Wayland lets only its own picker list windows. It opens once sharing starts.
const isWayland = () => process.platform === 'linux' && !!(process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland');

// Every question stays open when focus moves away, for example to look at a window's title.
async function chooseWindow() {
  if (isWayland()) return 'portal:window';
  try {
    const { stdout } = await execute('remote-code', ['windows', '--json'], { timeout: 30_000, shell: process.platform === 'win32' });
    const windows = (JSON.parse(stdout) as { id: string; name: string }[]).filter(window => windowId.test(window.id));
    if (!windows.length) { void vscode.window.showErrorMessage('No application windows are open on this computer.'); return; }
    return (await vscode.window.showQuickPick(windows.map(({ id, name }) => ({ label: name, description: id, id })),
      { title: 'Share an application window', placeHolder: 'Choose the window to share', ignoreFocusOut: true }))?.id;
  } catch {
    // VS Code may not see the command on its own PATH, or the agent may be older. The terminal uses the normal shell.
    const terminal = vscode.window.createTerminal('Remote Code windows');
    terminal.show();
    terminal.sendText('remote-code windows');
    return (await vscode.window.showInputBox({
      title: 'Share an application window',
      prompt: 'Copy the window ID from the Remote Code terminal, for example window:123:0',
      ignoreFocusOut: true,
      validateInput: value => windowId.test(value.trim()) ? undefined : 'Enter an exact window ID',
    }))?.trim();
  }
}

const settings = () => vscode.workspace.getConfiguration('remoteCode');

const aiProviders = ['Codex', 'Claude Code', 'Copilot Chat'] as const;
type AIProvider = typeof aiProviders[number];

async function aiWindows() {
  const { stdout } = await execute('remote-code', ['windows', '--ai-panel', '--json'], { timeout: 20_000, shell: process.platform === 'win32' });
  const allowed = isWayland() ? /^gnome:\d+$/ : /^window:\d+:\d+$/;
  return (JSON.parse(stdout) as { id: string; name: string }[]).filter(window => allowed.test(window.id));
}

async function openChatWindow(provider: AIProvider) {
  const run = (command: string) => vscode.commands.executeCommand(command);
  if (provider === 'Claude Code') {
    if (!vscode.extensions.getExtension('anthropic.claude-code')) throw new Error('Install the Claude Code extension in this VS Code window.');
    await run('claude-vscode.window.open');
  } else if (provider === 'Copilot Chat') {
    await run('workbench.action.chat.open');
    await run('workbench.action.chat.openInNewWindow');
  } else {
    if (!vscode.extensions.getExtension('openai.chatgpt')) throw new Error('Install the Codex extension in this VS Code window.');
    const groups = vscode.window.tabGroups;
    const before = new Set(groups.all.flatMap(group => group.tabs));
    await run('chatgpt.newCodexPanel');
    // Codex creates the editor asynchronously. Only move the provider's new tab.
    for (let attempt = 0; attempt < 40; attempt++) {
      const tab = groups.activeTabGroup.activeTab;
      const input = tab?.input as { viewType?: string } | undefined;
      if (tab && !before.has(tab) && (input?.viewType === 'chatgpt.conversationEditor' || input?.viewType === 'chatgpt.panelView')) {
        await run('workbench.action.moveEditorToNewWindow');
        return;
      }
      await setTimeout(100);
    }
    throw new Error('Codex did not open a new chat tab. Open its sidebar and try again.');
  }
}

async function shareAIChat() {
  try {
    if (vscode.env.remoteName) throw new Error('Run Share AI Chat from a local VS Code window. Remote workspaces can share an existing tmux pane.');
    const choice = await vscode.window.showQuickPick(aiProviders.map(label => ({ label })), { title: 'Share AI Chat', ignoreFocusOut: true });
    if (!choice) return;
    const provider = choice.label;
    const mode = await vscode.window.showQuickPick(accessModes, { title: `Share ${provider}`, ignoreFocusOut: true });
    if (!mode) return;
    const before = new Set((await aiWindows()).map(window => window.id));
    await openChatWindow(provider);
    let opened: Awaited<ReturnType<typeof aiWindows>> = [];
    for (let attempt = 0; attempt < 16 && !opened.length; attempt++) {
      if (attempt) await setTimeout(200);
      opened = (await aiWindows()).filter(window => !before.has(window.id) && window.name.trim());
    }
    if (!opened.length) throw new Error(`${provider} did not open a detached window. No window was shared.`);
    const selected = await vscode.window.showQuickPick(opened.map(window => ({ ...window, label: window.name })), {
      title: `Choose the detached ${provider} chat window`, placeHolder: 'Select the window that contains only the chat', ignoreFocusOut: true,
    });
    if (!selected) return;
    const keepUnlocked = settings().get<boolean>('keepUnlocked') === true;
    const terminal = vscode.window.createTerminal(`Remote Code: ${provider} chat`);
    terminal.show(true);
    terminal.sendText(`remote-code share --window ${selected.id}${mode === 'Allow remote input' ? ' --interactive' : ''}${keepUnlocked ? ' --keep-unlocked' : ''}`);
  } catch (error) {
    const failure = error as Error & { stderr?: string };
    void vscode.window.showErrorMessage(failure.stderr?.trim() || failure.message);
  }
}

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareAIChat', shareAIChat));
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareWindow', async () => {
    const id = await chooseWindow();
    if (!id) return;
    const mode = await vscode.window.showQuickPick(accessModes, {
      title: 'Application window access',
      placeHolder: 'Remote input brings the selected application window to the foreground',
      ignoreFocusOut: true,
    });
    if (!mode) return;
    const keepUnlocked = settings().get<boolean>('keepUnlocked') === true;
    const terminal = vscode.window.createTerminal('Remote Code window sharing');
    terminal.show();
    terminal.sendText(`remote-code share --window ${id}${mode === 'Allow remote input' ? ' --interactive' : ''}${keepUnlocked ? ' --keep-unlocked' : ''}`);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.toggleKeepUnlocked', async () => {
    const on = settings().get<boolean>('keepUnlocked') !== true;
    await settings().update('keepUnlocked', on, vscode.ConfigurationTarget.Global);
    void vscode.window.showInformationMessage((on
      ? 'On: this computer stays unlocked while a window you share next is being shared. Anyone at it can use it.'
      : 'Off: this computer locks itself as usual while you share windows.')
      + ' Change a window that is already shared from the web or phone app.');
  }));
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareTerminal', async () => {
    try {
      const { stdout } = await execute('tmux', ['-u', 'list-panes', '-a', '-f', '#{!=:#{@remote-code-share},1}', '-F', '#{pane_id}\t#{session_name}\t#{pane_title}'], { timeout: 5000 });
      const panes = stdout.trim().split('\n').map(line => {
        const [id, session, ...title] = line.split('\t');
        return { label: `${session} · ${title.join(' ')}`, description: id, id };
      }).filter(pane => /^%\d+$/.test(pane.id));
      if (!panes.length) {
        void vscode.window.showErrorMessage('No tmux panes are running. Start your assistant inside tmux, then share its pane.');
        return;
      }
      const pane = await vscode.window.showQuickPick(panes, { title: 'Choose an existing tmux pane to share', ignoreFocusOut: true });
      if (!pane) return;
      const mode = await vscode.window.showQuickPick(accessModes, {
        title: `Share ${pane.label}`, placeHolder: 'Remote input types into this terminal and can run commands', ignoreFocusOut: true,
      });
      if (!mode) return;
      const terminal = vscode.window.createTerminal(`Remote Code: ${pane.label}`.slice(0, 60));
      terminal.show();
      terminal.sendText(`remote-code share --pane ${pane.id}${mode === 'Allow remote input' ? ' --interactive' : ''}`);
    } catch (error) {
      void vscode.window.showErrorMessage((error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'Install tmux and pair the Remote Code agent on this extension host first. Linux, macOS, and WSL support tmux.'
        : 'tmux has no running session on this extension host. Start your assistant inside tmux, then share its pane.');
    }
  }));
}
