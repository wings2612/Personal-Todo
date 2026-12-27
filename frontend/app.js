const state = {
  activeTab: "today",
  backlogFilter: "all",
  horizonDays: [],
  slotsById: {},
  itemsById: {},
};

const TRACK_LABELS = {
  inbox: "Inbox",
  short_term: "短期重点",
  long_term: "长期能力",
  interest: "兴趣与生活",
  idea: "Idea 收集池",
};

const ROLE_LABELS = {
  focus: "本周期主攻",
  maintenance: "低摩擦维持",
  paused: "本周期暂缓",
};

const MASCOT_TIPS = [
  "先确认真实容量，再选 1~2 件大事稳稳推进就好~",
  "没做完的不会自动滚到明天，记得在分诊台做取舍哦。",
  "兴趣不是打卡任务，记得给自己留出纯娱乐和创作时间~",
  "长期任务只要保持低摩擦接触，就不用担心生疏啦。",
];

const MASCOT_INTERVAL_MS = 10 * 60 * 1000;
const MASCOT_GIFS = [
  "/assets/mascot.gif",
  ...[
    "1394782", "1400351", "1402523", "1405503", "1411506", "1413885",
    "1418445", "1426654", "1429354", "1431515", "1434120",
  ].map((suffix) => `/assets/mascots/IMG_179612${suffix}.gif`),
];

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (_) {
    throw new Error(`接口 ${url} 返回异常 (${res.status})，请重启 ./run.sh 后刷新页面`);
  }
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setMascotSpeech(text) {
  const el = document.getElementById("mascot-speech");
  if (el && text) el.textContent = text;
}

function initMascot() {
  const images = [...document.querySelectorAll("#brand-mascot, #dock-mascot")];
  images.forEach((img) => {
    img.addEventListener("error", () => {
      if (!img.dataset.triedFallback && img.dataset.fallback) {
        img.dataset.triedFallback = "1";
        img.src = img.dataset.fallback;
      } else if (img.parentElement) {
        img.parentElement.classList.add("is-fallback");
      }
    });
  });
  if (images.length) {
    let choices = [];
    let current = "";
    let nextChange = 0;
    let timer;
    const rotateMascot = (manual = false) => {
      const now = Date.now();
      clearTimeout(timer);
      if (!manual && now < nextChange) {
        timer = setTimeout(rotateMascot, nextChange - now);
        return;
      }
      if (!choices.length) {
        choices = [...MASCOT_GIFS];
        for (let i = choices.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [choices[i], choices[j]] = [choices[j], choices[i]];
        }
        if (choices[choices.length - 1] === current) {
          [choices[0], choices[choices.length - 1]] = [choices[choices.length - 1], choices[0]];
        }
      }
      current = choices.pop();
      nextChange = now + MASCOT_INTERVAL_MS;
      images.forEach((img) => {
        delete img.dataset.triedFallback;
        img.parentElement?.classList.remove("is-fallback");
        img.src = current;
      });
      timer = setTimeout(rotateMascot, MASCOT_INTERVAL_MS);
    };
    rotateMascot();
    document.getElementById("btn-change-mascot")?.addEventListener("click", () => rotateMascot(true));
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) rotateMascot();
    });
  }

  const bubble = document.getElementById("mascot-bubble");
  const closeBtn = document.getElementById("btn-toggle-mascot");
  const floatBtn = document.getElementById("mascot-avatar-btn");
  if (closeBtn && bubble) {
    closeBtn.addEventListener("click", () => bubble.classList.add("collapsed"));
  }
  if (floatBtn && bubble) {
    floatBtn.addEventListener("click", () => {
      if (bubble.classList.contains("collapsed")) {
        bubble.classList.remove("collapsed");
      } else {
        const nextTip = MASCOT_TIPS[Math.floor(Math.random() * MASCOT_TIPS.length)];
        setMascotSpeech(nextTip);
      }
    });
  }
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll(".tab").forEach((button) => {
    const active = button.dataset.tab === tab;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  render();
}

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.getElementById(btn.dataset.close).close();
  });
});

document.getElementById("capture-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const titleEl = document.getElementById("capture-title");
  const domainEl = document.getElementById("capture-domain");
  const trackEl = document.getElementById("capture-track");
  try {
    await api("/api/items", {
      method: "POST",
      body: JSON.stringify({
        title: titleEl.value,
        domain: domainEl.value || "未分类",
        track_type: trackEl.value,
      }),
    });
    titleEl.value = "";
    domainEl.value = "";
    render();
  } catch (err) {
    alert(err.message);
  }
});

const layoutButton = document.getElementById("btn-switch-layout");

function applyLayout(layout) {
  const desktop = layout === "desktop";
  document.body.dataset.layout = desktop ? "desktop" : "classic";
  layoutButton.textContent = desktop ? "切换到经典版" : "切换到桌面版";
}

layoutButton.addEventListener("click", async () => {
  if (layoutButton.hasAttribute("aria-disabled")) return;
  const layout = document.body.dataset.layout === "desktop" ? "classic" : "desktop";
  layoutButton.setAttribute("aria-disabled", "true");
  try {
    const saved = await api("/api/settings/layout", { method: "POST", body: JSON.stringify({ layout }) });
    applyLayout(saved.layout);
  } catch (err) {
    alert(err.message);
  } finally {
    layoutButton.removeAttribute("aria-disabled");
  }
});

const settingsDialog = document.getElementById("settings-dialog");
const settingsTabs = [...settingsDialog.querySelectorAll('[role="tab"]')];
const settingsHours = document.getElementById("settings-daily-hours");
const profileMode = document.getElementById("settings-profile-mode");
const manualProfile = document.getElementById("settings-manual-profile");
const markdownProfile = document.getElementById("settings-markdown-profile");
const markdownFile = document.getElementById("settings-profile-file");
const backgroundFile = document.getElementById("settings-background-file");
const backgroundOpacity = document.getElementById("settings-background-opacity");
const backgroundFit = document.getElementById("settings-background-fit");
const backgroundPreview = document.getElementById("settings-background-preview");
let backgroundDraft;
let previewUrl;
let backgroundRevision = 0;

function selectSettingsTab(selectedTab) {
  for (const tab of settingsTabs) {
    const selected = tab === selectedTab;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
  }
}

for (const [index, tab] of settingsTabs.entries()) {
  tab.addEventListener("click", () => selectSettingsTab(tab));
  tab.addEventListener("keydown", (event) => {
    const last = settingsTabs.length - 1;
    const next = {
      ArrowUp: index === 0 ? last : index - 1,
      ArrowDown: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    selectSettingsTab(settingsTabs[next]);
    settingsTabs[next].focus();
  });
}

settingsHours.addEventListener("invalid", () => selectSettingsTab(settingsTabs[0]));

function updateProfileSource() {
  document.getElementById("settings-manual-pane").hidden = profileMode.value !== "manual";
  document.getElementById("settings-markdown-pane").hidden = profileMode.value !== "markdown";
}
profileMode.addEventListener("change", updateProfileSource);
settingsDialog.addEventListener("close", () => {
  if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
  previewUrl = "";
});

function setBackgroundStyle(node, url, opacity, fit) {
  node.style.setProperty("--user-background", url ? `url("${url}")` : "none");
  node.style.setProperty("--user-background-opacity", Number(opacity) / 100);
  node.style.setProperty("--user-background-size", { cover: "cover", contain: "contain", fill: "100% 100%", repeat: "auto" }[fit]);
  node.style.setProperty("--user-background-repeat", fit === "repeat" ? "repeat" : "no-repeat");
}

function applySavedBackground(personal) {
  const url = personal.has_background ? `/api/background?v=${++backgroundRevision}` : "";
  setBackgroundStyle(document.body, url, personal.background_opacity, personal.background_fit);
  return url;
}

function updateBackgroundPreview() {
  document.getElementById("settings-opacity-label").value = backgroundOpacity.value + "%";
  setBackgroundStyle(backgroundPreview, previewUrl, backgroundOpacity.value, backgroundFit.value);
}

function setPreviewUrl(url) {
  if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
  previewUrl = url;
  updateBackgroundPreview();
}

backgroundOpacity.addEventListener("input", updateBackgroundPreview);
backgroundFit.addEventListener("change", updateBackgroundPreview);
backgroundFile.addEventListener("change", () => {
  const file = backgroundFile.files[0];
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    settingsError.textContent = "背景图片最大为 8 MB。";
    settingsError.hidden = false;
    backgroundFile.value = "";
    return;
  }
  backgroundDraft = file;
  settingsError.hidden = true;
  setPreviewUrl(URL.createObjectURL(file));
});
document.getElementById("settings-clear-background").addEventListener("click", () => {
  backgroundFile.value = "";
  backgroundDraft = null;
  setPreviewUrl("");
});

async function readMarkdown(file) {
  if (!/\.(md|markdown)$/i.test(file.name) || file.size > 48000) {
    throw new Error("请选择 12000 字以内的 Markdown 文件。");
  }
  const content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()).trim();
  if (!content || [...content].length > 12000) throw new Error("Markdown 需要有内容，最多 12000 字。");
  return content;
}

