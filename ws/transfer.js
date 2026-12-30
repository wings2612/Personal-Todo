// JSON is an interchange format for active pool entries, not a SQLite dump.
const poolFileLimit = 4 * 1024 * 1024;
const poolDays = ["每天","工作日","周末","周一至周六",...Array.from("一二三四五六日",d=>"周"+d)];

function activeRules(data, day) {
  const rules = [];
  function add(key, title, slot, id) {
    if (data.fixedUntil?.[key] <= day) return;
    const {a,b,days} = slot;
    rules.push({id,title:fixedName(data.fixedNames,key,day,title),a,b,days});
  }
  // Built-in tasks can have multiple intervals with the same name.
  for (const [title,times] of fixedTasks)
    for (const slot of times) add(title,title,slot);
  for (const slot of data.extraFixed || []) add(slot.id,slot.title,slot,slot.id);
  return rules;
}

function poolExport(data, day, mobile) {
  const tasks = data.tasks.filter(t => !t.done).map(t => ({
    id:t.id, title:t.title, category:t.category || "", note:t.note || "",
    week:t.week || "", due:t.due || "", starred:!!t.starred,
    kind:(mobile ? t.pool && !t.week : t.kind === "idea") ? "idea" : "task"
  }));
  return JSON.stringify({format:"ws-todo-pool",version:1,tasks,fixed:activeRules(data,day)});
}

function parsePool(text) {
  if (new Blob([text]).size > poolFileLimit) throw Error("迁移文件不能超过 4 MB");
  let file;
  try { file=JSON.parse(text); }
  catch { throw Error("文件无法读取，请选择导出的 JSON 文件"); }
  if (file?.format !== "ws-todo-pool" || file.version !== 1)
    throw Error("不支持该文件格式或版本");
  function check(ok) { if (!ok) throw Error("任务池文件内容无效，未导入任何项目"); }
  const validText = x => typeof x === "string";
  const validDate = x => validText(x) && (!x || (/^\d{4}-\d\d-\d\d$/.test(x) && key(dateOf(x))===x));
  const validId = x => validText(x) && /^[a-zA-Z0-9_-]{1,100}$/.test(x) && !(x in Object.prototype);
  check(Array.isArray(file.tasks) && Array.isArray(file.fixed) && file.fixed.length<=1440);
  // Only copy validated fields. Never trust file-supplied HTML, storage keys or plans.
  const tasks = file.tasks.map(t => {
    check(t && validId(t.id) && validText(t.title) && t.title.trim());
    check(validText(t.category) && validText(t.note) && validDate(t.week) && validDate(t.due));
    check(["idea","task"].includes(t.kind) && typeof t.starred==="boolean");
    const {id,title,category,note,week,due,kind,starred}=t;
    return {id,title,category,note,week,due,kind,starred};
  });
  const fixed = file.fixed.map(t => {
    check(t && validText(t.title) && t.title.trim() && t.title.length<=100);
    check(t.id===undefined || (validId(t.id) && t.id.startsWith("fixed-")));
    check(poolDays.includes(t.days) && Number.isInteger(t.a) && Number.isInteger(t.b));
    check(t.a>=0 && t.b>t.a && t.b<=2879 && t.b-t.a<=1440);
    const {id,title,a,b,days}=t;
    return {id,title,a,b,days};
  });
  return {tasks,fixed};
}

function poolMerge(data, file, day, mobile) {
  const tasks=[], fixed=[], conflicts=[];
  const taskIds=new Set(data.tasks.map(t=>t.id));
  const rules=activeRules(data,day);
  const fixedIds=new Set((data.extraFixed || []).map(t=>t.id));
  const signature=t=>JSON.stringify([t.title,t.a,t.b,t.days]);
  const known=new Set(rules.map(signature));
  const weekDays=week(day);
  let duplicates=0;
  for (const t of file.tasks) {
    if (taskIds.has(t.id)) { duplicates++; continue; }
    taskIds.add(t.id);
    tasks.push(mobile ? {...t,pool:t.kind==="idea"} : t);
  }
  for (const t of file.fixed) {
    if (known.has(signature(t)) || (t.id && fixedIds.has(t.id))) { duplicates++; continue; }
    if (t.a<START || t.b>END) {
      conflicts.push(t.title+" · "+range(t)+" 超出本机作息");
      continue;
    }
    if (rules.some(r=>r.a<t.b && r.b>t.a &&
        weekDays.some(d=>applies(r.days,d) && applies(t.days,d)))) {
      conflicts.push(t.title+" · "+range(t)+" 与固定任务重叠");
      continue;
    }
    const item={...t,id:t.id || "fixed-"+localId(),from:day};
    fixedIds.add(item.id);
    known.add(signature(t));
    rules.push(item);
    fixed.push(item);
  }
  return {tasks,fixed,conflicts,duplicates};
}

