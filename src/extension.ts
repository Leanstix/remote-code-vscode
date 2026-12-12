import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareWindow', async () => {
    const terminal = vscode.window.createTerminal('Remote Code window sharing');
    terminal.show();
    terminal.sendText('remote-code windows');
    const id = await vscode.window.showInputBox({
      title: 'Share an application window',
      prompt: 'Copy the window ID from the Remote Code terminal, for example window:123:0, or portal:window on Wayland',
      validateInput: value => /^(window:\d+:\d+|portal:window)$/.test(value.trim()) ? undefined : 'Enter an exact window ID',
    });
    if (!id) return;
    const modes = ['View only', 'Allow remote input'];
    const mode = await vscode.window.showQuickPick(modes, {
      title: 'Application window access',
      placeHolder: 'Remote input brings the selected application window to the foreground',
    });
    if (!mode) return;
    terminal.sendText(`remote-code share --window ${id.trim()}${mode === 'Allow remote input' ? ' --interactive' : ''}`);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareTerminal', async () => {
    try {
      const { stdout } = await execute('tmux', ['-u', 'list-panes', '-a', '-F', '#{pane_id}\t#{session_name}\t#{pane_title}'], { timeout: 5000 });
      const panes = stdout.trim().split('\n').map(line => {
        const [id, session, ...title] = line.split('\t');
        return { label: `${session} · ${title.join(' ')}`, description: id, id };
      }).filter(pane => /^%\d+$/.test(pane.id));
      if (!panes.length) {
        void vscode.window.showErrorMessage('No tmux panes are running. Start your assistant inside tmux, then share its pane.');
        return;
      }
      const pane = await vscode.window.showQuickPick(panes, { title: 'Choose an existing tmux pane to share' });
      if (!pane) return;
      const mode = await vscode.window.showQuickPick(['View only', 'Allow remote input'], {
        title: `Share ${pane.label}`, placeHolder: 'Remote input types into this terminal and can run commands',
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