markdownFile.addEventListener("change", async () => {
  const file = markdownFile.files[0];
  if (!file) return;
  try {
    const content = await readMarkdown(file);
    if (markdownFile.files[0] === file) markdownProfile.value = content;
    settingsError.hidden = true;
  } catch (error) {
    if (markdownFile.files[0] === file) {
      markdownFile.value = "";
      settingsError.textContent = error.message;
      settingsError.hidden = false;
    }
  }
});

function readBackground(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("无法读取背景图片。"));
    reader.readAsDataURL(file);
  });
}
const settingsError = document.getElementById("settings-error");
document.getElementById("btn-open-settings").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const settings = await api("/api/settings");
    settingsHours.value = settings.default_available_hours;
    const personal = settings.personal;
    profileMode.value = personal.profile_mode;
    manualProfile.value = personal.manual_profile;
    markdownProfile.value = personal.markdown_profile;
    markdownFile.value = "";
    backgroundFile.value = "";
    backgroundDraft = undefined;
    backgroundOpacity.value = personal.background_opacity;
    backgroundFit.value = personal.background_fit;
    setPreviewUrl(applySavedBackground(personal));
    updateProfileSource();
    settingsError.hidden = true;
    selectSettingsTab(settingsTabs[0]);
    settingsDialog.showModal();
  } catch (error) {
    alert(error.message);
  } finally {
    button.disabled = false;
  }
});

document.getElementById("settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = event.submitter;
  if (submit.disabled) return;
  submit.disabled = true;
  settingsError.hidden = true;
  try {
    const personal = {
      profile_mode: profileMode.value,
      manual_profile: manualProfile.value,
      markdown_profile: markdownFile.files[0] ? await readMarkdown(markdownFile.files[0]) : markdownProfile.value,
      background_opacity: Number(backgroundOpacity.value),
      background_fit: backgroundFit.value,
    };
    if (backgroundDraft !== undefined) {
      personal.background_image = backgroundDraft ? await readBackground(backgroundDraft) : null;
    }
    const saved = await api("/api/settings", {
      method: "POST",
      body: JSON.stringify({ default_available_hours: settingsHours.valueAsNumber, personal }),
    });
    applySavedBackground(saved.personal);
    settingsDialog.close();
    state.horizonDays = [];
    await render();
  } catch (error) {
    settingsError.textContent = error.message;
    settingsError.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

// 提前 2-3 天问询弹窗
const checkinDialog = document.getElementById("checkin-dialog");
const checkinHours = document.getElementById("checkin-hours");
const checkinUseDefault = document.getElementById("checkin-use-default");
let checkinDefaultHours;

function syncCheckinDefault() {
  checkinHours.disabled = checkinUseDefault.checked;
  if (checkinUseDefault.checked) checkinHours.value = checkinDefaultHours;
}

checkinUseDefault.addEventListener("change", syncCheckinDefault);
const noteTaskList = document.getElementById("checkin-note-tasks");
const noteTaskStatus = document.getElementById("note-task-status");
let checkinNoteTasks = [];
let removedNoteSlots = [];
let noteTitlesToSkip = new Set();
let extractedNotes = null;
let savingCheckin = false;

function getCheckinNotes() {
  return {
    outing_note: document.getElementById("checkin-outing-note").value,
    unexpected_tasks: document.getElementById("checkin-unexpected-note").value,
  };
}

function renderNoteTasks() {
  noteTaskList.innerHTML = checkinNoteTasks.map((task, index) => `
    <div class="list-item" data-note-index="${index}">
      <label>
        待办
        <input data-note-field="title" value="${escapeHtml(task.title)}" maxlength="160" required />
      </label>
      <div class="row-2">
        <label>最晚完成<input data-note-field="due_time" type="time" value="${escapeHtml(task.due_time)}" required /></label>
        <label>预计分钟<input data-note-field="minutes" type="number" min="1" max="180" value="${task.minutes}" required /></label>
      </div>
      <button type="button" class="btn btn-ghost" data-remove-note>移除待办</button>
    </div>
  `).join("");
}

noteTaskList.addEventListener("input", (event) => {
  const field = event.target.dataset.noteField;
  const row = event.target.closest("[data-note-index]");
  if (field && row) checkinNoteTasks[Number(row.dataset.noteIndex)][field] = event.target.value;
});

noteTaskList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-note]");
  if (!button) return;
  const [removed] = checkinNoteTasks.splice(Number(button.closest("[data-note-index]").dataset.noteIndex), 1);
  if (removed.id) removedNoteSlots.push(removed.id);
  noteTitlesToSkip.add(removed.title.trim());
  if (removed.originalTitle) noteTitlesToSkip.add(removed.originalTitle);
  renderNoteTasks();
});

document.getElementById("btn-add-note-task").addEventListener("click", () => {
  if (checkinNoteTasks.length >= 25) {
    noteTaskStatus.textContent = "每天最多添加 25 条备注待办。";
    return;
  }
  checkinNoteTasks.push({ title: "", due_time: "12:00", minutes: 15 });
  renderNoteTasks();
  noteTaskList.lastElementChild?.querySelector("input")?.focus();
});

async function extractNoteTasks() {
  const notes = getCheckinNotes();
  const signature = JSON.stringify(notes);
  if (signature === extractedNotes) return 0;
  const date = document.getElementById("checkin-date").value;
  const data = await api("/api/horizon/note-tasks", { method: "POST", body: signature });
  if (date !== document.getElementById("checkin-date").value || !checkinDialog.open) return 0;
  const knownTitles = new Set(noteTitlesToSkip);
  checkinNoteTasks.forEach((task) => {
    knownTitles.add(task.title.trim());
    if (task.originalTitle) knownTitles.add(task.originalTitle);
  });
  const available = Math.max(0, 25 - checkinNoteTasks.length);
  const suggestions = data.tasks.filter((task) => !knownTitles.has(task.title)).slice(0, available);
  checkinNoteTasks.push(...suggestions.map((task) => ({ ...task, originalTitle: task.title })));
  extractedNotes = signature;
  if (suggestions.length) renderNoteTasks();
  return suggestions.length;
}

document.getElementById("btn-extract-note-tasks").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (savingCheckin) return;
  button.disabled = true;
  try {
    const count = await extractNoteTasks();
    noteTaskStatus.textContent = count
      ? `已提取 ${count} 条，请核对截止时间后保存。`
      : "没有新的待办可提取，需要的话可以手动添加。";
  } catch (error) {
    noteTaskStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.getElementById("checkin-going-out").addEventListener("change", (e) => {
  if (e.target.value === "1" && Number(checkinHours.value) >= 4) {
    checkinUseDefault.checked = false;
    syncCheckinDefault();
    checkinHours.value = "2.5";
  }
});

async function submitCheckin(generateAiAfter) {
  if (savingCheckin || !document.getElementById("checkin-form").reportValidity()) return;
  savingCheckin = true;
  try {
    if (await extractNoteTasks()) {
      noteTaskStatus.textContent = "已提取备注待办。请核对截止时间，再点一次保存。";
      noteTaskStatus.scrollIntoView({ block: "nearest" });
      return;
    }
    await saveCheckin(generateAiAfter);
  } finally {
    savingCheckin = false;
  }
}

async function saveCheckin(generateAiAfter) {
  const planDate = document.getElementById("checkin-date").value;
  await api("/api/horizon/checkin", {
    method: "POST",
    body: JSON.stringify({
      plan_date: planDate,
      is_going_out: document.getElementById("checkin-going-out").value === "1",
      ...getCheckinNotes(),
      available_hours: checkinHours.valueAsNumber,
      use_default_capacity: checkinUseDefault.checked,
      energy_level: document.getElementById("checkin-energy").value,
      new_task_title: document.getElementById("checkin-task-title").value,
      new_task_hours: Number(document.getElementById("checkin-task-hours").value || 1.0),
      note_tasks: checkinNoteTasks,
      remove_note_slots: removedNoteSlots,
    }),
  });
  if (generateAiAfter) {
    await api("/api/ai/horizon", { method: "POST", body: JSON.stringify({ plan_date: planDate }) });
  }
  checkinDialog.close();
  render();
}

document.getElementById("checkin-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await submitCheckin(false);
  } catch (err) {
    alert(err.message);
  }
});

document.getElementById("btn-checkin-and-ai").addEventListener("click", async () => {
  try {
    await submitCheckin(true);
  } catch (err) {
    alert(err.message);
  }
});

window.openCheckinByDate = (planDate) => {
  const dayObj = state.horizonDays.find((d) => d.plan_date === planDate);
  if (!dayObj) return alert("未找到该日期数据，请刷新页面重试");
  openCheckinModal(dayObj);
};

