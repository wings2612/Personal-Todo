const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {execFileSync} = require("node:child_process");

function client(t,platform) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),"ws-pool-"));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  execFileSync("python3",["-B",path.join(__dirname,"package.py"),platform,tmp]);
  const read = name => fs.readFileSync(path.join(tmp,name),"utf8");
  const js = read("todo.js");
  assert.match(js,/transferSettings\(\) \+ avatarSettings/);
  new vm.Script(js);
  const ctx = vm.createContext({Blob,assert,range:r=>r.a+"-"+r.b,document:{addEventListener(){}},localId:()=>crypto.randomUUID()});
  vm.runInContext(read("schedule.js")+"\n"+js.slice(js.indexOf("// JSON is an interchange")),ctx);
  if(platform!=="macos") vm.runInContext("androidWorkspace(planningHours('08:00','00:30'))",ctx);
  return ctx;
}

const day="2026-07-06";
const empty = ()=>({tasks:[],plans:{},habits:[],logs:{}});

test("Mac pool transfers via Android to Windows without transferring private history", t=>{
  const mac=client(t,"macos"), phone=client(t,"android"), win=client(t,"windows");
  const source={...empty(),tasks:[
    {id:"a",title:"Idea",kind:"idea",note:"<note>",starred:true},
    {id:"b",title:"Task",due:day,category:"work"},
    {id:"c",title:"private completed",done:true}
  ],habits:["private habit"],plans:{[day]:[{title:"private override"}]},
  gallery:["private gallery"],undo:{text:"private undo"}};
  const text=mac.poolExport(source,day,false);
  assert.doesNotMatch(text,/private/);
  const local=empty();
  const merge=phone.poolMerge(local,phone.parsePool(text),day,true);
  assert.equal(merge.conflicts.length,0);
  phone.applyPoolMerge(local,merge,1);
  assert.equal(local.tasks[0].pool,true);
  assert.equal(local.tasks.length,2);
  assert.equal(Object.keys(local.plans).length,0);
  const target=empty();
  const viaPhone=phone.poolExport(local,day,true);
  const file=win.parsePool(viaPhone);
  win.applyPoolMerge(target,win.poolMerge(target,file,day,false),1);
  assert.equal(target.tasks[0].kind,"idea");
  assert.equal(target.tasks[0].note,"<note>");
  assert.equal(target.tasks[0].starred,true);
  assert.equal(target.tasks[1].due,day);
  const timetable=(c,s,d)=>JSON.stringify(c.fixedTemplate(s,d).filter(x=>x.title).map(x=>[x.a,x.b,x.title]));
  for(const d of [day,"2026-07-11","2026-07-12"])
    assert.equal(timetable(win,target,d),timetable(mac,source,d));
  const again=win.poolMerge(target,file,day,false);
  assert.equal(again.tasks.length+again.fixed.length+again.conflicts.length,0);
  assert.equal(again.duplicates,merge.tasks.length+merge.fixed.length);
});

test("merge skips conflicts, keeps one-off bookings and can roll back",t=>{
  const c=client(t,"windows");
  const before=empty();
  before.plans[day]=c.replace(c.fixedTemplate(before,day),540,570,"local");
  before.tasks.push({id:"same",title:"local",done:true});
  const source={...empty(),tasks:[{id:"same",title:"remote"}],extraFixed:[
    {id:"fixed-first",title:"Focus",a:530,b:600,days:"每天"},
    {id:"fixed-clash",title:"Clash",a:540,b:600,days:"周末"},
    {id:"fixed-early",title:"Early",a:0,b:60,days:"每天"}
  ],fixedNames:{"fixed-first":[{from:day,name:"Updated"}]}};
  const copy=structuredClone(before);
  const m=c.poolMerge(copy,c.parsePool(c.poolExport(source,day,false)),day,false);
  assert.equal(m.conflicts.length,2);
  assert.equal(m.duplicates,1);
  c.applyPoolMerge(copy,m,4);
  assert.deepEqual(copy.plans[day].filter(s=>s.title).map(s=>s.title).join(","),"Updated,local,Updated");
  assert.throws(()=>c.undoPoolMerge(copy,5));
  c.undoPoolMerge(copy,4);
  assert.deepEqual(copy.plans,structuredClone(before.plans));
  assert.equal(copy.extraFixed.length,0);
  assert.deepEqual(copy.tasks,before.tasks);
});

test("reject unsupported formats, malformed rules, and unsafe task identifiers",t=>{
  const c=client(t,"android");
  const f=JSON.parse(c.poolExport({...empty(),tasks:[{title:"Test",id:"x"}]},day,true));
  for(const x of ["bad","{}",JSON.stringify({...f,version:2}),JSON.stringify({...f,fixed:[{}]})])
    assert.throws(()=>c.parsePool(x));
  f.tasks[0].id='" onclick="x';
  assert.throws(()=>c.parsePool(JSON.stringify(f)));
});
