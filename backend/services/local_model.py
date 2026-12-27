import http.client
import json


MODEL = "qwen2.5:1.5b"


def generate_json(instructions, data, schema, *, max_tokens=620, timeout=40, context_size=None):
    """Ask the installed model over loopback without following redirects."""
    conn = http.client.HTTPConnection("127.0.0.1", 11434, timeout=timeout)
    try:
        options = {"temperature": 0.2, "num_predict": max_tokens}
        if context_size:
            options["num_ctx"] = context_size
        body = json.dumps({
            "model": MODEL,
            "messages": [
                {"role": "system", "content": instructions},
                {"role": "user", "content": json.dumps(data, ensure_ascii=False)},
            ],
            "format": schema, "stream": False,
            "options": options,
        }, ensure_ascii=False).encode()
        conn.request("POST", "/api/chat", body=body, headers={"Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status == 200:
            return json.loads(json.load(response)["message"]["content"])
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        return None
    finally:
        conn.close()