window.openCheckinModal = (dayObj) => {
  document.getElementById("checkin-date").value = dayObj.plan_date;
  document.getElementById("checkin-title").textContent = `${dayObj.relative_label}（${dayObj.weekday_label}）短期安排问询`;
  document.getElementById("checkin-date-pill").textContent = dayObj.plan_date;
  document.getElementById("checkin-going-out").value = dayObj.is_going_out ? "1" : "0";
  checkinDefaultHours = dayObj.default_available_hours;
  checkinHours.value = dayObj.available_hours;
  checkinUseDefault.checked = dayObj.uses_default_capacity;
  document.getElementById("checkin-default-label").textContent = `沿用每日默认时长（${checkinDefaultHours} 小时）`;
  syncCheckinDefault();
  document.getElementById("checkin-energy").value = dayObj.energy_level || "normal";
  document.getElementById("checkin-outing-note").value = dayObj.outing_note || "";
  document.getElementById("checkin-unexpected-note").value = dayObj.unexpected_tasks || "";
  const noteSlots = (dayObj.slots || []).filter((slot) => slot.due_time);
  checkinNoteTasks = noteSlots.filter((slot) => slot.status === "planned").map((slot) => ({
    id: slot.id, title: slot.title, originalTitle: slot.note || slot.title, due_time: slot.due_time,
    minutes: Math.round(slot.planned_hours * 60),
  }));
  removedNoteSlots = [];
  noteTitlesToSkip = new Set([
    ...(dayObj.dismissed_note_titles || []),
    ...noteSlots.filter((slot) => slot.status === "done").flatMap((slot) => [slot.title, slot.note]),
  ]);
  extractedNotes = null;
  noteTaskStatus.textContent = "";
  renderNoteTasks();
  document.getElementById("checkin-task-title").value = "";
  document.getElementById("checkin-task-hours").value = "1.5";
  checkinDialog.showModal();
};

// 排入指定日期弹窗
const scheduleDialog = document.getElementById("schedule-dialog");
const scheduleReminder = document.getElementById("schedule-reminder");
const scheduleHours = document.getElementById("schedule-hours");
scheduleReminder.addEventListener("input", () => {
  scheduleHours.disabled = Boolean(scheduleReminder.value);
});
document.getElementById("schedule-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/slots", {
      method: "POST",
      body: JSON.stringify({
        item_id: Number(document.getElementById("schedule-item-id").value),
        plan_date: document.getElementById("schedule-date").value,
        planned_hours: Number(scheduleHours.value),
        reminder_time: scheduleReminder.value,
        slot_type: document.getElementById("schedule-slot-type").value,
      }),
    });
    scheduleDialog.close();
    render();
  } catch (err) {
    alert(err.message);
  }
});

window.openScheduleByItem = async (itemId, defaultHours, slotType) => {
  const item = state.itemsById[itemId];
  if (!item) return alert("未找到该任务，请刷新页面重试");
  await openScheduleModal(item.id, item.title, defaultHours, slotType);
};

window.openScheduleModal = async (itemId, title, defaultHours, slotType) => {
  if (state.horizonDays.length === 0) {
    const h = await api("/api/horizon");
    state.horizonDays = h.days;
  }
  document.getElementById("schedule-item-id").value = itemId;
  document.getElementById("schedule-item-title").textContent = title;
  scheduleHours.value = defaultHours;
  scheduleHours.disabled = false;
  scheduleReminder.value = "";
  document.getElementById("schedule-slot-type").value = slotType || "main";
  const select = document.getElementById("schedule-date");
  select.innerHTML = state.horizonDays
    .map((d) => `<option value="${d.plan_date}">${d.relative_label} · ${d.plan_date} (${d.weekday_label})</option>`)
    .join("");
  scheduleDialog.showModal();
};

const outputDialog = document.getElementById("output-dialog");
const reminderDialog = document.getElementById("reminder-dialog");
let reminderSlot = null;
window.openSlotReminder = (id) => {
  const slot = state.slotsById[id];
  if (!slot) return;
  reminderSlot = id;
  document.getElementById("reminder-task").textContent = `${slot.plan_date} · ${slot.title}`;
  document.getElementById("reminder-time").value = slot.reminder_time || "";
  reminderDialog.showModal();
};

document.getElementById("reminder-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = event.submitter;
  submit.disabled = true;
  try {
    await api(`/api/slots/${reminderSlot}/reminder`, {
      method: "POST",
      body: JSON.stringify({ reminder_time: document.getElementById("reminder-time").value }),
    });
    reminderDialog.close();
    await render();
  } catch (error) {
    alert(error.message);
  } finally {
    submit.disabled = false;
  }
});

function reminderLabel(slot) {
  if (!slot.reminder_time) return `预估 ${slot.planned_hours}h`;
  const [hour, minute] = slot.reminder_time.split(":").map(Number);
  const end = (hour * 60 + minute + 40) % (24 * 60);
  const endTime = [Math.floor(end / 60), end % 60].map((part) => String(part).padStart(2, "0")).join(":");
  return `${slot.reminder_time}–${endTime} · 40 分钟`;
}

function deadlineLabel(slot) {
  if (!slot.due_time) return `<span class="muted">${reminderLabel(slot)}</span>`;
  const due = `${slot.plan_date}T${slot.due_time}:00`;
  const done = slot.status === "done";
  const late = done ? (slot.completed_at || "").replace(" ", "T") >= due : new Date() >= new Date(due);
  const label = done ? (late ? "逾期完成" : "按时完成") : (late ? "已过截止" : "截止");
  const style = done ? (late ? "badge-warn" : "badge-ok") : (late ? "badge-danger" : "badge-warn");
  return `<span class="badge ${style}" ${done ? "" : `data-note-deadline="${due}"`}>${label} · ${slot.due_time}</span>`;
}

function refreshNoteDeadlineLabels() {
  const now = new Date();
  document.querySelectorAll("[data-note-deadline]").forEach((badge) => {
    if (now < new Date(badge.dataset.noteDeadline)) return;
    badge.classList.replace("badge-warn", "badge-danger");
    badge.textContent = `已过截止 · ${badge.dataset.noteDeadline.slice(11, 16)}`;
    badge.removeAttribute("data-note-deadline");
  });
}

window.completeNoteTask = async (id, button) => {
  const slot = state.slotsById[id];
  if (!slot?.due_time || button.disabled) return;
  button.disabled = true;
  try {
    await api("/api/outputs", {
      method: "POST",
      body: JSON.stringify({
        item_id: slot.item_id, slot_id: slot.id, summary: `已完成：${slot.title}`, hours_spent: 0,
      }),
    });
    await render();
  } catch (error) {
    alert(error.message);
  } finally {
    button.disabled = false;
  }
};

const englishDialog = document.getElementById("english-dialog");
const englishDescriptions = {
  vocabulary: "最多记 5 项。可以填例句或重要词组，剩下的位置留空。",
  dictation: "在小程序听写一句，核对原句并记录错误。",
  listening: "在「每日英语听力」听至少 20 分钟，选择难度适中的材料。",
  news: "学习一条 Breaking News，记下新闻要点或一个表达。",
};
let englishToday = [];
let englishActivity = "";
const vocabularyFields = document.getElementById("english-fields");

function renderPhrasePractice(row, practice) {
  const target = row.querySelector("[data-practice-result]");
  const labels = [["sentence", "例句"], ["structure", "句式拆解"], ["pattern", "可复用句型"], ["exercise", "仿写练习"]];
  target.replaceChildren();
  for (const [key, label] of labels) {
    const line = document.createElement("p");
    const heading = document.createElement("strong");
    heading.textContent = label + "  ";
    line.append(heading, practice[key]);
    target.append(line);
  }
}

vocabularyFields.addEventListener("input", (event) => {
  const row = event.target.closest("[data-vocabulary-row]");
  if (!row) return;
  const mode = row.querySelector("[data-detail-kind]").value;
  row.querySelector("[data-generate-practice]").hidden = mode !== "phrase";
  const value = row.querySelector("[data-detail-value]");
  value.placeholder = mode === "phrase" ? "如 make sense of" : "写下自己的例句";
  value.maxLength = mode === "phrase" ? 200 : 550;
  if (row.querySelector("[data-detail-kind]") === event.target || value === event.target) {
    row.practice = null;
    row.querySelector("[data-practice-result]").replaceChildren();
  }
});

