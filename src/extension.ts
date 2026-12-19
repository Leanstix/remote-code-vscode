import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const windowId = /^(window:\d+:\d+|portal:window)$/;
const accessModes = ['Watch only', 'Allow control'];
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

// Both return whether VS Code has to be reloaded for a change to count.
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
  if (configured === bridge) return false;
  await configuration.update('cliExecutable', bridge, vscode.ConfigurationTarget.Global);
  return true;
}

async function connectClaudeIde() {
  const configuration = vscode.workspace.getConfiguration('claudeCode');
  const configured = configuration.get<string>('claudeProcessWrapper');
  // Someone else's wrapper, for example one that runs Claude Code in a container, stays in place.
  if (configured && !configured.endsWith('/claude-shared')) return false;
  let bridge: string;
  try {
    const { stdout } = await execute('remote-code', ['claude-bridge', '--json'], { timeout: 5000 });
    bridge = JSON.parse(stdout).executable;
    if (typeof bridge !== 'string') throw new Error('No wrapper');
  } catch {
    // Everything else about sharing works without it.
    void vscode.window.showWarningMessage('Claude Code conversations that are open in VS Code can only be watched from your phone. To reply to them too, run npm install -g @remote-code/agent@latest and share again.');
    return false;
  }
  if (configured === bridge) return false;
  await configuration.update('claudeProcessWrapper', bridge, vscode.ConfigurationTarget.Global);
  return true;
}

async function shareAIChat(all = true) {
  try {
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(folder => ['file', 'vscode-remote'].includes(folder.uri.scheme)).map(folder => folder.uri.fsPath);
    const cwd = folders[0];
    if (!all && !cwd) throw new Error('Open the project folder whose AI workspace you want to share.');
    const changed: string[] = [];
    if (vscode.extensions.getExtension('openai.chatgpt') && await connectCodexIde()) changed.push('Codex');
    if (process.platform !== 'win32' && vscode.extensions.getExtension('anthropic.claude-code') && await connectClaudeIde()) changed.push('Claude Code');
    if (changed.length) {
      const choice = await vscode.window.showInformationMessage(`${changed.join(' and ')} can now share conversations that are open in VS Code. Reload this VS Code window once to activate the connection.`, 'Reload VS Code');
      if (choice === 'Reload VS Code') await vscode.commands.executeCommand('workbench.action.reloadWindow');
    }
    const terminal = vscode.window.createTerminal({
      name: all ? 'Remote Code: All AI workspaces' : 'Remote Code: AI workspace', shellPath: 'remote-code',
      shellArgs: all ? ['share', '--all-ai-workspaces', ...folders.flatMap(folder => ['--workspace', folder])] : ['share', '--ai-workspace', '--cwd', cwd!], cwd,
    });
    terminal.show();
  } catch (error) {
    const failure = error as Error & { stderr?: string };
    void vscode.window.showErrorMessage(failure.stderr?.trim() || failure.message);
  }
}

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareAIChat', () => shareAIChat()));
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareCurrentAIWorkspace', () => shareAIChat(false)));
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareWindow', async () => {
    const id = await chooseWindow();
    if (!id) return;
    const mode = await vscode.window.showQuickPick(accessModes, {
      title: 'Share an app window',
      placeHolder: 'With control, the window comes to the front when you use it from your phone',
      ignoreFocusOut: true,
    });
    if (!mode) return;
    const keepUnlocked = settings().get<boolean>('keepUnlocked') === true;
    const terminal = vscode.window.createTerminal('Remote Code window sharing');
    terminal.show();
    terminal.sendText(`remote-code share --window ${id}${mode === 'Allow control' ? ' --interactive' : ''}${keepUnlocked ? ' --keep-unlocked' : ''}`);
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
        title: `Share ${pane.label}`, placeHolder: 'With control, you can type in this terminal and run commands from your phone', ignoreFocusOut: true,
      });
      if (!mode) return;
      const terminal = vscode.window.createTerminal(`Remote Code: ${pane.label}`.slice(0, 60));
      terminal.show();
      terminal.sendText(`remote-code share --pane ${pane.id}${mode === 'Allow control' ? ' --interactive' : ''}`);
    } catch (error) {
      void vscode.window.showErrorMessage((error as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'Install tmux and pair the Remote Code agent on this extension host first. Linux, macOS, and WSL support tmux.'
        : 'tmux has no running session on this extension host. Start your assistant inside tmux, then share its pane.');
    }
  }));
}
