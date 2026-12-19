const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {promisify}=require('node:util');

function fixture({input='window:123:0',mode='Watch only',panes='%3\twork\tEditor',failure=false,cancelPane=false,platform='linux',env={},windows=[{id:'window:123:0',name:'Editor'}],saved={},aiProvider='codex',aiThread='existing-session',codexInstalled=true,claudeInstalled=false,claudeBridge='/home/me/.claude/remote-code/claude-shared',reload=false,folders=['/tmp/project']}= {}) {
 const callbacks=new Map(),commands=[],errors=[],warnings=[],execution=[],pickers=[],terminals=[],dialogs=[],messages=[],updates=[],providerCommands=[];
 let validation;
 const terminal={show(){},sendText:value=>commands.push(value)};
 const host={extensions:{getExtension:id=>(id==='anthropic.claude-code'?claudeInstalled:codexInstalled)?({extensionPath:'/tmp/codex-extension'}):undefined},commands:{registerCommand:(name,callback)=>{callbacks.set(name,callback);return {dispose(){}};},
  executeCommand:async command=>{providerCommands.push(command);}},window:{
  createTerminal:name=>{terminals.push(name);return terminal;},
  showInputBox:async options=>{dialogs.push(options);validation=options.validateInput;return input;},
  showQuickPick:async (choices,options)=>{dialogs.push(options);pickers.push(choices);if(options.title==='Share AI session')return choices.find(choice=>choice.id===aiProvider);if(options.title?.endsWith('conversation'))return choices.find(choice=>choice.id===aiThread);return typeof choices[0]==='string'?mode:cancelPane?undefined:choices[0];},
  showInformationMessage:async (message,...choices)=>{messages.push(message);return reload?choices[0]:undefined;},
  showWarningMessage:async message=>{warnings.push(message);},
  showErrorMessage:async message=>errors.push(message),
 },ConfigurationTarget:{Global:1},workspace:{workspaceFolders:folders.map(fsPath=>({uri:{fsPath,scheme:'file'}})),getConfiguration:section=>({get:key=>saved[section+'.'+key],update:async(key,value,target)=>{updates.push([section+'.'+key,value,target]);saved[section+'.'+key]=value;}})}};
 const execFile=()=>{};
 execFile[promisify.custom]=async(...args)=>{execution.push(args);if(args[0]==='remote-code'){
  if(args[1][0]==='codex-bridge')return {stdout:JSON.stringify({executable:'/tmp/codex-shared'}),stderr:''};
  if(args[1][0]==='claude-bridge'){if(!claudeBridge)throw new Error('older agent');return {stdout:JSON.stringify({executable:claudeBridge}),stderr:''};}
  if(args[1][0]==='sessions')return {stdout:JSON.stringify([{id:'existing-session',name:'Current task',cwd:'/tmp/project'}]),stderr:''};
  if(windows===null)throw new Error('not found');return {stdout:typeof windows==='string'?windows:JSON.stringify(windows),stderr:''};
 }if(failure)throw Object.assign(new Error('tmux unavailable'),{code:failure});return {stdout:panes,stderr:''};};
 const exports={};
 vm.runInNewContext(readFileSync(require.resolve('../dist/extension.js'),'utf8'),{exports,process:{platform,env},require:name=>name==='vscode'?host:name==='node:child_process'?{execFile}:name==='node:timers/promises'?{setTimeout:async()=>{}}:require(name)});
 const context={subscriptions:[]};exports.activate(context);
 return {context,callbacks,commands,dialogs,messages,updates,saved,errors,warnings,execution,pickers,terminals,providerCommands,get validation(){return validation;}};
}

