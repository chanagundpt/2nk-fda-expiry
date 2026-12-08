"""เพิ่มเลขเวอร์ชันทุกครั้งที่แก้หน้าเว็บ:  python3 bump.py 1.1.1 "สิ่งที่เปลี่ยน" ["สิ่งที่เปลี่ยน 2" ...]
- เปลี่ยน ?v=... ทุกไฟล์ รวมรูปใน css (เบราว์เซอร์จะไม่ใช้ไฟล์เก่าในแคช), VERSION + BUILT ใน js/util.js
- เขียน version.json (หน้าเว็บที่เปิดค้างอยู่ใช้ไฟล์นี้ตรวจว่ามีเวอร์ชันใหม่ แล้วขึ้นป๊อปอัปให้อัปเดต)"""
import json, re, sys, glob
from datetime import datetime, timezone
ver, notes = sys.argv[1], sys.argv[2:]
now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
for p in ["index.html", *glob.glob("js/*.js"), *glob.glob("css/*.css")]:
    s = open(p, encoding="utf-8").read()
    s = re.sub(r"\?v=\d+\.\d+\.\d+", "?v=" + ver, s)
    if p.endswith("util.js"):
        s = re.sub(r"VERSION = '[^']*'", f"VERSION = '{ver}'", s)
        s = re.sub(r"BUILT = '[^']*'", f"BUILT = '{now}'", s)
    open(p, "w", encoding="utf-8").write(s)
json.dump({"version": ver, "updated": now, "notes": notes}, open("version.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(ver, now)
