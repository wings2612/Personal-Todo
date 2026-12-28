const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

function client(mac) {
  const data = new Map();
  const call = json => {
    const {get, put} = JSON.parse(json);
    if (get) return data.get(get) ?? "";
    Object.entries(put).forEach(([k, v])=>data.set(k, v));
    return "ok";
  };
  const window = mac ? {webkit:{messageHandlers:{store:{postMessage:async json=>call(json)}}}} : {WsStorage:{call}};
  const context = vm.createContext({
    window, document:{addEventListener(){}}, matchMedia:()=>({addEventListener(){}}), bg:{}
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,"local.js"),"utf8"),context);
  return context;
}

for (const mac of [true,false]) {
  test((mac ? "WK" : "Android") + " bridge protocol retains local edits and a static avatar",async()=>{
    const {request}=client(mac);
    const route="/api/todo";
    const first=await request(route);
    assert.equal(first.revision,0);
    await request(route,{revision:0,state:{avatarCrop:{version:1},tasks:[{title:"阅读"}]},avatar:"local-photo"});
    const next=await request(route);
    assert.equal(next.revision,1);
    assert.equal(next.state.tasks[0].title,"阅读");
    await assert.rejects(request("https://invalid.example"));
  });
}
test("offline changes do not require a model or network",()=>{
  const {offlineAdjust}=client(false);
  const r=offlineAdjust("明天下午两点到五点外出，晚训保留");
  assert.equal(r.start,840);
  assert.equal(r.end,1020);
  assert.ok(r.training && r.tomorrow);
  assert.equal(offlineAdjust("今天14:15到15:30开会").start,855);
  assert.throws(()=>offlineAdjust("明天25点到26点开会"));
  assert.throws(()=>offlineAdjust("取消所有安排"));
});
