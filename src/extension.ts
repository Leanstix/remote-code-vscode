import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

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

async function connectCodexIde() {
  const extension = vscode.extensions.getExtension('openai.chatgpt');
  if (!extension) throw new Error('Install the Codex extension in this VS Code window.');
  const configuration = vscode.workspace.getConfiguration('chatgpt');
  const configured = configuration.get<string>('cliExecutable');
  const architecture = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const bundled = join(extension.extensionPath, 'bin', `${process.platform}-${architecture}`, process.platform === 'win32' ? 'codex.exe' : 'codex');
  const executable = configured && !configured.endsWith('/codex-shared') ? configured : bundled;
  const { stdout } = await execute('remote-code', ['codex-bridge', '--executable', executable, '--json'], { timeout: 5000 });
  const bridge = JSON.parse(stdout).executable;
  if (configured === bridge) return;
  await configuration.update('cliExecutable', bridge, vscode.ConfigurationTarget.Global);
  const choice = await vscode.window.showInformationMessage('Codex is configured for shared sessions. Reload this VS Code window once to activate the connection.', 'Reload VS Code');
  if (choice === 'Reload VS Code') await vscode.commands.executeCommand('workbench.action.reloadWindow');
}

async function shareAIChat() {
  try {
    const provider = await vscode.window.showQuickPick([
      { label: 'Codex', id: 'codex' }, { label: 'Claude Code', id: 'claude' },
    ], { title: 'Share AI session', ignoreFocusOut: true });
    if (!provider) return;
    if (provider.id === 'codex') await connectCodexIde();
    const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!cwd) throw new Error('Open the project folder whose AI session you want to share.');
    const { stdout } = await execute('remote-code', ['sessions', '--provider', provider.id, '--cwd', cwd, '--json'], { timeout: 25_000, maxBuffer: 1_000_000 });
    const sessions = (JSON.parse(stdout) as { id: string; name: string; cwd: string }[]).filter(session => /^[a-zA-Z0-9_-]+$/.test(session.id));
    const selected = await vscode.window.showQuickPick([
      { label: 'Start a new session', id: 'new', description: cwd },
      ...sessions.map(session => ({ label: session.name, id: session.id, description: session.id })),
    ], { title: `Share ${provider.label} conversation`, placeHolder: 'Choose the conversation to continue remotely', ignoreFocusOut: true });
    if (!selected) return;
    const terminal = vscode.window.createTerminal({
      name: `Remote Code: ${provider.label} session`, shellPath: 'remote-code',
      shellArgs: ['share', '--provider', provider.id, '--thread', selected.id, '--cwd', cwd],
      cwd,
    });
    terminal.show();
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