vocabularyFields.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-generate-practice]");
  if (!button) return;
  const row = button.closest("[data-vocabulary-row]");
  const value = row.querySelector("[data-detail-value]");
  const kind = row.querySelector("[data-detail-kind]");
  const result = row.querySelector("[data-practice-result]");
  const phrase = value.value.trim();
  if (!phrase) {
    result.textContent = "先填入重要词组。";
    value.focus();
    return;
  }
  button.disabled = true;
  const isCurrent = () => row.isConnected && englishDialog.open && kind.value === "phrase" && value.value.trim() === phrase;
  result.textContent = "正在生成例句与句式练习…";
  try {
    const data = await api("/api/english/phrase-practice", { method: "POST", body: JSON.stringify({ phrase }) });
    if (!isCurrent()) return;
    row.practice = { phrase, ...data.practice };
    renderPhrasePractice(row, data.practice);
  } catch (error) {
    if (isCurrent()) result.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

function renderEnglish(activities) {
  const renderRow = (item) => `
    <div class="list-item row-between">
      <div><strong>${escapeHtml(item.title)}</strong>
        <div class="muted">${englishDescriptions[item.id]}</div>
      </div>
      <button class="btn ${item.record ? "btn-ok" : "btn-ghost"}" onclick="openEnglish('${item.id}')">
        ${item.record ? "查看 / 修改" : "记录"}
      </button>
    </div>`;
  return `
    <section class="card" aria-labelledby="english-title">
      <strong id="english-title">每日英语</strong>
      <h4>学习</h4>
      ${activities.filter((item) => item.id !== "review").map(renderRow).join("")}
      <h4>每日复盘</h4>
      <div class="list-item row-between">
        <div>
          <span class="badge">每日 16:00 提醒</span>
          <div class="muted">学习记录保存后再开始。系统会从今天和到期的旧内容里出题，作答后可对照原记录。</div>
        </div>
        <button class="btn btn-primary" onclick="openEnglishReview()">
          ${activities.find((item) => item.id === "review")?.record?.answers ? "查看答题" : "开始复盘"}
        </button>
      </div>
    </section>`;
}

window.openEnglish = (id) => {
  const activity = englishToday.find((item) => item.id === id);
  if (!activity) return;
  englishActivity = id;
  const saved = activity.record || {};
  const input = (name, label, value) => `<label>${label}<input name="${name}" value="${escapeHtml(value)}" required /></label>`;
  const area = (name, label) => `<label>${label}<textarea name="${name}" rows="2" required>${escapeHtml(saved[name])}</textarea></label>`;
  let fields;
  if (id === "vocabulary") {
    fields = Array.from({ length: 5 }, (_, i) => {
      const entry = saved.words?.[i] || {};
      return `<div class="list-item" data-vocabulary-row>
        <div class="row-2">
          <label>词汇 ${i + 1}<input data-vocabulary-word maxlength="160" value="${escapeHtml(entry.word)}"></label>
          <label>补充内容<select data-detail-kind><option value="example">例句</option>
            <option value="phrase" ${entry.phrase ? "selected" : ""}>重要词组</option></select></label>
        </div>
        <label>${entry.phrase ? "词组" : "例句 / 词组"}<input data-detail-value maxlength="${entry.phrase ? 200 : 550}"
          value="${escapeHtml(entry.phrase || entry.example)}"></label>
        <div class="actions-inline"><button type="button" class="btn btn-ghost" data-generate-practice ${entry.phrase ? "" : "hidden"}>AI 生成句式练习</button></div>
        <div class="task-note" data-practice-result role="status"></div>
      </div>`;
    }).join("");
  } else if (id === "dictation") {
    fields = area("sentence", "听写原句") + area("mistakes", "听写错误（若无错误，填「无」）");
  } else if (id === "listening") {
    fields = `
      ${input("material", "所听材料", saved.material)}
      <label>实际听力分钟数<input type="number" name="minutes" min="20" max="1440" value="${saved.minutes || 20}" required /></label>
      <label class="english-checkbox"><input type="checkbox" name="moderate" ${saved.moderate ? "checked" : ""} required /> 材料难度适中</label>
      ${area("takeaway", "听懂了什么？")}`;
  } else {
    fields = input("material", "新闻标题", saved.material) + area("takeaway", "新闻要点或学到的表达");
  }
  document.getElementById("english-heading").textContent = activity.title;
  document.getElementById("english-fields").innerHTML = fields;
  if (id === "vocabulary") {
    vocabularyFields.querySelectorAll("[data-vocabulary-row]").forEach((row, index) => {
      const entry = saved.words?.[index];
      if (entry?.practice && entry.phrase) {
        row.practice = { phrase: entry.phrase, ...entry.practice };
        renderPhrasePractice(row, entry.practice);
      }
    });
  }
  englishDialog.showModal();
};

document.getElementById("english-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = new FormData(event.currentTarget);
  const data = { ...Object.fromEntries(fields), activity: englishActivity };
  if (englishActivity === "vocabulary") {
    data.words = [...vocabularyFields.querySelectorAll("[data-vocabulary-row]")].map((row) => {
      const kind = row.querySelector("[data-detail-kind]").value;
      const text = row.querySelector("[data-detail-value]").value.trim();
      const item = { word: row.querySelector("[data-vocabulary-word]").value.trim(), [kind]: text };
      if (kind === "phrase" && row.practice?.phrase === text) item.practice = row.practice;
      return item;
    });
  } else if (englishActivity === "listening") {
    data.minutes = Number(data.minutes);
    data.moderate = fields.has("moderate");
  }
  const submit = event.submitter;
  submit.disabled = true;
  try {
    await api("/api/english", { method: "POST", body: JSON.stringify(data) });
    englishDialog.close();
    await render();
  } catch (error) {
    alert(error.message);
  } finally {
    submit.disabled = false;
  }
});

const englishReviewDialog = document.getElementById("english-review-dialog");
const englishReviewStatus = document.getElementById("english-review-status");
const englishReviewQuestions = document.getElementById("english-review-questions");
const englishReviewSubmit = document.getElementById("english-review-submit");
let englishReview = null;
let reviewRequest = 0;
let englishReviewDraft = [];
let englishReviewDraftId = null;

function renderEnglishReview(data) {
  englishReview = data;
  if (englishReviewDraftId !== data.id) {
    englishReviewDraftId = data.id;
    englishReviewDraft = [];
  }
  const sections = [
    ["今日回顾", data.questions.filter((question) => question.source_date === data.day)],
    ["间隔复习", data.questions.filter((question) => question.source_date !== data.day)],
  ];
  englishReviewStatus.textContent = data.completed
    ? "已保存。对照原记录，看看你记住了什么。"
    : data.model
      ? "本地 AI 已出题。想不起来可以直接写「想不起来」。"
      : "本地模型暂不可用，已用学习记录生成练习。想不起来可以直接写「想不起来」。";
  englishReviewQuestions.innerHTML = sections.filter(([, questions]) => questions.length).map(([title, questions]) => `
    <section aria-label="${title}">
      <h4>${title}</h4>
      ${questions.map((q) => {
        const index = data.questions.indexOf(q);
        return `
          <div class="list-item">
            <span class="badge">${escapeHtml(q.category)}${q.source_date !== data.day ? ` · ${escapeHtml(q.source_date)}` : ""}</span>
            ${data.completed
              ? `<p>${escapeHtml(q.prompt)}</p><div class="output-summary">你的回答：${escapeHtml(data.answers[index])}</div>
                 <div class="output-summary muted">参考记录：${escapeHtml(q.reference)}</div>`
              : `<label class="output-summary">${escapeHtml(q.prompt)}
                   <textarea name="answer-${index}" rows="2" maxlength="4000" required>${escapeHtml(englishReviewDraft[index])}</textarea>
                 </label>`}
          </div>`;
      }).join("")}
    </section>`).join("");
  englishReviewSubmit.hidden = data.completed;
}

window.openEnglishReview = async () => {
  if (englishReviewDialog.open) return;
  const request = ++reviewRequest;
  englishReview = null;
  englishReviewQuestions.replaceChildren();
  englishReviewSubmit.hidden = true;
  englishReviewStatus.textContent = "正在根据学习记录出题…";
  englishReviewDialog.showModal();
  try {
    const data = await api("/api/english/review/start", { method: "POST", body: "{}" });
    if (request === reviewRequest && englishReviewDialog.open) renderEnglishReview(data);
  } catch (error) {
    if (request === reviewRequest) englishReviewStatus.textContent = error.message;
  }
};

englishReviewQuestions.addEventListener("input", (event) => {
  if (event.target instanceof HTMLTextAreaElement) {
    englishReviewDraft[Number(event.target.name.split("-")[1])] = event.target.value;
  }
});

document.getElementById("english-review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!englishReview || englishReview.completed || englishReviewSubmit.disabled) return;
  const fields = new FormData(event.currentTarget);
  englishReviewSubmit.disabled = true;
  try {
    const data = await api("/api/english/review/submit", {
      method: "POST",
      body: JSON.stringify({
        id: englishReview.id,
        answers: englishReview.questions.map((_, index) => fields.get(`answer-${index}`)),
      }),
    });
    englishReviewDraft = [];
    renderEnglishReview(data);
    await render();
  } catch (error) {
    englishReviewStatus.textContent = error.message;
  } finally {
    englishReviewSubmit.disabled = false;
  }
});
const routineLabels = { math: "数学学习 / 复习", thesis: "论文推进", exercise: "体育锻炼" };
document.getElementById("output-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/outputs", {
      method: "POST",
      body: JSON.stringify({
        item_id: Number(document.getElementById("output-item-id").value) || null,
        slot_id: Number(document.getElementById("output-slot-id").value) || null,
        routine: document.getElementById("output-routine").value || null,
        math_period: document.getElementById("output-math-period").value || null,
        math_activity: document.getElementById("output-math-activity").value || null,
        summary: document.getElementById("output-summary").value,
        hours_spent: Number(document.getElementById("output-hours").value),
        resume_anchor: document.getElementById("output-anchor").value,
      }),
    });
    outputDialog.close();
    document.getElementById("output-form").reset();
    render();
  } catch (err) {
    alert(err.message);
  }
});

