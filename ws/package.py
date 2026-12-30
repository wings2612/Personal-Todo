"""Build an allow-listed offline UI from the unchanged v1.1.1 sources."""
import re
import shutil
import sys
from pathlib import Path

platform, destination = sys.argv[1:]
assert platform in ('android', 'macos', 'windows')
mobile = platform == 'android'
here = Path(__file__).resolve().parent
src = here.parent / 'frontend'
out = Path(destination)
(out / 'assets').mkdir(parents=True, exist_ok=True)
if mobile and any((out / 'assets').glob('*mascot*')):
    raise RuntimeError("Unexpected desktop assets in Android output. Run clean.")

def section(text, start, end, replacement):
    a = text.index(start)
    b = text.index(end, a)
    return text[:a] + replacement + '\n' + text[b:]


def read(name):
    return (src / name).read_text(encoding='utf-8')


def write(name, data):
    (out / name).write_text(data.replace('/assets/', 'assets/'), encoding='utf-8')


html = read('index.html').replace('Personal Todo', 'Ws To-Do')
html = html.replace('<meta charset="utf-8" />', """<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'">""")
html = html.replace('src="/', 'src="').replace('href="/', 'href="')
html = html.replace('<script src="todo.js">','<script src="local.js"></script><script src="todo.js">')
js = section(read('todo.js'), 'async function request(', 'async function save(', '')
js = section(js, '  main.style.setProperty(\n    "--image"', '  main.style.setProperty(\n    "--opacity"', '')
js = section(js, 'function rotate() {', 'function render(', '''function rotate() {
  applyWallpaper();
  showAvatar();
}''')
js = js.replace('＋ AI','＋ 离线').replace('✦ AI 调整','✦ 离线调整')
html = html.replace('✦ AI 调整','✦ 离线调整')
js = js.replace('    avatarSettings() +','    avatarSettings() + appearanceSettings() +')
js = js.replace('    setInterval(tick, 5000);', '''    setInterval(() => { if (!document.hidden) tick(); }, 15000);
    window.wsResume = () => { stamp = -1; tick(); };''')
js = js.replace('crypto.randomUUID()', 'localId()')
avatar = section(read('avatar.js'), 'function avatarURL()', 'function showAvatar()', 'function avatarURL(){ return avatarData; }')
css = read('todo.css') + '\n' + (here / 'appearance.css').read_text()
schedule = read('schedule.js')
local = (here/'local.js').read_text()
if mobile or platform == 'windows':
    from android_blank import blank_workspace
    schedule, js, local = blank_workspace(schedule, js, local, mobile=mobile)
    setup = (here/'configure_day.js').read_text(encoding='utf-8')
if mobile:
    html = re.sub('<link rel="icon"[^>]+>', '', html)
    html = html.replace('<body>', '<body class="phone">')
    html = section(html,'<div class="brand">','<button class="nav"', '')
    html = section(html,'<button id="menu"', '<h2>', '<button id="menu" aria-label="侧边栏">☰</button>')
    html = html.replace('<aside>', '<aside><div class="brand"><button class="portrait" data-page="4" aria-label="头像设置"><img alt=""></button>Ws To-Do</div>')
    html = html.replace('<button class="nav" data-page="4"', '<button class="nav" data-page="5"><span>▤</span>任务池</button><button class="nav" data-page="4"')
    js = js[js.index('const $ ='):]
    js = js.replace('      (isFixed(slot, d)', '      alertField(d,a) + (isFixed(slot, d)')
    js = js.replace('        if (\n          start === a', '        updateAlert(n,d,a,start,f);\n        if (\n          start === a')
    js = js.replace('delete n.plans[focusDay];','delete n.plans[focusDay]; n.alerts=n.alerts?.filter(k=>!k.startsWith(focusDay+"/"));')
    js = js.replace('scroll.scrollLeft = column.offsetLeft - 100;', 'scroll.scrollLeft = column.offsetLeft - 50;')

    js = js.replace('导入轮换文件夹','选择轮换图片').replace('webkitdirectory multiple','accept="image/*" multiple')
    js = js.replace('  if (el.id === "auto") save((n) => (n.auto = el.checked));','')
    js = js.replace('  if (el.id === "upload-avatar" && el.files.length) {\n    editAvatar(el.files[0]);','  if (el.id === "upload-avatar" && el.files.length) {\n    staticAvatar(el.files[0]);')
    avatar = section(avatar, 'function showAvatar()', 'async function editAvatar(', (here / 'mobile.js').read_text() + '\n' + setup)
    avatar = avatar.replace(', "image/gif"', '').replace('、GIF','')
    css += '\n' + (here / 'phone.css').read_text()
else:
    from mac_tasks import mac_tasks
    html, js, css = mac_tasks(html, js, css)
    if platform == 'windows':
        avatar += '\n' + setup
        css += """
.column,.axis{height:var(--day-height)}
.hero .arrange{display:block;font-size:15px;margin-top:14px}
#preview{color:var(--blue)}
"""
        js = js.replace("edit(d, +t, id);", """edit(d, +t, id,
      +t + Math.floor((e.clientY-blank.getBoundingClientRect().top)/1.8));""")
    for name in ('mascot.gif','mascot.png','mascots'):
        origin = src/'assets'/name
        if origin.is_dir():
            shutil.copytree(origin,out/'assets'/name,dirs_exist_ok=True)
        else:
            shutil.copyfile(origin,out/'assets'/name)

# Use the same file format and merge logic on all packaged clients.
js = js.replace('    avatarSettings() +', '    transferSettings() + avatarSettings() +')
js += '\n' + (here/'transfer.js').read_text(encoding='utf-8')
shutil.copyfile(src/'assets/mountains.svg',out/'assets/mountains.svg')
(out/'schedule.js').write_text(schedule)
write('index.html', html)
write('avatar.js',avatar)
write('todo.js',js)
write('todo.css',css)
if platform == 'windows':
    bridge = (here.parent / 'windows' / 'bridge.js').read_text(encoding='utf-8')
    local = bridge + '\n' + local
(out/'local.js').write_text(local, encoding='utf-8')
