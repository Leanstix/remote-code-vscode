const assert=require('node:assert/strict');
const {test}=require('node:test');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const {promisify}=require('node:util');

function fixture({input='window:123:0',mode='View only',panes='%3\twork\tEditor',failure=false,cancelPane=false}={}) {
 const callbacks=new Map(),commands=[],errors=[],execution=[],pickers=[],terminals=[];
 let validation;
 const terminal={show(){},sendText:value=>commands.push(value)};
 const host={commands:{registerCommand:(name,callback)=>{callbacks.set(name,callback);return {dispose(){}};}},window:{
  createTerminal:name=>{terminals.push(name);return terminal;},
  showInputBox:async options=>{validation=options.validateInput;return input;},
  showQuickPick:async choices=>{pickers.push(choices);return typeof choices[0]==='string'?mode:cancelPane?undefined:choices[0];},
  showErrorMessage:async message=>errors.push(message),
 }};
 const execFile=()=>{};
 execFile[promisify.custom]=async(...args)=>{execution.push(args);if(failure)throw Object.assign(new Error('tmux unavailable'),{code:failure});return {stdout:panes,stderr:''};};
 const exports={};
 vm.runInNewContext(readFileSync(require.resolve('../dist/extension.js'),'utf8'),{exports,require:name=>name==='vscode'?host:name==='node:child_process'?{execFile}:require(name)});
 const context={subscriptions:[]};exports.activate(context);
 return {context,callbacks,commands,errors,execution,pickers,terminals,get validation(){return validation;}};
}

test('EXT-ACTIVATE registers both commands and their disposal handles',()=>{
 const f=fixture();assert.equal(f.callbacks.size,2);assert.equal(f.context.subscriptions.length,2);
});
for(const mode of ['View only','Allow remote input']) {
 test(`EXT-WINDOW shares exactly one validated window in ${mode} mode`,async()=>{
  const f=fixture({input:' window:123:0 ',mode});await f.callbacks.get('remoteCode.shareWindow')();
  assert.deepEqual(f.commands,['remote-code windows',`remote-code share --window window:123:0${mode==='Allow remote input'?' --interactive':''}`]);
 });
}
test('EXT-WAYLAND launches the OS window picker without guessing a native window ID',async()=>{
 const f=fixture({input:'portal:window',mode:'Allow remote input'});await f.callbacks.get('remoteCode.shareWindow')();
 assert.equal(f.commands.at(-1),'remote-code share --window portal:window --interactive');
});
for(const [label,input,mode] of [['window selection',undefined,'View only'],['access selection','window:1:0',undefined]]) {
 test(`EXT-CANCEL cancelling ${label} never starts sharing`,async()=>{
  const f=fixture({input:input??'',mode:mode===undefined?null:mode});
  await f.callbacks.get('remoteCode.shareWindow')();assert.deepEqual(f.commands,['remote-code windows']);
 });
}
for(const value of ['window:-1:0','window:1.5:0','window:1:0; touch /tmp/unwanted','$(whoami)','window:1:0\necho bad','screen:0:0','portal:screen']) {
 test(`EXT-VALIDATION rejects unsafe or unsupported identifier ${JSON.stringify(value)}`,async()=>{
  const f=fixture({input:''});await f.callbacks.get('remoteCode.shareWindow')();assert.equal(typeof f.validation(value),'string');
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