window.openOutputBySlot = (slotId) => {
  const s = state.slotsById[slotId];
  if (!s) return alert("未找到该任务槽，请刷新页面重试");
  openOutputModal(s.item_id, s.id, s.title, s.resume_anchor || "");
};

window.openOutputModal = (itemId, slotId, title, anchor, routine = "", hours = 1) => {
  document.getElementById("output-form").reset();
  document.getElementById("output-item-id").value = itemId || "";
  document.getElementById("output-slot-id").value = slotId || "";
  document.getElementById("output-routine").value = routine;
  document.getElementById("output-math-period").value = "";
  document.getElementById("output-math-activity").value = "";
  document.getElementById("output-item-title").textContent = title;
  document.getElementById("output-hours").value = hours;
  const anchorInput = document.getElementById("output-anchor");
  anchorInput.value = anchor || "";
  anchorInput.disabled = Boolean(routine);
  outputDialog.showModal();
};

window.openRoutineOutput = (activity, hours) => {
  openOutputModal(null, null, routineLabels[activity], "", activity, hours);
};

const MATH_ACTIVITIES = { study: "数学学习", review: "数学复习", thesis: "论文推进" };

function renderMathPlan(plan, allowRecording = false) {
  if (!plan?.length) return "";
  return `
    <form class="math-plan" data-math-date="${plan[0].date}">
      <strong>每日数学</strong>
      ${plan[0].suggested ? '<div class="muted">程序推荐 · 可直接使用或改选两项</div>' : ""}
      <div class="row-2 math-periods">
        ${plan.map((block) => `
          <div>
            <label>${block.period === "am" ? "上午" : "下午"} · 1.5 小时
              <select name="${block.period}" ${block.done ? "disabled" : ""} data-current="${block.activity}">
                ${Object.entries(MATH_ACTIVITIES).map(([key, label]) => `
                  <option value="${key}" ${block.activity === key ? "selected" : ""}>${label}</option>
                `).join("")}
              </select>
            </label>
            ${block.done ? '<span class="badge badge-ok">已记录</span>' :
              allowRecording ? `<button type="button" class="btn btn-ghost" data-math-output="${block.period}">记录实际产出</button>` : ""}
          </div>
        `).join("")}
      </div>
      <div class="actions-inline">
        ${plan.every((block) => block.done) ? "" : '<button type="submit" class="btn btn-ghost">保存安排</button>'}
        <span class="muted" role="status"></span>
      </div>
    </form>`;
}

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("form[data-math-date]");
  if (!form) return;
  event.preventDefault();
  const submit = event.submitter;
  if (submit.disabled) return;
  const message = form.querySelector('[role="status"]');
  const am = form.elements.namedItem("am").value;
  const pm = form.elements.namedItem("pm").value;
  if (am === pm) {
    message.textContent = "上午和下午请选择两项不同的活动。";
    return;
  }
  submit.disabled = true;
  try {
    await api("/api/math-plan", {
      method: "POST", body: JSON.stringify({ date: form.dataset.mathDate, am, pm }),
    });
    await render();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-math-output]");
  if (!button) return;
  const form = button.closest("form");
  const selection = [...form.querySelectorAll("select")];
  if (selection.some((select) => select.value !== select.dataset.current)) {
    form.querySelector('[role="status"]').textContent = "请先保存修改后的安排。";
    return;
  }
  const period = button.dataset.mathOutput;
  const activity = form.elements.namedItem(period).value;
  openOutputModal(null, null, MATH_ACTIVITIES[activity], "", "", 1.5);
  document.getElementById("output-math-period").value = period;
  document.getElementById("output-math-activity").value = activity;
  document.getElementById("output-anchor").disabled = true;
});

function renderRoutines(routines, allowRecording = false) {
  if (!routines?.length) return "";
  const status = { done: "已记录", scheduled: "已排入日程", reserved: "已预留" };
  return `
    <strong>固定安排</strong>
    ${routines.map((r) => `
      <div class="list-item ${r.status === "done" ? "done" : ""}">
        <div class="row-between">
          <span>${escapeHtml(r.title)}</span>
          <span class="badge ${r.status === "done" ? "badge-ok" : ""}">
            ${status[r.status]}${r.status === "reserved" ? ` · ${r.minutes} 分钟` : ""}
          </span>
        </div>
        ${r.windows ? `
          <label class="actions-inline">
            时段（含洗澡）
            <select data-exercise-date="${r.date}" data-saved="${r.window_start}" ${r.status === "done" ? "disabled" : ""}>
              <option value="" ${r.window_start ? "" : "selected"} disabled>选择锻炼时段</option>
              ${Object.entries(r.windows).map(([start, end]) => `
                <option value="${start}" ${start === r.window_start ? "selected" : ""}>${start}–${end}</option>
              `).join("")}
            </select>
            <span class="muted" role="status"></span>
          </label>` : ""}
        ${allowRecording && r.status === "reserved" ? `
          <div class="actions-inline">
            ${r.activities.map((activity) => `
              <button class="btn btn-ghost" onclick="openRoutineOutput('${activity}', ${r.hours})">
                ${r.activities.length === 1 ? "记录实际产出" : `记录${routineLabels[activity]}`}
              </button>
            `).join("")}
          </div>
        ` : ""}
      </div>
    `).join("")}
  `;
}

document.addEventListener("change", async (event) => {
  const select = event.target.closest("select[data-exercise-date]");
  if (!select) return;
  select.disabled = true;
  const message = select.parentElement.querySelector('[role="status"]');
  message.textContent = "";
  try {
    await api("/api/exercise-window", {
      method: "POST",
      body: JSON.stringify({ date: select.dataset.exerciseDate, start: select.value }),
    });
    await render();
  } catch (error) {
    select.value = select.dataset.saved;
    message.textContent = error.message;
  } finally {
    select.disabled = false;
  }
});

async function render() {
  const container = document.getElementById("view-container");
  try {
    if (state.activeTab === "today") await renderToday(container);
    else if (state.activeTab === "horizon") await renderHorizon(container);
    else if (state.activeTab === "cycle") await renderCycle(container);
    else if (state.activeTab === "backlog") await renderBacklog(container);
    else if (state.activeTab === "review") await renderReview(container);
  } catch (err) {
    container.innerHTML = `
      <div class="card" style="border-color:#fca5a5; background:#fef2f2;">
        <strong>页面加载失败</strong>
        <p class="muted" style="color:#b91c1c">${escapeHtml(err.message)}</p>
        <button class="btn btn-ghost" onclick="location.reload()">刷新重试</button>
      </div>
    `;
  }
}

function capacityOverage(plannedHours, availableHours) {
  return Math.round((plannedHours - availableHours) * 100) / 100;
}

function renderCapacityNotice(overage, warning, within = "") {
  if (overage >= 1) return `<span class="badge badge-danger">${warning}</span>`;
  if (overage > 0) return '<div class="muted">建议完成已安排的任务后，先不加新任务。</div>';
  return within ? `<span class="badge badge-ok">${within}</span>` : "";
}

