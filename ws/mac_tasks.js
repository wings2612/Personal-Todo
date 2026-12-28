// Mac task metadata stays in the existing workspace document. Calendar
// entries keep their task IDs so checking off a task never erases a booking.
function prioritized(items) {
  return items.slice().sort((a,b) => Number(!!b.starred) - Number(!!a.starred));
}

function nextDue(items, day) {
  return prioritized(items.filter(t => !t.done && t.kind !== "idea" && t.due >= day))
    .sort((a,b) => a.due.localeCompare(b.due))[0];
}

function canBook(t, day) {
  return !t.done && t.kind !== "idea" && (!t.week || t.week === monday(day));
}

function available(s, day) {
  return !s.task && (!s.title || (s.title === "灵活安排" && !isFixed(s, day)));
}

function taskRow(t) {
  const id = esc(t.id);
  const info = t.done
    ? (t.completedAt ? new Date(t.completedAt).toLocaleDateString("zh-CN") : "")
    : [t.category, t.due && "截止 " + t.due, t.week && t.week + " 周"].filter(Boolean).join(" · ");
  const star = t.done ? "" :
    `<button data-star="${id}" aria-label="标星" aria-pressed="${!!t.starred}">${t.starred ? "★" : "☆"}</button>`;
  return `<div class="row pool-row">
    <button class="check" data-check="${id}" aria-label="${t.done ? "恢复任务" : "完成任务"}">${t.done ? "✓" : ""}</button>
    <button class="task-title ${t.done ? "muted finished" : ""}" data-task="${id}">${esc(t.title)}</button>
    <em>${esc(info)}</em>${star}</div>`;
}

function tasks() {
  const open = prioritized(state.tasks.filter(t => !t.done));
  const rows = idea => open.filter(t => (t.kind === "idea") === idea).map(taskRow).join("");
  // Read the existing groups before render replaces the article.
  function group(key, title, body, expanded = true) {
    const previous = content.querySelector(`details[data-group="${key}"]`);
    const show = previous?.open ?? expanded;
    return `<details class="pool-group" data-group="${key}"${show ? " open" : ""}>
      <summary>${title}</summary>${body}</details>`;
  }
  return group("ideas", "临时想法", '<button data-idea>＋ 想法</button>' + rows(true)) +
    group("tasks", "任务", '<button data-new-task>＋ 任务</button><button data-goal>＋ 本周目标</button>' + rows(false)) +
    group("fixed", "固定任务", '<button data-add-fixed>＋ 新增固定任务</button>' + fixedRows(), false);
}

function completed() {
  return state.tasks.filter(t => t.done)
    .sort((a,b) => (b.completedAt || 0) - (a.completedAt || 0))
    .map(taskRow).join("") || "<p>暂无已完成的任务</p>";
}

function toggleTask(t) {
  t.done = !t.done;
  if (t.done) t.completedAt = Date.now();
  else delete t.completedAt;
}

function checkTask(btn) {
  const row = btn.closest(".pool-row");
  const task = state.tasks.find(t => t.id === btn.dataset.check);
  if (!task) return;
  const animate = !task.done && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Start the write immediately. Only delay removing the row after success.
  const feedback = animate ? async () => {
    row.classList.add("finishing");
    btn.textContent = "✓";
    await new Promise(resolve => setTimeout(resolve, 360));
  } : null;
  return save(n => toggleTask(n.tasks.find(t => t.id === task.id)), undefined, false, undefined, feedback);
}