test('EXT-ACTIVATE registers every command it offers and their disposal handles',()=>{
 const f=fixture(),{contributes}=require('../package.json');
 assert.deepEqual([...f.callbacks.keys()].sort(),contributes.commands.map(item=>item.command).sort());assert.equal(f.context.subscriptions.length,5);
});
test('EXT-AI-CHAT shares both providers without selecting a conversation on the computer', async () => {
 const f=fixture();await f.callbacks.get('remoteCode.shareAIChat')();
 assert.deepEqual(f.commands,[]);assert.equal(f.pickers.length,0);
 assert.equal(f.terminals[0].shellPath,'remote-code');
 assert.ok(f.updates.some(update=>update[0]==='chatgpt.cliExecutable'&&update[1]==='/tmp/codex-shared'));
 assert.deepEqual(Array.from(f.terminals[0].shellArgs),['share','--all-ai-workspaces','--workspace','/tmp/project']);
});
test('EXT-AI-CHAT supports a Claude-only computer without the Codex extension', async () => {
 const f=fixture({codexInstalled:false});await f.callbacks.get('remoteCode.shareAIChat')();
 assert.deepEqual(Array.from(f.terminals[0].shellArgs),['share','--all-ai-workspaces','--workspace','/tmp/project']);
});
const wrapper='claudeCode.claudeProcessWrapper',bridge='/home/me/.claude/remote-code/claude-shared',ai='remoteCode.shareAIChat';
test('EXT-CLAUDE sets Claude Code up once, so that open conversations take replies', async () => {
 const f=fixture({codexInstalled:false,claudeInstalled:true,reload:true});await f.callbacks.get(ai)();
 assert.deepEqual(f.updates,[[wrapper,bridge,1]]);assert.equal(f.messages.length,1);assert.match(f.messages[0],/^Claude Code can now .*Reload this VS Code window once/);
 assert.deepEqual(f.providerCommands,['workbench.action.reloadWindow']);assert.equal(f.terminals.length,1);
 await f.callbacks.get(ai)();assert.equal(f.updates.length,1);assert.equal(f.messages.length,1,'nothing is asked again');
});
test('EXT-CLAUDE asks for one reload when Codex is set up at the same time', async () => {
 const f=fixture({claudeInstalled:true});await f.callbacks.get(ai)();
 assert.deepEqual(f.updates.map(([key])=>key),['chatgpt.cliExecutable',wrapper]);assert.equal(f.messages.length,1);assert.match(f.messages[0],/^Codex and Claude Code can now/);
 assert.deepEqual(f.providerCommands,[]);assert.equal(f.terminals.length,1);
});
for(const [label,options,warned] of [['another wrapper is in use',{saved:{[wrapper]:'/opt/in-container'}},0],['the agent is older',{claudeBridge:null},1],['this is Windows',{platform:'win32'},0],['Claude Code is not installed',{claudeInstalled:false},0]]) {
 test(`EXT-CLAUDE changes nothing and still shares when ${label}`, async () => {
  const f=fixture({codexInstalled:false,claudeInstalled:true,...options});await f.callbacks.get(ai)();
  assert.deepEqual(f.updates,[]);assert.deepEqual(f.messages,[]);assert.equal(f.warnings.length,warned);assert.deepEqual(f.errors,[]);assert.equal(f.terminals.length,1);
 });
}
const share='remoteCode.shareWindow',toggle='remoteCode.toggleKeepUnlocked';
for(const mode of ['Watch only','Allow control']) {
 test(`EXT-WINDOW shares the window picked from a list in ${mode} mode`,async()=>{
  const f=fixture({mode});await f.callbacks.get(share)();
  assert.deepEqual(Array.from(f.execution[0][1]),['windows','--json']);assert.deepEqual({...f.pickers[0][0]},{label:'Editor',description:'window:123:0',id:'window:123:0'});
  assert.deepEqual(f.commands,[`remote-code share --window window:123:0${mode==='Allow control'?' --interactive':''}`]);
 });
}
for(const env of [{WAYLAND_DISPLAY:'wayland-0'},{XDG_SESSION_TYPE:'wayland'}]) {
 test(`EXT-WAYLAND goes straight to the system picker with ${Object.keys(env)}`,async()=>{
  const f=fixture({env,mode:'Allow control'});await f.callbacks.get(share)();
  assert.deepEqual(f.commands,['remote-code share --window portal:window --interactive']);
  assert.equal(f.dialogs.length,1,'Only the access question is asked');assert.equal(f.execution.length,0);
 });
}
for(const platform of ['win32','darwin']) {
 test(`EXT-WINDOW ignores Wayland variables on ${platform}`,async()=>{
  const f=fixture({platform,env:{WAYLAND_DISPLAY:'wayland-0'}});await f.callbacks.get(share)();
  assert.deepEqual(f.commands,['remote-code share --window window:123:0']);assert.equal(f.execution[0][2].shell,platform==='win32');
 });
}
for(const [label,windows] of [['the command is not on the PATH',null],['the agent is older and prints a table','┌─────┐']]) {
 test(`EXT-FALLBACK asks for the ID from the terminal when ${label}`,async()=>{
  const f=fixture({windows,input:' window:9:0 '});await f.callbacks.get(share)();
  assert.deepEqual(f.commands,['remote-code windows','remote-code share --window window:9:0']);
 });
}
test('EXT-WINDOW never offers or runs an identifier it does not recognise',async()=>{
 const f=fixture({windows:[{id:'window:1:0; touch /tmp/unwanted',name:'Bad'},{id:'window:7:0',name:'$(whoami)'}]});await f.callbacks.get(share)();
 assert.equal(f.pickers[0].length,1);assert.deepEqual(f.commands,['remote-code share --window window:7:0']);
});
test('EXT-WINDOW says when no window is open',async()=>{
 const f=fixture({windows:[]});await f.callbacks.get(share)();assert.match(f.errors[0],/No application windows/);assert.deepEqual(f.commands,[]);assert.equal(f.terminals.length,0);
});
for(const [label,options,command] of [['window list',{},share],['typed ID',{windows:null},share],['Wayland access',{env:{WAYLAND_DISPLAY:'w'}},share],['terminal',{},'remoteCode.shareTerminal']]) {
 test(`EXT-FOCUS every question stays open when focus moves away: ${label}`,async()=>{
  const f=fixture(options);await f.callbacks.get(command)();assert.ok(f.dialogs.length);assert.ok(f.dialogs.every(dialog=>dialog.ignoreFocusOut===true));
 });
}
for(const [label,options] of [['window selection',{cancelPane:true}],['typed ID',{windows:null,input:null}],['access selection',{mode:null}]]) {
 test(`EXT-CANCEL cancelling ${label} never starts sharing`,async()=>{
  const f=fixture(options);await f.callbacks.get(share)();assert.equal(f.commands.some(command=>command.includes('share')),false);
 });
}
test('EXT-UNLOCKED the computer locks as usual by default and only this machine can change that',()=>{
 const setting=require('../package.json').contributes.configuration.properties['remoteCode.keepUnlocked'];
 assert.equal(setting.default,false);assert.equal(setting.scope,'machine','An opened project must not be able to turn it on');
});
test('EXT-UNLOCKED the toggle applies to windows shared afterwards and can be undone',async()=>{
 const f=fixture({mode:'Allow control'});
 await f.callbacks.get(toggle)();assert.deepEqual(f.updates,[['remoteCode.keepUnlocked',true,1]]);assert.match(f.messages[0],/^On: .*Anyone at it can use it/);
 await f.callbacks.get(share)();assert.equal(f.commands.at(-1),'remote-code share --window window:123:0 --interactive --keep-unlocked');
 await f.callbacks.get('remoteCode.shareTerminal')();assert.doesNotMatch(f.commands.at(-1),/keep-unlocked/);
 await f.callbacks.get(toggle)();assert.match(f.messages[1],/^Off:/);await f.callbacks.get(share)();assert.doesNotMatch(f.commands.at(-1),/keep-unlocked/);
});
for(const value of ['window:-1:0','window:1.5:0','window:1:0; touch /tmp/unwanted','$(whoami)','window:1:0\necho bad','screen:0:0','portal:screen']) {
 test(`EXT-VALIDATION rejects unsafe or unsupported identifier ${JSON.stringify(value)}`,async()=>{
  const f=fixture({input:'',windows:null});await f.callbacks.get('remoteCode.shareWindow')();assert.equal(typeof f.validation(value),'string');
 });
}
for(const mode of ['Watch only','Allow control']) {
 test(`EXT-TMUX attaches to an existing pane in ${mode} mode without creating a session`,async()=>{
  const f=fixture({mode});await f.callbacks.get('remoteCode.shareTerminal')();
  assert.equal(f.execution.length,1);assert.equal(f.execution[0][0],'tmux');assert.deepEqual(Array.from(f.execution[0][1]).slice(0,3),['-u','list-panes','-a']);
  assert.deepEqual(f.commands,[`remote-code share --pane %3${mode==='Allow control'?' --interactive':''}`]);
 });
}
test('EXT-TMUX filters malformed pane identifiers even when tmux output contains shell syntax',async()=>{
 const f=fixture({panes:'%3;echo bad\tsession\tTitle\n%9\tactual\t$(touch /tmp/unwanted)'});await f.callbacks.get('remoteCode.shareTerminal')();
 assert.deepEqual(f.commands,['remote-code share --pane %9']);
});
for(const options of [{panes:''},{cancelPane:true}]) {
 test(`EXT-TMUX empty or cancelled pane selection does not open sharing ${JSON.stringify(options)}`,async()=>{
  const f=fixture(options);await f.callbacks.get('remoteCode.shareTerminal')();assert.deepEqual(f.commands,[]);
 });
}
test('EXT-FAILURE tmux execution errors produce setup guidance without launching commands',async()=>{
 const f=fixture({failure:'ENOENT'});await f.callbacks.get('remoteCode.shareTerminal')();assert.deepEqual(f.commands,[]);assert.equal(f.errors.length,1);assert.match(f.errors[0],/Install tmux and pair/);
});
for(const [label,options] of [['no tmux server is running',{failure:1}],['the pane list is empty',{panes:''}]]) {
 test(`EXT-GUIDANCE explains that ${label}`,async()=>{
  const f=fixture(options);await f.callbacks.get('remoteCode.shareTerminal')();
  assert.deepEqual(f.commands,[]);assert.equal(f.pickers.length,0);assert.equal(f.errors.length,1);assert.match(f.errors[0],/Start your assistant inside tmux/);
 });
}
test('EXT-TITLE pane titles containing separators and Unicode stay complete and are never sent to the shell',async()=>{
 const f=fixture({panes:'%4\tassistant\tPlan\trévision ✳'});await f.callbacks.get('remoteCode.shareTerminal')();
 assert.equal(f.pickers[0][0].label,'assistant · Plan révision ✳');assert.deepEqual(f.commands,['remote-code share --pane %4']);
});
test('EXT-MULTI each shared session gets its own identifiable terminal',async()=>{
 const f=fixture({panes:`%1\tclaude\t${'Long task '.repeat(20)}`});
 await f.callbacks.get('remoteCode.shareTerminal')();await f.callbacks.get('remoteCode.shareTerminal')();
 assert.equal(f.terminals.length,2);assert.equal(f.commands.length,2);
 for(const name of f.terminals){assert.match(name,/^Remote Code: claude · Long task/);assert.ok(name.length<=60);}
});

