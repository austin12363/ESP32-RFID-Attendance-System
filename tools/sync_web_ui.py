"""
Utility script for Codex to extract or sync web assets (HTML/CSS/JS)
from and to ESP32_RFID_Attendance.ino.
"""
import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INO_PATH = os.path.join(BASE_DIR, "ESP32_RFID_Attendance", "ESP32_RFID_Attendance.ino")
WEB_DIR = os.path.join(BASE_DIR, "web_ui")
HTML_PATH = os.path.join(WEB_DIR, "index.html")
JS_PATH = os.path.join(WEB_DIR, "app.js")

RAW_START = 'const char INDEX_HTML[] PROGMEM = R"rawliteral('
RAW_END = ')rawliteral";'

def extract():
    print(f"Reading INO from {INO_PATH}...")
    with open(INO_PATH, "r", encoding="utf-8", errors="ignore") as f:
        text = f.read()

    s = text.find(RAW_START)
    if s == -1:
        # fallback search
        tag = 'R"rawliteral('
        s = text.find(tag)
        if s != -1:
            s += len(tag)
        else:
            print("ERROR: rawliteral start marker not found in INO file!")
            return False
    else:
        s += len(RAW_START)

    e = text.find(RAW_END, s)
    if e == -1:
        print("ERROR: rawliteral end marker not found in INO file!")
        return False

    html = text[s:e]
    os.makedirs(WEB_DIR, exist_ok=True)
    with open(HTML_PATH, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"Successfully extracted {HTML_PATH} ({len(html)} bytes)")

    # Extract script
    js_tag_open = "<script>"
    js_tag_close = "</script>"
    js_s = html.find(js_tag_open)
    js_e = html.find(js_tag_close, js_s)
    if js_s != -1 and js_e != -1:
        js = html[js_s + len(js_tag_open):js_e].strip()
        with open(JS_PATH, "w", encoding="utf-8") as f:
            f.write(js)
        print(f"Successfully extracted {JS_PATH} ({len(js)} bytes, {len(js.splitlines())} lines)")
    return True

def inject():
    """
    Injects updated index.html back into ESP32_RFID_Attendance.ino
    """
    if not os.path.exists(HTML_PATH):
        print(f"ERROR: {HTML_PATH} does not exist!")
        return False

    with open(HTML_PATH, "r", encoding="utf-8") as f:
        new_html = f.read()

    with open(INO_PATH, "r", encoding="utf-8", errors="ignore") as f:
        text = f.read()

    s = text.find(RAW_START)
    if s == -1:
        tag = 'R"rawliteral('
        s = text.find(tag)
        if s != -1:
            s += len(tag)
        else:
            print("ERROR: rawliteral start marker not found in INO file!")
            return False
    else:
        s += len(RAW_START)

    e = text.find(RAW_END, s)
    if e == -1:
        print("ERROR: rawliteral end marker not found in INO file!")
        return False

    updated_text = text[:s] + new_html + text[e:]
    with open(INO_PATH, "w", encoding="utf-8") as f:
        f.write(updated_text)

    print(f"Successfully injected updated HTML into {INO_PATH}")
    return True

if __name__ == "__main__":
    mode = "extract"
    if len(sys.argv) > 1:
        mode = sys.argv[1].lower()

    if mode == "inject":
        inject()
    else:
        extract()
