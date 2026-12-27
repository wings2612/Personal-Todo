"""Shared profile for the scheduling and English practice workflows."""

import base64
import binascii


PROFILE_LIMIT = 12000
IMAGE_LIMIT = 8 * 1024 * 1024
FITS = {"cover", "contain", "fill", "repeat"}


def personal_settings(conn):
    row = conn.execute(
        """
        SELECT p.profile_mode, COALESCE(p.manual_profile, s.english_profile) AS manual_profile,
               p.markdown_profile, p.background_data IS NOT NULL AS has_background,
               p.background_opacity, p.background_fit, p.layout
        FROM personal_settings p JOIN planner_settings s ON p.id = s.id WHERE p.id = 1
        """
    ).fetchone()
    return {**dict(row), "has_background": bool(row["has_background"])}


def active_profile(conn):
    settings = personal_settings(conn)
    return settings["markdown_profile" if settings["profile_mode"] == "markdown" else "manual_profile"]


def _decode_background(value):
    if value is None:
        return None, None
    if not isinstance(value, str) or len(value) > (IMAGE_LIMIT * 4 // 3 + 128):
        raise ValueError("背景图片最大为 8 MB")
    header, separator, body = value.partition(",")
    try:
        raw = base64.b64decode(body, validate=True)
    except (ValueError, binascii.Error):
        raise ValueError("无法读取背景图片") from None
    if not separator or not raw or len(raw) > IMAGE_LIMIT:
        raise ValueError("请选择 8 MB 以内的图片")
    images = {
        "data:image/png;base64": ("image/png", raw.startswith(b"\x89PNG\r\n\x1a\n")),
        "data:image/jpeg;base64": ("image/jpeg", raw.startswith(b"\xff\xd8\xff")),
        "data:image/webp;base64": ("image/webp", raw.startswith(b"RIFF") and raw[8:12] == b"WEBP"),
        "data:image/gif;base64": ("image/gif", raw[:6] in (b"GIF87a", b"GIF89a")),
    }
    mime, valid = images.get(header, (None, False))
    if not valid:
        raise ValueError("背景图片须为 PNG、JPEG、WebP 或 GIF")
    return mime, raw


def save_personal_settings(conn, payload):
    if payload is None:
        return
    if not isinstance(payload, dict):
        raise ValueError("画像或背景设置格式不正确")
    updates = {}
    if "layout" in payload:
        layout = payload["layout"]
        if layout not in ("classic", "desktop"):
            raise ValueError("请选择经典版或桌面版布局")
        updates["layout"] = layout
    for key in ("manual_profile", "markdown_profile"):
        if key in payload:
            value = payload[key]
            if not isinstance(value, str) or "\0" in value or len(value) > PROFILE_LIMIT:
                raise ValueError("画像和偏好最多可保存 12000 字")
            updates[key] = value.strip().lstrip("\ufeff")
    if "profile_mode" in payload:
        mode = payload["profile_mode"]
        if mode not in ("manual", "markdown"):
            raise ValueError("请选择原版或导入 Markdown")
        settings = personal_settings(conn)
        if mode == "markdown" and not updates.get("markdown_profile", settings["markdown_profile"]):
            raise ValueError("请先导入非空的 Markdown 文件")
        updates["profile_mode"] = mode
    if "background_fit" in payload:
        fit = payload["background_fit"]
        if not isinstance(fit, str) or fit not in FITS:
            raise ValueError("请选择有效的背景适应方式")
        updates["background_fit"] = fit
    if "background_opacity" in payload:
        opacity = payload["background_opacity"]
        if type(opacity) is not int or not 0 <= opacity <= 100:
            raise ValueError("背景不透明度须在 0 到 100 之间")
        updates["background_opacity"] = opacity
    if "background_image" in payload:
        updates["background_mime"], updates["background_data"] = _decode_background(payload["background_image"])
    if updates:
        assignments = ", ".join(f"{key} = ?" for key in updates)
        conn.execute(f"UPDATE personal_settings SET {assignments} WHERE id = 1", tuple(updates.values()))


def background_image(conn):
    row = conn.execute("SELECT background_mime, background_data FROM personal_settings WHERE id = 1").fetchone()
    return row["background_mime"], row["background_data"]
