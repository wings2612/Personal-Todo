// One schema in both directions. Rebuild every nested object so media, UI
// preferences, temporary undo state and previous backups cannot leak into a file.
function scheduleFields(s) {
  function valid(test) {
    if (!test) throw Error("日程文件数据不完整或格式不正确，未修改本机数据");
  }
  const object = x => x && typeof x === "object" && !Array.isArray(x);
  const string = x => typeof x === "string";
  const int = Number.isSafeInteger;
  const date = d => string(d) && /^\d{4}-\d\d-\d\d$/.test(d) && key(dateOf(d))===d;
  const id = x => string(x) && /^[a-zA-Z0-9_-]{1,100}$/.test(x) && !(x in Object.prototype);
  const flag = x => x === undefined || typeof x === "boolean";
  function dictionary(map, convert) {
    valid(object(map));
    return Object.fromEntries(Object.entries(map).map(([k,v])=>{
      valid(k && !(k in Object.prototype) && k!=="prototype");
      return [k,convert(v,k)];
    }));
  }
  valid(object(s));
  const {dayStart,dayEnd,hoursConfigured}=s;
  valid(typeof hoursConfigured==="boolean");
  valid(int(dayStart) && dayStart>=0 && dayStart<1440 &&
    int(dayEnd) && dayEnd>dayStart && dayEnd<=dayStart+1440);
  function interval({a,b,title}) {
    valid(int(a) && int(b) && dayStart<=a && a<b && b<=dayEnd && string(title));
    return {a,b,title};
  }
  valid(Array.isArray(s.tasks));
  const seen = new Set();
  const tasks=s.tasks.map(t=>{
    valid(object(t) && id(t.id) && !seen.has(t.id) && string(t.title) && t.title.trim());
    seen.add(t.id);
    const {title,category,note,week,due,kind,starred,done,completedAt}=t;
    valid([category,note].every(x=>x==null || string(x)));
    valid([week,due].every(x=>x==null || x==="" || date(x)));
    valid(kind==="task" || kind==="idea");
    valid(flag(starred) && flag(done) && (completedAt==null || (int(completedAt) && completedAt>=0 && completedAt<=8640000000000000)));
    return {id:t.id,title,category,note,week,due,kind,starred,done,completedAt};
  });
  function timeline(slots, base) {
    valid(Array.isArray(slots) && slots.length>0 && slots.length<=1440);
    let cursor=dayStart;
    const result=slots.map(s=>{
      valid(object(s) && s.a===cursor);
      const value=interval(s);
      cursor=s.b;
      if (base) {
        valid(!(s.title in Object.prototype) && s.title!=="prototype" && !s.task && !s.fixedId && !s.custom);
      } else {
        valid(flag(s.custom) && (s.task==null || id(s.task)) && (s.fixedId==null || id(s.fixedId)));
        if (s.task) value.task=s.task;
        if (s.fixedId) value.fixedId=s.fixedId;
        if (s.custom) value.custom=true;
      }
      return value;
    });
    valid(cursor===dayEnd);
    return result;
  }
  valid(Array.isArray(s.baseDays) && s.baseDays.length===2);
  const baseDays=s.baseDays.map(slots=>timeline(slots,true));
  const plans=dictionary(s.plans,(slots,d)=>{
    valid(date(d));
    return timeline(slots,false);
  });
  valid(Array.isArray(s.extraFixed));
  const extraFixed=s.extraFixed.map(f=>{
    valid(object(f) && id(f.id) && f.id.startsWith("fixed-") && !seen.has(f.id));
    seen.add(f.id);
    valid(poolDays.includes(f.days) && date(f.from) && f.title);
    return {...interval(f),id:f.id,days:f.days,from:f.from};
  });
  const fixedNames=dictionary(s.fixedNames,history=>{
    valid(Array.isArray(history));
    return history.map(change=>{
      valid(object(change) && (change.from==="" || date(change.from)) && string(change.name));
      return {from:change.from,name:change.name};
    });
  });
  const fixedUntil=dictionary(s.fixedUntil,d=>{valid(date(d)); return d;});
  valid(Array.isArray(s.habits) && s.habits.every(string));
  const habits=[...s.habits];
  const logs=dictionary(s.logs,(entries,d)=>{
    valid(date(d) && Array.isArray(entries) && entries.every(i=>int(i) && i>=0 && i<habits.length));
    return [...new Set(entries)];
  });
  valid(Array.isArray(s.alerts) && s.alerts.every(k=>{
    if (!string(k) || !/^\d{4}-\d\d-\d\d\/\d{1,4}$/.test(k)) return false;
    const [d,a]=k.split("/");
    return date(d) && +a>=dayStart && +a<dayEnd;
  }));
  return {dayStart,dayEnd,hoursConfigured,baseDays,extraFixed,fixedNames,fixedUntil,
    tasks,plans,habits,logs,alerts:[...new Set(s.alerts)]};
}