async function renderToday(container) {
  const data = await api("/api/today");
  try {
    const horizon = await api("/api/horizon");
    state.horizonDays = horizon.days || [];
  } catch (_) {
    state.horizonDays = data.unconfirmed_horizon || [];
  }
  (data.slots || []).forEach((s) => {
    state.slotsById[s.id] = s;
  });
  englishToday = data.english || [];

  const cap = data.capacity;
  const overage = capacityOverage(cap.planned_hours, cap.available_hours);
  const pct = cap.available_hours > 0 ? Math.min(100, Math.round((cap.planned_hours / cap.available_hours) * 100)) : 100;
  const unconfirmed = data.unconfirmed_horizon || [];

  if (overage >= 1) {
    setMascotSpeech("今天排得有点满啦，点「被临时打断」做点减法吧~");
  } else if (unconfirmed.length > 0) {
    setMascotSpeech(`未来还有 ${unconfirmed.length} 天没确认是否出门或有突发任务哦！`);
  } else if ((data.today_outputs || []).length > 0) {
    setMascotSpeech(`今天已经形成 ${data.today_outputs.length} 项实际产出啦，继续保持节奏！`);
  } else {
    setMascotSpeech("状态不错！挑一件最重要的事推进，不用追求把清单全打满~");
  }

  container.innerHTML = `
    ${
      unconfirmed.length
        ? `
      <div class="card" style="border-color:#fcd34d; background:#fffbeb;">
        <div class="row-between">
          <div>
            <strong>提前 2–3 天日程问询：还有 ${unconfirmed.length} 天待确认</strong>
            <div class="muted">先确认 ${unconfirmed.map((d) => `${d.relative_label}(${d.weekday_label})`).join("、")} 是否出门或有突发任务，再做预排。</div>
          </div>
          <div class="actions-inline" style="margin-top:0">
            <button class="btn btn-primary" onclick="openCheckinByDate('${unconfirmed[0].plan_date}')">立即问询 ${unconfirmed[0].relative_label}</button>
            <button class="btn btn-ghost" onclick="switchTab('horizon')">查看近3日</button>
          </div>
        </div>
      </div>
    `
        : ""
    }

    <div class="grid-2">
      <div>
        <div class="card">
          <div class="row-between">
            <div>
              <strong>今日容量 (${data.today})</strong>
              <div class="muted">已排 ${cap.planned_hours}h / 真实可用 ${cap.available_hours}h（${cap.uses_default_capacity ? "每日默认" : "今日单独设置"}） · ${cap.is_going_out ? `出门(${escapeHtml(cap.outing_note || "是")})` : "不出门"}
                ${renderCapacityNotice(overage, "容量超载，建议做减法", "容量健康")}
              </div>
            </div>
            <div class="actions-inline">
              <button class="btn btn-ghost" onclick="adjustCapacity(${cap.available_hours})">调整可用小时</button>
              <button class="btn btn-warn" onclick="triggerReplan()">被临时打断（生成重排草案）</button>
            </div>
          </div>
          <div class="capacity-bar">
            <div class="capacity-fill ${overage >= 1 ? "over" : ""}" style="width: ${pct}%"></div>
          </div>
        </div>

        ${data.math_plan.length ? `<section class="card">${renderMathPlan(data.math_plan, true)}</section>` : ""}
        ${data.routines.length ? `<section class="card">${renderRoutines(data.routines, true)}</section>` : ""}
        ${renderEnglish(englishToday)}

        ${renderProposalsHtml(data.pending_proposals)}
        ${renderTriageHtml(data.triage)}

        <div class="card">
          <div class="row-between">
            <strong>今日聚焦槽（弹性推进，不锁死时间点）</strong>
            <span class="muted">${data.slots.length} 项</span>
          </div>
          ${
            data.slots.length === 0
              ? '<p class="muted">今天还没有安排聚焦任务，可从「两周周期」或「任务池」挑选 1~3 项排入。</p>'
              : data.slots
                  .map(
                    (s) => `
                  <div class="list-item ${s.status === "done" ? "done" : ""}">
                    <div class="row-between">
                      <div>
                        <span class="badge">${TRACK_LABELS[s.track_type] || s.track_type}</span>
                        <strong>${escapeHtml(s.title)}</strong>
                      </div>
                      ${deadlineLabel(s)}
                    </div>
                    ${s.resume_anchor ? `<div class="muted" style="margin-top:4px">重启锚点：${escapeHtml(s.resume_anchor)}</div>` : ""}
                    ${s.deliverable ? `<div class="muted">期望产出：${escapeHtml(s.deliverable)}</div>` : ""}
                    <div class="actions-inline">
                      ${
                        s.status === "planned" && s.due_time
                          ? `<button class="btn btn-primary" onclick="completeNoteTask(${s.id}, this)">标记完成</button>
                             <button class="btn btn-ghost" onclick="openCheckinByDate('${s.plan_date}')">修改截止</button>`
                          : s.status === "planned"
                          ? `<button class="btn btn-primary" onclick="openOutputBySlot(${s.id})">记录实际产出</button>
                             <button class="btn btn-ghost" onclick="openSlotReminder(${s.id})">${s.reminder_time ? "修改提醒" : "设提醒"}</button>
                             <button class="btn btn-ghost" onclick="removeSlot(${s.id})">移出今日</button>`
                          : `<span class="badge badge-ok">今日已推进</span>`
                      }
                    </div>
                  </div>
                `
                  )
                  .join("")
          }
        </div>
      </div>

      <div>
        ${renderSignalsHtml(data.signals)}
        <div class="card">
          <strong>今日已形成产出 (${data.today_outputs.length})</strong>
          ${
            data.today_outputs.length === 0
              ? '<p class="muted">记录“真正产出了什么”，而不是只打勾。</p>'
              : data.today_outputs
                  .map(
                    (o) => `
                <div class="list-item">
                  <div class="row-between">
                    <span class="badge">${escapeHtml(o.domain)}</span>
                    <span class="muted">${o.hours_spent}h</span>
                  </div>
                  <div class="output-summary">${escapeHtml(o.summary)}</div>
                </div>
              `
                  )
                  .join("")
          }
        </div>
      </div>
    </div>
  `;
}

