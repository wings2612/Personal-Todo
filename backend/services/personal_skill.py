import base64
import binascii


AVATAR_LIMIT = 20 * 1024 * 1024
IMAGE_LIMIT = 8 * 1024 * 1024
FITS = {"cover", "contain", "fill", "repeat"}


def personal_settings(conn):
    row = conn.execute("""
        SELECT background_data IS NOT NULL AS has_background,
               background_opacity, background_fit FROM personal_settings WHERE id=1
    """).fetchone()
    return {**dict(row), "has_background": bool(row["has_background"])}


def decode_image(value, limit=IMAGE_LIMIT):
    if value is None:
        return None, None
    if not isinstance(value, str) or len(value) > (limit * 4 // 3 + 128):
        raise ValueError(f"图片最大为 {limit // 1048576} MB")
    header, separator, body = value.partition(",")
    try:
        raw = base64.b64decode(body, validate=True)
    except (ValueError, binascii.Error):
        raise ValueError("无法读取图片") from None
    if not separator or not raw or len(raw) > limit:
        raise ValueError(f"请选择 {limit // 1048576} MB 以内的图片")
    images = {
        "data:image/png;base64": ("image/png", raw.startswith(b"\x89PNG\r\n\x1a\n")),
        "data:image/jpeg;base64": ("image/jpeg", raw.startswith(b"\xff\xd8\xff")),
        "data:image/webp;base64": ("image/webp", raw.startswith(b"RIFF") and raw[8:12] == b"WEBP"),
        "data:image/gif;base64": ("image/gif", raw[:6] in (b"GIF87a", b"GIF89a")),
    }
    mime, valid = images.get(header, (None, False))
    if not valid:
        raise ValueError("图片须为 PNG、JPEG、WebP 或 GIF")
    return mime, raw


def save_personal_settings(conn, payload):
    updates = {}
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
        updates["background_mime"], updates["background_data"] = decode_image(payload["background_image"])
    if updates:
        assignments = ", ".join(f"{key} = ?" for key in updates)
        conn.execute(f"UPDATE personal_settings SET {assignments} WHERE id = 1", tuple(updates.values()))


def background_image(conn):
    row = conn.execute("SELECT background_mime, background_data FROM personal_settings WHERE id = 1").fetchone()
    return row["background_mime"], row["background_data"]
