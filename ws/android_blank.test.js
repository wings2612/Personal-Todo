const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");

test("Android distribution starts empty and allows user schedules across all 24 hours", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ws-android-"));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  execFileSync("python3", ["-B", path.join(__dirname, "package.py"), "android", dir]);
  const read = name => fs.readFileSync(path.join(dir, name), "utf8");
  const js = read("todo.js");
  assert.match(js, /habits: \[\]/);
  assert.doesNotMatch(js + read("local.js") + read("schedule.js"), /晚训|数学（论文）|领工资|跟课|摄影|英语单词/);
  const ctx = vm.createContext({assert});
  vm.runInContext(read("schedule.js"),ctx);
  vm.runInContext(`
    const fresh = {};
    androidWorkspace(fresh);
    const day = "2026-06-10";
    assert.equal(fixedTasks.size,0);
    for (const d of week(day))
      assert.deepEqual(fixedTemplate(fresh,d), [{a:0,b:1440,title:""}]);
    fresh.plans={};
    androidWorkspace(fresh);
    assert.equal(START,0);
    addFixed(fresh,{id:"fixed-test",from:day,a:0,b:60,title:"自定义",days:"每天"});
    const slots=fixedTemplate(fresh,day);
    assert.equal(slots[0].title,"自定义");
    const replaced=replace(slots,0,60,"临时","task");
    assert.equal(clearSlot(fresh,day,replaced,replaced[0])[0].title,"自定义");
    const old={plans:{[day]:[{a:540,b:1470,title:"我的记录",custom:true}]}};
    androidWorkspace(old);
    androidWorkspace(old);
    assert.equal(old.plans[day].length,2);
    assert.equal(old.plans[day][1].title,"我的记录");
    assert.equal(END,1470);
  `,ctx);
});
