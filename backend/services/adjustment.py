"""Interpret one time range. Changes are checked against the visible local day before saving."""
import re
from backend.services.local_model import generate_json


def parse(text):
    text = re.sub(r"\s+", "", text)
    if not text:
        raise ValueError("请输入调整内容")
    simplified = text.translate(str.maketrans("一二两三四五六七八九", "1223456789"))
    match = re.fullmatch(
        r"(今天|明天)?(下午|晚上)?(\d{1,2})(?:点|:00)?(?:到|至|-)(\d{1,2})(?:点|:00)?"
        r"(外出|出门|开会|休息|留空)(?:[，,]?(晚训保留|保留晚训|晚上正常训练))?[。]?", simplified)
    if match:
        day, period, a, b, title, training = match.groups()

        def minute(number):
            hour = int(number)
            return (hour + 12 if period and hour < 12 else hour) * 60

        result = dict(start=minute(a), end=minute(b), title="" if title == "留空" else title,
                      tomorrow=day == "明天", training=bool(training))
    else:
        properties = {k: {"type": t} for k, t in (
            ("start", "integer"), ("end", "integer"), ("title", "string"),
            ("tomorrow", "boolean"), ("training", "boolean"))}
        result = generate_json(
            "提取今天或明天单个明确日程。start,end 是午夜起的分钟，title 为简短活动名，"
            "留空用空字符串。tomorrow表示明天，training表示明确保留晚训。"
            "日期不支持、信息不明确或有多项时返回start=-1。", {"text": text},
            {"type": "object", "properties": properties, "required": list(properties)}, timeout=12)
        if not isinstance(result, dict):
            raise ValueError("本地模型未配置或暂不可用，请在日历中手动调整")
    if (type(result.get("start")) is not int or type(result.get("end")) is not int
            or not 540 <= result["start"] < result["end"] <= 1470
            or not isinstance(result.get("title"), str)
            or any(type(result.get(k)) is not bool for k in ("tomorrow", "training"))):
        raise ValueError("请明确今天或明天的起止时间和安排")
    return result