async function renderHorizon(container) {
  const data = await api("/api/horizon");
  state.horizonDays = data.days;
  data.days.forEach((day) => day.slots.forEach((slot) => { state.slotsById[slot.id] = slot; }));
  if (data.unconfirmed_count > 0) {
    setMascotSpeech(`提前 2–3 天看看安排吧，还有 ${data.unconfirmed_count} 天待确认~`);
  } else {
    setMascotSpeech("近 3 天的出门与突发安排都已确认，可以安心推进了！");
  }

  container.innerHTML = `
    ${renderProposalsHtml(data.pending_proposals)}
    <div class="grid-horizon">
      ${data.days
        .map((d) => {
          const overage = capacityOverage(d.planned_hours, d.available_hours);
          const pct = d.available_hours > 0 ? Math.min(100, Math.round((d.planned_hours / d.available_hours) * 100)) : 100;
          const needCheckin = d.offset_days > 0 && !d.confirmed_ahead;
          return `
            <div class="card" style="${needCheckin ? "border-color:#fcd34d;" : ""}">
              <div class="row-between">
                <div>
                  <strong>${d.relative_label} · ${d.weekday_label}</strong>
                  <div class="muted">${d.plan_date}</div>
                </div>
                ${
                  d.offset_days === 0
                    ? '<span class="badge">今日</span>'
                    : d.confirmed_ahead
                    ? '<span class="badge badge-ok">已确认</span>'
                    : '<span class="badge badge-warn">待问询</span>'
                }
              </div>

              <div class="muted" style="margin-top:8px">
                ${d.is_going_out ? `要出门：${escapeHtml(d.outing_note || "有外出安排")}` : "不出门（整块专注）"}
                ${d.unexpected_tasks ? `<div>备注：${escapeHtml(d.unexpected_tasks)}</div>` : ""}
              </div>

              <div style="margin-top:8px">
                <div class="row-between muted">
                  <span>已排 ${d.planned_hours}h / 可用 ${d.available_hours}h（${d.uses_default_capacity ? "每日默认" : "单日设置"}）</span>
                </div>
                ${renderCapacityNotice(overage, "超出容量，需取舍")}
                <div class="capacity-bar">
                  <div class="capacity-fill ${overage >= 1 ? "over" : ""}" style="width:${pct}%"></div>
                </div>
              </div>

              <div style="margin-top:12px">${renderRoutines(d.routines)}</div>
              ${renderMathPlan(d.math_plan, d.offset_days === 0)}
              ${d.english_minutes ? `<p class="muted">每日英语预留 ${d.english_minutes} 分钟</p>` : ""}
              ${
                d.slots.length === 0
                  ? '<p class="muted">暂无其他日程项</p>'
                  : d.slots
                      .map(
                        (s) => `
                      <div class="list-item ${s.status === "done" ? "done" : ""}">
                        <div class="row-between">
                          <span class="badge">${TRACK_LABELS[s.track_type] || s.track_type}</span>
                          ${deadlineLabel(s)}
                        </div>
                        <div style="margin-top:4px"><strong>${escapeHtml(s.title)}</strong></div>
                        ${
                          s.status === "planned" && s.due_time
                            ? `<div class="actions-inline">
                                ${d.offset_days === 0 ? `<button class="btn btn-primary" onclick="completeNoteTask(${s.id}, this)">标记完成</button>` : ""}
                                <button class="btn btn-ghost" onclick="openCheckinByDate('${s.plan_date}')">修改截止</button>
                              </div>`
                            : s.status === "planned"
                            ? `<div class="actions-inline">
                              <button class="btn btn-ghost" onclick="openSlotReminder(${s.id})">${s.reminder_time ? "修改提醒" : "设提醒"}</button>
                              <button class="btn btn-ghost" onclick="removeSlot(${s.id})">移除</button>
                            </div>`
                            : ""
                        }
                      </div>
                    `
                      )
                      .join("")
              }

              <div class="actions-inline">
                <button class="btn ${needCheckin ? "btn-primary" : "btn-ghost"}" onclick="openCheckinByDate('${d.plan_date}')">
                  ${needCheckin ? "回答问询（出门/突发）" : "修改安排"}
                </button>
                <button class="btn btn-warn" onclick="requestHorizonAi('${d.plan_date}')">AI 预排草案</button>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderPlanningNotes(payload) {
  let advice;
  try {
    advice = JSON.parse(payload).note_advice;
  } catch (_) {
    return "";
  }
  if (!advice?.length) return "";
  const labels = { prioritize: "建议优先", normal: "按常规考虑", defer: "建议暂缓" };
  const hasModel = advice.some((row) => row.source === "model");
  return `
    <details>
      <summary>${hasModel ? "本地模型的排程依据" : "任务备注已按本地规则处理"}</summary>
      ${advice.map((row) => `
        <div class="list-item">
          <strong>${escapeHtml(row.title)}</strong>
          <span class="badge">${labels[row.decision] || "参考备注"}</span>
          <div class="muted task-note">${escapeHtml(row.note)}</div>
          <div class="muted">${escapeHtml(row.reason)}${row.hours ? ` · 备注耗时约 ${Math.round(row.hours * 60)} 分钟` : ""}</div>
        </div>`).join("")}
    </details>`;
}

function renderProposalsHtml(proposals) {
  if (!proposals || proposals.length === 0) return "";
  return `
    <div class="card" style="border-color:#93c5fd; background:#f8fbff;">
      <strong>AI 提案待你确认（原则 3：AI 提建议，你做最终决策）</strong>
      ${proposals
        .map(
          (p) => `
        <div class="list-item">
          <div><strong>${escapeHtml(p.title)}</strong></div>
          <div class="muted" style="margin-top:4px">${escapeHtml(p.rationale)}</div>
          ${renderPlanningNotes(p.payload_json)}
          <div class="actions-inline">
            <button class="btn btn-primary" onclick="resolveProposal(${p.id}, 'accepted')">采纳并执行</button>
            <button class="btn btn-ghost" onclick="resolveProposal(${p.id}, 'rejected')">拒绝</button>
          </div>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

function renderTriageHtml(triage) {
  if (!triage || triage.length === 0) return "";
  return `
    <div class="card" style="border-color:#fcd34d; background:#fffbeb;">
      <strong>未完成分诊台（原则 5：绝不自动堆到明天，请重新评估）</strong>
      ${triage
        .map(
          (t) => `
        <div class="list-item">
          <div class="row-between">
            <div>
              <span class="badge badge-warn">原计划 ${t.plan_date}</span>
              <strong>${escapeHtml(t.title)}</strong>
            </div>
            ${t.defer_count >= 2 ? `<span class="badge badge-danger">已推迟 ${t.defer_count} 次</span>` : ""}
          </div>
          <div class="actions-inline">
            <button class="btn btn-primary" onclick="resolveTriage(${t.id}, 'reschedule')">排入今天重做</button>
            <button class="btn btn-ghost" onclick="resolveTriage(${t.id}, 'shrink')">缩小一半粒度</button>
            <button class="btn btn-warn" onclick="resolveTriage(${t.id}, 'defer_cycle')">移出本周期</button>
            <button class="btn btn-ghost" onclick="resolveTriage(${t.id}, 'drop')">放弃归档</button>
          </div>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

function renderSignalsHtml(signals) {
  return `
    <div class="card">
      <strong>4 轨道状态雷达</strong>
      ${
        signals.ddl_alerts.length
          ? `<div class="list-item"><span class="badge badge-danger">临近 DDL</span> ${signals.ddl_alerts
              .map((a) => `${escapeHtml(a.title)} (${a.days_left}天后)`)
              .join("；")}</div>`
          : ""
      }
      ${
        signals.budget_alerts.length
          ? `<div class="list-item"><span class="badge badge-warn">防超时提醒</span> ${signals.budget_alerts
              .map((b) => `${escapeHtml(b.title)} 已达 ${b.actual_hours}/${b.max_budget_hours}h`)
              .join("；")}</div>`
          : ""
      }
      ${
        signals.stale_long_term.length
          ? `<div class="list-item"><span class="badge">长期低摩擦提醒</span> ${signals.stale_long_term
              .map((l) => `${escapeHtml(l.title)}（已 ${l.days_since} 天未接触）`)
              .join("；")}</div>`
          : '<p class="muted">当前主攻长期任务接触良好。</p>'
      }
      ${
        signals.squeezed_interests.length
          ? `<div class="list-item"><span class="badge badge-ok">兴趣反挤压守护</span> ${signals.squeezed_interests
              .map((i) => `${escapeHtml(i.title)}（已 ${i.days_since} 天未体验，注意保留纯娱乐/创作时间）`)
              .join("；")}</div>`
          : ""
      }
      ${
        signals.necessity_reviews.length
          ? `<div class="list-item"><span class="badge badge-warn">必要性重审</span> ${signals.necessity_reviews
              .map((n) => `${escapeHtml(n.title)}（推迟 ${n.defer_count} 次）`)
              .join("；")}</div>`
          : ""
      }
    </div>
  `;
}

async function renderCycle(container) {
  const data = await api("/api/cycle");
  if (!data.cycle) {
    container.innerHTML = '<div class="card">暂无周期数据。</div>';
    return;
  }
  const c = data.cycle;
  (data.items || []).forEach((it) => {
    state.itemsById[it.id] = it;
  });
  const overage = capacityOverage(data.allocated_hours, c.capacity_hours);
  const pct = Math.min(100, Math.round((data.allocated_hours / c.capacity_hours) * 100));
  setMascotSpeech("两周周期内不用全部主攻，标为暂缓的项目可以安心放一放。");

  container.innerHTML = `
    <div class="card">
      <div class="row-between">
        <div>
          <strong>${escapeHtml(c.name)}</strong>
          <div class="muted">${escapeHtml(c.focus_notes)}</div>
        </div>
        <div>
          预估投入 ${data.allocated_hours}h / 周期容量 ${c.capacity_hours}h
          ${renderCapacityNotice(overage, "超出容量，需取舍", "在容量内")}
        </div>
      </div>
      <div class="capacity-bar">
        <div class="capacity-fill ${overage >= 1 ? "over" : ""}" style="width: ${pct}%"></div>
      </div>
    </div>

    <div class="card">
      <strong>本周期轨道配置（主攻 / 维持 / 暂缓）</strong>
      ${data.items
        .map(
          (it) => `
        <div class="list-item">
          <div class="row-between">
            <div>
              <span class="badge">${TRACK_LABELS[it.track_type] || it.track_type}</span>
              <span class="badge badge-warn">${ROLE_LABELS[it.cycle_role] || "未指定"}</span>
              <strong>${escapeHtml(it.title)}</strong>
            </div>
            <span class="muted">${escapeHtml(it.domain)} · 预估 ${it.estimated_hours ?? "-"}h / 实耗 ${it.actual_hours}h</span>
          </div>
          ${it.resume_anchor ? `<div class="muted" style="margin-top:4px">重启锚点：${escapeHtml(it.resume_anchor)}</div>` : ""}
          <div class="actions-inline">
            <button class="btn btn-primary" onclick="openScheduleByItem(${it.id}, ${it.sub_mode === "daily_touch" ? 0.3 : 1.5}, '${it.sub_mode === "daily_touch" ? "touch" : "main"}')">+ 排入日程</button>
            <button class="btn btn-ghost" onclick="setCycleRole(${it.id}, 'focus')">设为主攻</button>
            <button class="btn btn-ghost" onclick="setCycleRole(${it.id}, 'maintenance')">设为维持</button>
            <button class="btn btn-ghost" onclick="setCycleRole(${it.id}, 'paused')">设为暂缓</button>
          </div>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

async function renderBacklog(container) {
  const data = await api("/api/items");
  (data.items || []).forEach((it) => {
    state.itemsById[it.id] = it;
  });
  const filter = state.backlogFilter;
  const filtered = filter === "all" ? data.items : data.items.filter((i) => i.track_type === filter);
  setMascotSpeech("灵机一动先放在 Idea 池就好，不用急着变成今日压力~");

  container.innerHTML = `
    <div class="card">
      <div class="actions-inline">
        ${["all", "inbox", "short_term", "long_term", "interest", "idea"]
          .map(
            (key) => `
          <button class="btn ${filter === key ? "btn-primary" : "btn-ghost"}" onclick="setBacklogFilter('${key}')">
            ${key === "all" ? "全部" : TRACK_LABELS[key]}
          </button>
        `
          )
          .join("")}
      </div>
    </div>
    <div class="card">
      <strong>任务与 Idea 池 (${filtered.length})</strong>
      ${filtered.length === 0 ? '<p class="muted">这个分类暂时没有条目。</p>' : ""}
      ${filtered
        .map(
          (it) => `
        <div class="list-item">
          <div class="row-between">
            <div>
              <span class="badge">${TRACK_LABELS[it.track_type] || it.track_type}</span>
              <strong>${escapeHtml(it.title)}</strong>
            </div>
            <span class="muted">${escapeHtml(it.domain)}</span>
          </div>
          ${it.notes ? `<div class="muted task-note">备注：${escapeHtml(it.notes)}</div>` : ""}
          <div class="actions-inline">
            ${
              it.track_type === "idea"
                ? `<button class="btn btn-ok" onclick="promoteIdea(${it.id})">转为长期任务</button>`
                : `<button class="btn btn-primary" onclick="openScheduleByItem(${it.id}, 1.0, 'main')">+ 排入日程</button>`
            }
            ${
              it.track_type === "inbox"
                ? `
              <button class="btn btn-ghost" onclick="reclassify(${it.id}, 'short_term')">归为短期</button>
              <button class="btn btn-ghost" onclick="reclassify(${it.id}, 'long_term')">归为长期</button>
              <button class="btn btn-ghost" onclick="reclassify(${it.id}, 'interest')">归为兴趣</button>
              <button class="btn btn-ghost" onclick="openEditItem(${it.id}, 'idea')">放入 Idea</button>
            `
                : ""
            }
            <button class="btn btn-ghost" onclick="openEditItem(${it.id})">编辑</button>
          </div>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

async function renderReview(container) {
  const data = await api("/api/review");
  setMascotSpeech("复盘看的是真实产出和预估偏差，不是虚高的完成率数字~");

  container.innerHTML = `
    <div class="card">
      <div class="row-between">
        <div>
          <strong>成果与复盘（原则 8：衡量长期真实产出，不统计日完成率）</strong>
          <div class="muted">记录你真正产出了什么、时间花在哪里、预估偏差有多大</div>
        </div>
        ${
          data.cycle
            ? `<button class="btn btn-warn" onclick="generateReview(${data.cycle.id})">生成 AI 复盘草案</button>`
            : ""
        }
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <strong>各领域实际投入统计</strong>
        ${
          data.domain_hours.length === 0
            ? '<p class="muted">暂无产出记录，先在「今日驾驶舱」记录一次真实产出吧。</p>'
            : data.domain_hours
                .map(
                  (d) => `
              <div class="list-item row-between">
                <span>${escapeHtml(d.domain)}</span>
                <span><strong>${d.total_hours}h</strong>（${d.output_count} 项产出）</span>
              </div>
            `
                )
                .join("")
        }
      </div>

      <div class="card">
        <strong>时间预估偏差对比（预估 vs 实际）</strong>
        ${data.estimation_drift
          .map(
            (e) => `
          <div class="item-row list-item row-between">
            <span>${escapeHtml(e.title)}</span>
            <span class="muted">预估 ${e.estimated_hours}h / 实际 ${e.actual_hours}h</span>
          </div>
        `
          )
          .join("")}
      </div>
    </div>

    <div class="card">
      <strong>最近实际产出日志</strong>
      ${
        data.outputs.length === 0
          ? '<p class="muted">暂无记录。</p>'
          : data.outputs
              .map(
                (o) => `
            <div class="list-item">
              <div class="row-between">
                <div><span class="badge">${escapeHtml(o.domain)}</span> <span class="muted">${o.log_date}</span></div>
                <span class="muted">${o.hours_spent}h</span>
              </div>
              <div class="output-summary">${escapeHtml(o.summary)}</div>
            </div>
          `
              )
              .join("")
      }
    </div>
  `;
}

window.switchTab = switchTab;

window.adjustCapacity = async (current) => {
  const val = prompt("请输入今天实际可用的有效专注小时数（如 3.5）：", String(current));
  if (val === null) return;
  const num = Number(val);
  if (Number.isNaN(num) || num <= 0) return alert("请输入大于 0 的数字");
  await api("/api/capacity", { method: "POST", body: JSON.stringify({ available_hours: num }) });
  render();
};

window.triggerReplan = async () => {
  const rem = prompt("被临时事项打断后，今天还剩多少小时有效精力？（例如 2.0）", "2.0");
  if (rem === null) return;
  await api("/api/ai/replan", {
    method: "POST",
    body: JSON.stringify({ remaining_hours: Number(rem), reason: "突发打断调整" }),
  });
  render();
};

window.requestHorizonAi = async (planDate) => {
  await api("/api/ai/horizon", { method: "POST", body: JSON.stringify({ plan_date: planDate }) });
  render();
};

window.removeSlot = async (slotId) => {
  await api(`/api/slots/${slotId}/delete`, { method: "POST", body: JSON.stringify({}) });
  render();
};

window.resolveProposal = async (id, decision) => {
  await api(`/api/proposals/${id}/resolve`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
  render();
};

window.resolveTriage = async (id, decision) => {
  await api(`/api/triage/${id}/resolve`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
  render();
};

window.setCycleRole = async (itemId, role) => {
  await api(`/api/items/${itemId}/update`, {
    method: "POST",
    body: JSON.stringify({ cycle_role: role }),
  });
  render();
};

window.setBacklogFilter = (f) => {
  state.backlogFilter = f;
  render();
};

const editItemDialog = document.getElementById("edit-item-dialog");
const editItemForm = document.getElementById("edit-item-form");
const editItemError = document.getElementById("edit-item-error");
const itemTrack = editItemForm.elements.namedItem("track_type");
const itemSubMode = editItemForm.elements.namedItem("sub_mode");
const removePendingSlots = editItemForm.elements.namedItem("remove_pending_slots");
const editSubModes = {
  inbox: [], short_term: [["part_time", "兼职 / 有耗时上限"]],
  long_term: [["daily_touch", "每日最低接触"]],
  interest: [["vitality", "兴趣活动"], ["body", "体态与锻炼"]], idea: [],
};
const editTextFields = ["title", "domain", "deadline", "estimated_hours", "max_budget_hours", "deliverable", "resume_anchor", "notes"];
let editingItem = null;

function updateEditItemTrack(selectedMode) {
  const options = [["normal", "普通"], ...editSubModes[itemTrack.value]];
  itemSubMode.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
  itemSubMode.value = options.some(([value]) => value === selectedMode) ? selectedMode : "normal";
  const movingToIdea = itemTrack.value === "idea" && editingItem.track_type !== "idea";
  const warning = document.getElementById("edit-item-idea-warning");
  warning.hidden = !movingToIdea;
  removePendingSlots.disabled = !movingToIdea;
  removePendingSlots.required = movingToIdea && Boolean(editingItem.has_pending_slots);
  if (!movingToIdea) removePendingSlots.checked = false;
}

itemTrack.addEventListener("change", () => {
  const preferred = itemTrack.value === editingItem.track_type ? editingItem.sub_mode : itemSubMode.value;
  updateEditItemTrack(preferred);
});

window.openEditItem = (id, trackOverride = null) => {
  editingItem = state.itemsById[id];
  if (!editingItem) return;
  editItemForm.reset();
  editItemError.hidden = true;
  document.getElementById("edit-item-heading").textContent = editingItem.track_type === "idea" ? "编辑 Idea" : "编辑任务";
  editTextFields.forEach((key) => {
    editItemForm.elements.namedItem(key).value = editingItem[key] ?? "";
  });
  itemTrack.value = trackOverride || editingItem.track_type;
  updateEditItemTrack(editingItem.sub_mode);
  editItemDialog.showModal();
};

editItemForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const item = editingItem;
  const submit = event.submitter;
  if (!item || submit.disabled) return;
  const fields = new FormData(editItemForm);
  const updates = {};
  for (const key of [...editTextFields, "track_type", "sub_mode"]) {
    const input = fields.get(key).trim();
    let value = input;
    if (key === "estimated_hours" || key === "max_budget_hours") value = input ? Number(input) : null;
    if (key === "deadline") value = input || null;
    if (key === "domain") value = input || "未分类";
    if (value !== item[key]) updates[key] = value;
  }
  if (!Object.keys(updates).length) {
    editItemDialog.close();
    return;
  }
  submit.disabled = true;
  editItemError.hidden = true;
  try {
    const { item: saved } = await api(`/api/items/${item.id}/update`, {
      method: "POST",
      body: JSON.stringify({ ...updates, remove_pending_slots: removePendingSlots.checked }),
    });
    state.itemsById[item.id] = saved;
    if (state.backlogFilter !== "all" && saved.track_type !== item.track_type) state.backlogFilter = saved.track_type;
    state.horizonDays = [];
    editItemDialog.close();
    await render();
  } catch (error) {
    editItemError.textContent = error.message;
    editItemError.hidden = false;
    if (itemTrack.value === "idea" && !removePendingSlots.checked) removePendingSlots.required = true;
  } finally {
    submit.disabled = false;
  }
});

const deleteItemDialog = document.getElementById("delete-item-dialog");
let itemToDelete = null;
document.getElementById("btn-delete-edited-item").addEventListener("click", () => {
  itemToDelete = editingItem;
  if (!itemToDelete || !editItemDialog.open) return;
  document.getElementById("delete-item-title").textContent = itemToDelete.title;
  deleteItemDialog.showModal();
});

document.getElementById("delete-item-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const item = itemToDelete;
  const submit = event.submitter;
  if (!item || submit.disabled) return;
  submit.disabled = true;
  try {
    await api(`/api/items/${item.id}/delete`, { method: "POST", body: "{}" });
    delete state.itemsById[item.id];
    state.horizonDays = [];
    deleteItemDialog.close();
    editItemDialog.close();
    await render();
  } catch (err) {
    alert(err.message);
  } finally {
    submit.disabled = false;
  }
});

window.promoteIdea = async (itemId) => {
  await api(`/api/items/${itemId}/update`, {
    method: "POST",
    body: JSON.stringify({ track_type: "long_term" }),
  });
  render();
};

window.reclassify = async (itemId, trackType) => {
  await api(`/api/items/${itemId}/update`, {
    method: "POST",
    body: JSON.stringify({ track_type: trackType }),
  });
  render();
};

window.generateReview = async (cycleId) => {
  await api("/api/ai/review", {
    method: "POST",
    body: JSON.stringify({ cycle_id: cycleId }),
  });
  switchTab("today");
};

initMascot();
api("/api/settings").then(({ personal }) => {
  applyLayout(personal.layout);
  applySavedBackground(personal);
}).catch(() => {}).finally(() => { layoutButton.disabled = false; });
render();
setInterval(refreshNoteDeadlineLabels, 10000);