function applyPoolMerge(next, merge, nextRevision) {
  // save() operates on a deep copy. Write the rollback data together with it.
  const backup={revision:nextRevision,tasks:next.tasks.length,fixed:next.extraFixed?.length || 0,
    undo:next.undo,alerts:next.alerts,plans:{}};
  next.tasks.push(...merge.tasks);
  for (const rule of merge.fixed) {
    for (const [d,slots] of Object.entries(next.plans)) {
      if (d>=rule.from && applies(rule.days,d) && !backup.plans[d])
        backup.plans[d]=slots;
    }
    addFixed(next,rule);
  }
  next.poolUndo=backup;
}

function undoPoolMerge(next, rev) {
  const backup=next.poolUndo;
  if (backup?.revision!==rev) throw Error("本机数据已有更改，无法撤销");
  next.tasks.length=backup.tasks;
  if (next.extraFixed) next.extraFixed.length=backup.fixed;
  Object.assign(next.plans,backup.plans);
  next.undo=backup.undo;
  next.alerts=backup.alerts;
  delete next.poolUndo;
}

function transferSettings() {
  return `<h3>日程与任务迁移</h3>
    <button data-export-pool>导出配置</button>
    <button data-import-pool>导入配置</button>
    <input type="file" hidden id="pool-file" accept="application/json,.json">
    ${state.poolUndo?.revision===revision ? '<button data-undo-pool>撤销导入</button>' : ""}
    ${state.scheduleBackup ? '<button data-restore-schedule>恢复导入前数据</button>' : ""}
    <p>包含日历、任务、完成记录和习惯打卡。文件为明文，请保存在本机。</p>`;
}

function previewPool(text) {
  const day=current().day, rev=revision;
  const merge=poolMerge(state,parsePool(text),day,document.body.classList.contains("phone"));
  const ideas=merge.tasks.filter(t=>t.kind==="idea").length;
  const skipped=merge.conflicts.map(t=>"<p>"+esc(t)+"</p>").join("");
  popup("导入任务池",
    `<p>新增 ${ideas} 个想法、${merge.tasks.length-ideas} 个任务、${merge.fixed.length} 条固定规则。</p>
    <p>跳过 ${merge.duplicates} 个重复项目。保留本机已有安排，固定任务从今天起自动排入日历。</p>
    ${skipped ? '<details><summary>跳过 '+merge.conflicts.length+' 条冲突规则</summary>'+skipped+'</details>' : ""}
    <p>导入后可在下次修改前撤销。</p>`,async ()=>{
      if (rev!==revision || day!==current().day) {
        $("dialog output").textContent="日期或数据已变化，请重新导入";
        return;
      }
      if (await save(next=>applyPoolMerge(next,merge,rev+1))) notify("已合并任务池");
    });
  $("dialog .primary").textContent="确认导入";
  $("dialog .primary").disabled=!merge.tasks.length && !merge.fixed.length;
}

function poolExportResult(status) {
  if (status!=="cancel") notify(status==="ok" ? "日程与任务已导出" : "导出失败，请检查保存位置");
}

document.addEventListener("click", async e=>{
  const btn=e.target.closest("button");
  if (!btn || busy || !state) return;
  if (btn.hasAttribute("data-restore-schedule")) previewSchedule(state.scheduleBackup.data,true);
  if (btn.hasAttribute("data-import-pool")) $("#pool-file").click();
  if (btn.hasAttribute("data-undo-pool")) {
    if (await save(next=>undoPoolMerge(next,revision))) notify("已撤销导入");
  }
  if (btn.hasAttribute("data-export-pool")) {
    try {
      const text=exportSchedule(state,document.body.classList.contains("phone"));
      if (window.WsFiles) window.WsFiles.savePool(text);
      else poolExportResult(await storage({exportPool:text}));
    } catch (err) { notify(err.message); }
  }
});

document.addEventListener("change",async e=>{
  if (e.target.id!=="pool-file") return;
  const file=e.target.files[0];
  e.target.value="";
  if (!file || busy) return;
  try {
    if (file.size>poolFileLimit) throw Error("迁移文件不能超过 4 MB");
    const text=await file.text();
    if (busy || dialog.open) return;
    let fileData;
    try { fileData=JSON.parse(text); }
    catch { throw Error("请选择 Ws To-Do 导出的 JSON 文件"); }
    if (fileData?.format==="ws-todo-pool") previewPool(text);
    else previewSchedule(readSchedule(fileData),false);
  } catch (err) { notify(err.message); }
});
