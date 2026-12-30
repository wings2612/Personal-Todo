// A desktop template has two variants, Sunday and the rest of the week.
// Transfer the slots themselves, never depend on the destination's presets.
const initialHours = [START, END];
const originalFixed = new Map(fixedTasks);
const nativeDays = JSON.stringify([originalTemplate("2024-01-01"),originalTemplate("2024-01-07")]);
let importedDays = null;

function template(day) {
  return importedDays
    ? importedDays[Number(dateOf(day).getDay() === 0)].map(s => ({...s}))
    : originalTemplate(day);
}

function applyPlanning(config) {
  START = config.dayStart ?? initialHours[0];
  END = config.dayEnd ?? START + (initialHours[1] - initialHours[0]);
  importedDays = config.baseDays && JSON.stringify(config.baseDays)!==nativeDays ? config.baseDays : null;
  fixedTasks.clear();
  if (!importedDays) {
    for (const [title, times] of originalFixed) fixedTasks.set(title, times);
    return;
  }
  importedDays.forEach((slots, sunday) => {
    for (const {a,b,title} of slots) {
      if (!title) continue;
      if (!fixedTasks.has(title)) fixedTasks.set(title, []);
      const times = fixedTasks.get(title);
      const same = times.find(t => t.a === a && t.b === b);
      if (same) same.days = "每天";
      else times.push({a,b,days:sunday ? "周日" : "周一至周六"});
    }
  });
}

function planningHours(wake, sleep) {
  const parse = v => Number(v.slice(0,2))*60 + Number(v.slice(3));
  const dayStart = parse(wake), end = parse(sleep);
  return {dayStart, dayEnd:end + (end <= dayStart ? 1440 : 0)};
}
