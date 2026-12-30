const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const os = require("node:os");
const {execFileSync} = require("node:child_process");

test("Windows packages the blank calendar with desktop groups and avatar catalog", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ws-win-"));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  execFileSync(process.platform === "win32" ? "python" : "python3",
    ["-X","utf8","-B",path.join(__dirname,"package.py"),"windows",dir]);
  const read = file => fs.readFileSync(path.join(dir,file),"utf8");
  const js = ["schedule.js","todo.js","avatar.js","local.js"].map(read);
  for (const source of js) new vm.Script(source);
  assert.doesNotMatch(js.join("") + read("index.html"), /const routine =|领工资|特殊日安排|英语单词|跟课|晚训|论文|摄影|睡前放松/);
  assert.match(read("todo.js"), /habits: \[\]/);
  assert.doesNotMatch(read("todo.js"), /if \(firstRun\) configureDay/);
  assert.match(read("todo.js"), /return requireHours/);
  assert.match(read("todo.js"), /function completed\(/);
  assert.match(read("index.html"), /任务池/);
  for (const asset of ["mascot.gif","mascot.png","mascots"]) assert.ok(fs.existsSync(path.join(dir,"assets",asset)));
  vm.runInNewContext(read("schedule.js") + `
    androidWorkspace(planningHours("08:00","00:30"));
    assert.equal(fixedTasks.size,0);
    for (const d of week("2026-12-01"))
      assert.deepEqual(fixedTemplate({},d),[{a:480,b:1470,title:""}]);
  `, {assert});
});

test("WebView2 storage matches asynchronous responses by ID", async () => {
  const sent = [];
  let receive;
  const window = {chrome:{webview:{
    addEventListener: (_,fn) => receive=fn,
    postMessage: message => sent.push(message)
  }}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../windows/bridge.js"),"utf8"),{window});
  const get = key => window.WsStorage.call(JSON.stringify({get:key}));
  const first=get("workspace"), second=get("avatar");
  receive({data:{id:sent[1].id,value:"image"}});
  receive({data:{id:sent[0].id,value:"tasks"}});
  assert.deepEqual(await Promise.all([first,second]),["tasks","image"]);
  const failed=get("wall");
  receive({data:{id:sent[2].id,error:"failed"}});
  await assert.rejects(failed,/failed/);
});
