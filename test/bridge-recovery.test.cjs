const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { promisify } = require('node:util');
const vm = require('node:vm');

const bridge = '/tmp/remote-code/codex-shared';
const extensionPath = '/tmp/codex-extension';
const cliKey = 'chatgpt.cliExecutable';
const wrapperKey = 'claudeCode.claudeProcessWrapper';

function fixture({ platform = 'linux', arch = 'x64', configured, codex = true, claude = false,
  codexOutput = JSON.stringify({ executable: bridge }), claudeOutput = JSON.stringify({ executable: '/tmp/claude-shared' }),
  failure, updateFailure } = {}) {
  const saved = { [cliKey]: configured };
  const calls = [], updates = [], terminals = [], errors = [], warnings = [], reloads = [];
  const callbacks = new Map();
  const host = {
    ConfigurationTarget: { Global: 1 },
    extensions: { getExtension: id => (id === 'openai.chatgpt' ? codex : claude) ? { extensionPath } : undefined },
    workspace: { workspaceFolders: [{ uri: { scheme: 'file', fsPath: '/tmp/project' } }],
      getConfiguration: section => ({
        get: key => saved[section + '.' + key],
        update: async (key, value, target) => {
          if (updateFailure) throw updateFailure;
          saved[section + '.' + key] = value;
          updates.push([section + '.' + key, value, target]);
        },
      }) },
    commands: { registerCommand: (name, fn) => { callbacks.set(name, fn); return { dispose() {} }; },
      executeCommand: async () => {} },
    window: { createTerminal: options => { terminals.push(options); return { show() {} }; },
      showInformationMessage: async text => { reloads.push(text); },
      showErrorMessage: async text => { errors.push(text); },
      showWarningMessage: async text => { warnings.push(text); } },
  };
  const execFile = () => {};
  execFile[promisify.custom] = async (command, args, options) => {
    calls.push({ command, args: Array.from(args), options });
    if (failure) throw failure;
    return { stdout: args[0] === 'codex-bridge' ? codexOutput : claudeOutput, stderr: '' };
  };
  const exports = {};
  vm.runInNewContext(readFileSync(require.resolve('../dist/extension.js'), 'utf8'), {
    exports, process: { platform, arch, env: {} },
    require: name => name === 'vscode' ? host : name === 'node:child_process' ? { execFile } : require(name),
  });
  exports.activate({ subscriptions: [] });
  return { share: () => callbacks.get('remoteCode.shareAIChat')(), calls, updates, terminals, errors, warnings, reloads };
}

for (const [platform, arch, directory, executable] of [
  ['linux', 'x64', 'linux-x86_64', 'codex'],
  ['darwin', 'arm64', 'darwin-aarch64', 'codex'],
  ['win32', 'x64', 'win32-x86_64', 'codex.exe'],
]) {
  test('EXT-BRIDGE chooses the bundled Codex executable for ' + platform + '/' + arch, async () => {
    const f = fixture({ platform, arch });
    await f.share();
    assert.deepEqual(f.calls[0].args, ['codex-bridge', '--executable', join(extensionPath, 'bin', directory, executable), '--json']);
    assert.equal(f.calls[0].command, 'remote-code');
    assert.equal(f.calls[0].options.timeout, 5000);
    assert.deepEqual(f.updates, [[cliKey, bridge, 1]]);
    assert.equal(f.terminals.length, 1);
    assert.deepEqual(f.errors, []);
  });
}

test('EXT-BRIDGE uses a custom executable as a single argument without shell interpolation', async () => {
  const custom = '/opt/Custom Codex/bin/codex';
  const f = fixture({ configured: custom });
  await f.share();
  assert.deepEqual(f.calls[0].args, ['codex-bridge', '--executable', custom, '--json']);
  assert.notEqual(f.calls[0].options.shell, true);
  assert.deepEqual(f.updates, [[cliKey, bridge, 1]]);
});

test('EXT-BRIDGE never wraps the existing bridge or asks for redundant reloads', async () => {
  const f = fixture({ configured: bridge });
  await f.share(); await f.share();
  assert.equal(f.calls.length, 2);
  assert.ok(f.calls.every(call => call.args[2] === join(extensionPath, 'bin', 'linux-x86_64', 'codex')));
  assert.deepEqual(f.updates, []);
  assert.deepEqual(f.reloads, []);
  assert.equal(f.terminals.length, 2);
});

test('EXT-BRIDGE surfaces agent failure and does not start sharing after failed setup', async () => {
  const f = fixture({ failure: Object.assign(new Error('agent failed'), { stderr: '  Pair the agent first  ' }) });
  await f.share();
  assert.deepEqual(f.errors, ['Pair the agent first']);
  assert.deepEqual(f.updates, []);
  assert.deepEqual(f.reloads, []);
  assert.deepEqual(f.terminals, []);
});

test('EXT-BRIDGE malformed Codex response stops sharing without changing settings', async () => {
  const f = fixture({ codexOutput: 'not-json' });
  await f.share();
  assert.equal(f.errors.length, 1);
  assert.deepEqual(f.updates, []);
  assert.deepEqual(f.terminals, []);
});

test('EXT-BRIDGE a rejected configuration update never starts sharing or asks for reload', async () => {
  const f = fixture({ updateFailure: new Error('Read-only configuration') });
  await f.share();
  assert.deepEqual(f.errors, ['Read-only configuration']);
  assert.deepEqual(f.updates, []);
  assert.deepEqual(f.reloads, []);
  assert.deepEqual(f.terminals, []);
});

for (const output of ['not-json', '{}', '{"executable":42}']) {
  test('EXT-BRIDGE invalid Claude response keeps sharing available: ' + output, async () => {
    const f = fixture({ codex: false, claude: true, claudeOutput: output });
    await f.share();
    assert.deepEqual(f.updates, []);
    assert.equal(f.warnings.length, 1);
    assert.match(f.warnings[0], /can only be watched/);
    assert.deepEqual(f.errors, []);
    assert.equal(f.terminals.length, 1);
  });
}
