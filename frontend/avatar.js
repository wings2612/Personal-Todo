// All positions are fractions of the crop diameter, independent of display size.
function avatarStyle(crop) {
  const { ratio, zoom, x, y } = crop;
  const w = Math.max(1, ratio) * zoom;
  const h = Math.max(1, 1 / ratio) * zoom;
  return {
    width: w * 100 + "%",
    height: h * 100 + "%",
    left: ((1 - w) / 2 + x) * 100 + "%",
    top: ((1 - h) / 2 + y) * 100 + "%",
  };
}

function avatarURL() {
  return "/api/todo/avatar?v=" + state.avatarCrop.version;
}

function showAvatar() {
  const custom = state.customAvatar && state.avatarCrop;
  const offset = state.auto ? Math.floor(Date.now() / MASCOT_INTERVAL_MS) : 0;
  const src = custom
    ? avatarURL()
    : MASCOT_GIFS[((state.avatarIndex || 0) + offset) % MASCOT_GIFS.length];
  for (const img of document.querySelectorAll(".portrait img")) {
    if (img.getAttribute("src") !== src) img.src = src;
    img.removeAttribute("style");
    if (custom) Object.assign(img.style, avatarStyle(custom));
  }
  $("#avatar").title = custom ? "编辑头像" : "切换动态表情";
}

function avatarSettings() {
  const custom = !!(state.customAvatar && state.avatarCrop);
  return `<h3>头像</h3>
    <div class="avatar-settings">
      <button class="portrait" data-edit-avatar title="${custom ? "编辑头像" : "切换动态表情"}"><img alt="当前头像"></button>
      <div><div class="avatar-mode">
        <button data-avatar-mode="default" aria-pressed="${!custom}">动态表情</button>
        <button data-avatar-mode="custom" aria-pressed="${custom}">自定义头像</button>
      </div>
      ${
        custom
          ? "<button data-crop>重新裁切</button><button data-upload>更换图片</button>"
          : '<label>每 10 分钟自动切换<input id="auto" type="checkbox" ' +
            (state.auto ? "checked" : "") +
            "></label>"
      }
      </div>
    </div>
    <input type="file" hidden id="upload-avatar" accept="image/jpeg,image/png,image/gif,image/webp">
    <p>${custom ? "支持 JPG、PNG、GIF 和 WebP，最大 20 MB。" : "点击头像即可切换表情。"}</p>`;
}

function avatarClick(btn) {
  const a = btn.dataset;
  if (btn.id === "avatar" || "editAvatar" in a) {
    if (state.customAvatar) {
      document.body.classList.remove("toggle");
      editAvatar();
    } else
      save(
        (n) =>
          (n.avatarIndex = ((n.avatarIndex || 0) + 1) % MASCOT_GIFS.length),
      );
  }
  if ("upload" in a) $("#upload-avatar").click();
  if ("crop" in a) editAvatar();
  if (a.avatarMode) {
    const custom = a.avatarMode === "custom";
    if (custom && !state.avatarCrop) $("#upload-avatar").click();
    else if (custom !== !!state.customAvatar)
      save((n) => (n.customAvatar = custom));
  }
}

async function editAvatar(file) {
  if (file && file.size > 20 * 1024 * 1024)
    return notify("头像文件不能超过 20 MB");
  if (
    file &&
    !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type)
  )
    return notify("请选择 JPG、PNG、GIF 或 WebP 图片");
  const image = new Image();
  image.draggable = false;
  image.alt = "头像预览";
  try {
    image.src = file
      ? await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        })
      : avatarURL();
    await image.decode();
  } catch {
    return notify("图片无法读取，请换一张图片");
  }
  if (dialog.open) return;
  const crop = file
    ? {
        ratio: image.naturalWidth / image.naturalHeight,
        zoom: 1,
        x: 0,
        y: 0,
        version: revision + 1,
      }
    : { ...state.avatarCrop };
  popup(
    "裁切头像",
    `<div class="crop-frame" tabindex="0" aria-label="拖动图片或使用方向键调整位置"></div>
    <small>拖动图片调整位置，圆形区域为最终头像。</small>
    <label>缩放<input id="zoom" type="range" min="1" max="5" step="0.01" value="${crop.zoom}"></label>
    <button type="button" id="center-avatar">重置</button>`,
    () =>
      save(
        (n) => {
          n.avatarCrop = crop;
          n.customAvatar = true;
        },
        undefined,
        false,
        file ? image.src : undefined,
      ),
  );
  const frame = $(".crop-frame"),
    zoom = $("#zoom");
  frame.append(image);
  function draw() {
    crop.zoom = Number(zoom.value);
    const clamp = (v, bound) => Math.max(-bound, Math.min(v, bound));
    crop.x = clamp(crop.x, (Math.max(1, crop.ratio) * crop.zoom - 1) / 2);
    crop.y = clamp(crop.y, (Math.max(1, 1 / crop.ratio) * crop.zoom - 1) / 2);
    Object.assign(image.style, avatarStyle(crop));
  }
  let drag;
  frame.onpointerdown = (e) => {
    frame.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, left: crop.x, top: crop.y };
  };
  frame.onpointermove = (e) => {
    if (!drag || !frame.hasPointerCapture(e.pointerId)) return;
    crop.x = drag.left + (e.clientX - drag.x) / frame.clientWidth;
    crop.y = drag.top + (e.clientY - drag.y) / frame.clientWidth;
    draw();
  };
  frame.onlostpointercapture = () => (drag = null);
  frame.onkeydown = (e) => {
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    crop.x += 0.02 * ((e.key === "ArrowRight") - (e.key === "ArrowLeft"));
    crop.y += 0.02 * ((e.key === "ArrowDown") - (e.key === "ArrowUp"));
    draw();
  };
  zoom.oninput = draw;
  $("#center-avatar").onclick = () => {
    zoom.value = 1;
    crop.x = crop.y = 0;
    draw();
  };
  draw();
}