test('EXT-LISTING has what the Marketplace shows: a square PNG icon, a licence and a repository',()=>{
 const manifest=require('../package.json'),icon=readFileSync(require.resolve('../'+manifest.icon));
 assert.equal(icon.subarray(1,4).toString(),'PNG');assert.equal(icon.readUInt32BE(16),icon.readUInt32BE(20));assert.ok(icon.readUInt32BE(16)>=128);
 assert.equal(manifest.license,'MIT');assert.match(manifest.repository.url,/^https:\/\/github\.com\/Leanstix\//);
});

test('EXT-AI-CHAT includes all roots and starts workstation-wide discovery even in an empty window', async () => {
 const f=fixture({folders:['/tmp/Kenkeputa','/tmp/Xeta Digital','/tmp/Zuimi']}); await f.callbacks.get(ai)();
 assert.deepEqual(Array.from(f.terminals[0].shellArgs),['share','--all-ai-workspaces','--workspace','/tmp/Kenkeputa','--workspace','/tmp/Xeta Digital','--workspace','/tmp/Zuimi']);
 const empty=fixture({folders:[]}); await empty.callbacks.get(ai)();
 assert.deepEqual(Array.from(empty.terminals[0].shellArgs),['share','--all-ai-workspaces']); assert.deepEqual(empty.errors,[]);
});
test('EXT-AI-CHAT retains an explicit current-workspace-only option', async () => {
 const f=fixture({folders:['/tmp/Kenkeputa','/tmp/Xeta']}); await f.callbacks.get('remoteCode.shareCurrentAIWorkspace')();
 assert.deepEqual(Array.from(f.terminals[0].shellArgs),['share','--ai-workspace','--cwd','/tmp/Kenkeputa']);
 const empty=fixture({folders:[]}); await empty.callbacks.get('remoteCode.shareCurrentAIWorkspace')();
 assert.equal(empty.terminals.length,0); assert.equal(empty.errors.length,1);
});
