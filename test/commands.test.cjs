const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {promisify}=require('node:util');

function fixture({input='window:123:0',mode='View only',panes='%3\twork\tEditor',failure=false,cancelPane=false,platform='linux',env={},windows=[{id:'window:123:0',name:'Editor'}],saved={},provider,detached=[{id:'window:456:0',name:'Chat'}],missingAgent=false}= {}) {
 const callbacks=new Map(),commands=[],errors=[],execution=[],pickers=[],terminals=[],dialogs=[],messages=[],updates=[],providerCommands=[];
 const group={tabs:[{input:{}}]};group.activeTab=group.tabs[0];
 let enumerations=0;
 let validation;
 const terminal={show(){},sendText:value=>commands.push(value)};
 const host={env:{},extensions:{getExtension:()=>({})},commands:{registerCommand:(name,callback)=>{callbacks.set(name,callback);return {dispose(){}};},
  executeCommand:async command=>{providerCommands.push(command);if(command==='chatgpt.newCodexPanel')group.activeTab={input:{viewType:'chatgpt.conversationEditor'}};}},window:{
  tabGroups:{all:[group],activeTabGroup:group},
  createTerminal:name=>{terminals.push(name);return terminal;},
  showInputBox:async options=>{dialogs.push(options);validation=options.validateInput;return input;},
  showQuickPick:async (choices,options)=>{dialogs.push(options);pickers.push(choices);return options.title==='Share AI Chat'?choices.find(choice=>choice.label===provider):typeof choices[0]==='string'?mode:cancelPane?undefined:choices[0];},
  showInformationMessage:async message=>{messages.push(message);},
  showErrorMessage:async message=>errors.push(message),
 },ConfigurationTarget:{Global:1},workspace:{getConfiguration:section=>({get:key=>saved[section+'.'+key],update:async(key,value,target)=>{updates.push([section+'.'+key,value,target]);saved[section+'.'+key]=value;}})}};
 const execFile=()=>{};
 execFile[promisify.custom]=async(...args)=>{execution.push(args);if(args[0]==='remote-code'){
  if(args[1].includes('--ai-panel')) {
   if(missingAgent) throw Object.assign(new Error('Agent unavailable'),{stderr:'Run remote-code setup on the GNOME desktop.'});
   return {stdout:JSON.stringify(enumerations++ ? [...windows,...detached] : windows),stderr:''};
  }
  if(windows===null)throw new Error('not found');return {stdout:typeof windows==='string'?windows:JSON.stringify(windows),stderr:''};
 }if(failure)throw Object.assign(new Error('tmux unavailable'),{code:failure});return {stdout:panes,stderr:''};};
 const exports={};
 vm.runInNewContext(readFileSync(require.resolve('../dist/extension.js'),'utf8'),{exports,process:{platform,env},require:name=>name==='vscode'?host:name==='node:child_process'?{execFile}:name==='node:timers/promises'?{setTimeout:async()=>{}}:require(name)});
 const context={subscriptions:[]};exports.activate(context);
 return {context,callbacks,commands,dialogs,messages,updates,saved,errors,execution,pickers,terminals,providerCommands,get validation(){return validation;}};
}

test('EXT-ACTIVATE registers every command it offers and their disposal handles',()=>{
 const f=fixture(),{contributes}=require('../package.json');
 assert.deepEqual([...f.callbacks.keys()].sort(),contributes.commands.map(item=>item.command).sort());assert.equal(f.context.subscriptions.length,4);
});
for (const [provider,commands] of [
 ['Codex',['chatgpt.newCodexPanel','workbench.action.moveEditorToNewWindow']],
 ['Claude Code',['claude-vscode.window.open']],
 ['Copilot Chat',['workbench.action.chat.open','workbench.action.chat.openInNewWindow']],
]) {
 test(`EXT-AI-CHAT detaches ${provider} and offers only the new window`,async()=>{
  const f=fixture({provider,mode:'Allow remote input'});await f.callbacks.get('remoteCode.shareAIChat')();
  assert.deepEqual(f.providerCommands,commands);
  assert.deepEqual(f.commands,['remote-code share --window window:456:0 --interactive']);
  assert.equal(f.pickers[2].length,1);assert.equal(f.pickers[2][0].id,'window:456:0');
 });
}
test('EXT-AI-CHAT targets an exact GNOME window and keeps the existing IDE out of the chooser',async()=>{
 const f=fixture({provider:'Claude Code',env:{WAYLAND_DISPLAY:'w'},windows:[{id:'gnome:1',name:'VS Code'}],detached:[{id:'gnome:2',name:'Claude Code'}]});
 await f.callbacks.get('remoteCode.shareAIChat')();assert.deepEqual(f.commands,['remote-code share --window gnome:2']);
});
test('EXT-AI-CHAT never falls back to sharing the IDE when the popup cannot be identified',async()=>{
 const f=fixture({provider:'Codex',detached:[]});await f.callbacks.get('remoteCode.shareAIChat')();
 assert.deepEqual(f.commands,[]);assert.match(f.errors[0],/did not open a detached window/);
});
test('EXT-AI-CHAT shows the agent setup message before opening a chat when GNOME identification is unavailable',async()=>{
 const f=fixture({provider:'Codex',missingAgent:true});await f.callbacks.get('remoteCode.shareAIChat')();
 assert.deepEqual(f.providerCommands,[]);assert.deepEqual(f.commands,[]);assert.match(f.errors[0],/remote-code setup/);
});
const share='remoteCode.shareWindow',toggle='remoteCode.toggleKeepUnlocked';
for(const mode of ['View only','Allow remote input']) {
 test(`EXT-WINDOW shares the window picked from a list in ${mode} mode`,async()=>{
  const f=fixture({mode});await f.callbacks.get(share)();
  assert.deepEqual(Array.from(f.execution[0][1]),['windows','--json']);assert.deepEqual({...f.pickers[0][0]},{label:'Editor',description:'window:123:0',id:'window:123:0'});
  assert.deepEqual(f.commands,[`remote-code share --window window:123:0${mode==='Allow remote input'?' --interactive':''}`]);
 });
}
for(const env of [{WAYLAND_DISPLAY:'wayland-0'},{XDG_SESSION_TYPE:'wayland'}]) {
 test(`EXT-WAYLAND goes straight to the system picker with ${Object.keys(env)}`,async()=>{
  const f=fixture({env,mode:'Allow remote input'});await f.callbacks.get(share)();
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
 const f=fixture({mode:'Allow remote input'});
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
for(const mode of ['View only','Allow remote input']) {
 test(`EXT-TMUX attaches to an existing pane in ${mode} mode without creating a session`,async()=>{
  const f=fixture({mode});await f.callbacks.get('remoteCode.shareTerminal')();
  assert.equal(f.execution.length,1);assert.equal(f.execution[0][0],'tmux');assert.deepEqual(Array.from(f.execution[0][1]).slice(0,3),['-u','list-panes','-a']);
  assert.deepEqual(f.commands,[`remote-code share --pane %3${mode==='Allow remote input'?' --interactive':''}`]);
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
