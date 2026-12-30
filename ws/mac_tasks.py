"""Extend the shared desktop UI. Fail fast on shared UI changes."""
from pathlib import Path

def mac_tasks(html, js, css):
    root = Path(__file__).parent
    def change(old, new):
        nonlocal js
        if js.count(old) != 1:
            raise ValueError(f"Unexpected Mac task hook: {old}")
        js = js.replace(old, new)

    html = html.replace('>任务</button', '>任务池</button').replace(
        '<button class="nav" data-page="3">',
        '''<button class="nav" data-page="5"><svg width="19" height="19" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/>
        <path d="m7 12 3 3 7-7"/></svg>已完成</button><button class="nav" data-page="3">''')
    change('if (keep && past && $("details"))', 'if (page === 0 && keep && past && $("details"))')
    change("i === page", "+el.dataset.page === page")
    change('"任务", "统计", "设置"]', '"任务池", "统计", "设置", "已完成"]')
    change('tasks, stats, settings]', 'tasks, stats, settings, completed]')
    change('avatar) {', 'avatar, feedback = null) {')
    change('    state = next;', '    state = next;\n    if (feedback) await feedback();')
    next_line = 'const next = future[0];' if 'const next = future[0];' in js else 'const next = future.find(s => s.title);'
    change(next_line, next_line + '\n  const due = nextDue(state.tasks, day);')
    change('    (past.length', '    (due ? taskRow(due) : "") +\n    (past.length')
    change('!t.done && !t.week)', '!t.done && !t.week && t.kind !== "idea" && t !== due)')
    change('const goals = state.tasks.filter(\n    (t) => t.week === dates[0] && !t.done && !scheduled(t.id),\n  );',
           'const goals = prioritized(state.tasks.filter(t => canBook(t, dates[0]) && !scheduled(t.id)));')
    change('const color = !s.title', 'const color = available(s, d)')
    change('!t.done &&\n      (!t.week || t.week === monday(d)) &&',
           '(t.id === slot.task || (available(slot,d) && canBook(t,d))) &&')
    change('t.id === id && !scheduled(id)', 't.id === id && canBook(t, blank.dataset.slot.split(" ")[0]) && !scheduled(id)')
    change('    [...fixedTasks.keys(),', '''    fixedRows()
  );
}
function fixedRows() {
  const day = current().day;
  return (
    [...fixedTasks.keys(),''')
    js = js[:js.index('function taskRow(')] + (root/'mac_tasks.js').read_text() + js[js.index('function taskEdit('):]
    change('t.week ? "周目标 · " + t.week : "任务",', '''t.week ? "周目标 · " + t.week : t.kind === "idea" ? "临时想法" : "任务",''')
    change('      "</textarea>" +', '''      "</textarea>" +
      (t.week ? "" : '<label>类型<select name="kind"><option value="task">任务</option><option value="idea" ' +
        (t.kind === "idea" ? "selected" : "") + '>临时想法</option></select></label>') +''')
    change('        if (t.id) {', '''        if (f.kind === "idea") f.due = "";
        if (t.id) {''')
    change('  if ($("[data-delete]"))', '''  const kind = dialog.querySelector('[name=kind]');
  if (kind) {
    const due = dialog.querySelector('[name=due]').closest("label");
    kind.onchange = () => due.hidden = kind.value === "idea";
    kind.onchange();
  }
  if ($("[data-delete]"))''')
    js = js[:js.index('  if (a.check)')] + '''  if ("idea" in a) taskEdit({title:"",kind:"idea"});
  if ("newTask" in a) taskEdit({title:"",kind:"task"});
  if (a.star) save(n => {
    const t = n.tasks.find(t => t.id === a.star);
    t.starred = !t.starred;
  });
  if (a.check) return checkTask(btn);
''' + js[js.index('  if ("habit" in a)'):]
    return html, js, css + '\n' + (root/'mac_tasks.css').read_text()