function captureSchedule(data,mobile) {
  return scheduleFields({
    dayStart:START,dayEnd:END,hoursConfigured:hasHours(data),baseDays:[template("2024-01-01"),template("2024-01-07")],
    extraFixed:data.extraFixed || [],fixedNames:data.fixedNames || {},fixedUntil:data.fixedUntil || {},
    tasks:data.tasks.map(t=>({...t,kind:(mobile ? t.pool && !t.week : t.kind==="idea") ? "idea" : "task"})),
    plans:data.plans,habits:data.habits,logs:data.logs,alerts:data.alerts || []
  });
}

function exportSchedule(data,mobile) {
  const text=JSON.stringify({format:"ws-todo-schedule",version:2,data:captureSchedule(data,mobile)});
  if (new Blob([text]).size>poolFileLimit) throw Error("日程文件超过 4 MB，未导出");
  return text;
}

function readSchedule(file) {
  if (file?.format!=="ws-todo-schedule" || file.version!==2) throw Error("不支持该文件格式或版本");
  return scheduleFields(file.data);
}

function replaceSchedule(next, data, mobile, rev) {
  const previous=captureSchedule(next,mobile);
  const imported=scheduleFields(data);
  if (mobile) for (const task of imported.tasks) task.pool=task.kind==="idea";
  Object.assign(next,imported);
  next.scheduleBackup={data:previous,revision:rev};
  delete next.poolUndo;
  delete next.undo;
}

function previewSchedule(data,restoring) {
  const mobile=document.body.classList.contains("phone");
  const rev=revision;
  const done=data.tasks.filter(t=>t.done).length;
  const dates=Object.keys(data.plans).sort();
  const period=dates.length ? "（"+dates[0]+" 至 "+dates.at(-1)+"）" : "";
  const unchanged=JSON.stringify(data)===JSON.stringify(captureSchedule(state,mobile));
  const rules= new Set(data.baseDays.flat().map(s=>s.title).filter(Boolean)).size + data.extraFixed.length;
  popup(restoring ? "恢复上次备份" : "导入日程与任务",
    `<p>作息 ${range({a:data.dayStart,b:data.dayEnd})}</p>
     <p>未完成 ${data.tasks.length-done} 项，已完成 ${done} 项，固定任务 ${rules} 项。</p>
     <p>单日安排 ${dates.length} 天${period}，习惯 ${data.habits.length} 项。</p>
     <p>将替换本机日程、任务、提醒和打卡记录，保留头像、背景和外观。仅保留最近一次替换前的本机备份。</p>`,
    async ()=>{
      if (revision!==rev) { $("dialog output").textContent="本机数据已更新，请重新打开"; return; }
      if (await save(next=>replaceSchedule(next,data,mobile,rev+1)))
        notify(restoring ? "已恢复日程与任务" : "已导入，原数据已在本机备份");
    });
  if (unchanged) {
    $("dialog output").textContent="与本机数据一致，无需重复导入";
    $("dialog .primary").disabled=true;
  }
  $("dialog .primary").textContent=restoring ? "确认恢复" : "确认替换";
}
