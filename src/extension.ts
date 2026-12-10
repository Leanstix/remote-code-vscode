import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(vscode.commands.registerCommand('remoteCode.shareTerminal', async () => {
    try {
      const { stdout } = await execute('tmux', ['list-panes', '-a', '-F', '#{pane_id}\t#{session_name}\t#{pane_title}'], { timeout: 5000 });
      const panes = stdout.trim().split('\n').map(line => {
        const [id, session, title] = line.split('\t');
        return { label: `${session} · ${title}`, description: id, id };
      }).filter(pane => /^%\d+$/.test(pane.id));
      const pane = await vscode.window.showQuickPick(panes, { title: 'Choose an existing tmux pane to share' });
      if (!pane) return;
      const mode = await vscode.window.showQuickPick(['View only', 'Allow remote input'], {
        title: `Share ${pane.label}`, placeHolder: 'Remote input types into this terminal and can run commands',
      });
      if (!mode) return;
      const terminal = vscode.window.createTerminal('Remote Code sharing');
      terminal.show();
      terminal.sendText(`remote-code share --pane ${pane.id}${mode === 'Allow remote input' ? ' --interactive' : ''}`);
    } catch {
      void vscode.window.showErrorMessage('Install tmux and pair the Remote Code agent on this extension host first. Linux, macOS, and WSL support tmux.');
    }
  }));
}
