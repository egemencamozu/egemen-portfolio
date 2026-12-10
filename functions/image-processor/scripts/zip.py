"""Zips a folder the same way every time: sorted paths, fixed timestamps,
fixed permissions and no npm bookkeeping files. Usage: zip.py <folder> <zip>"""
import os
import re
import sys
import zipfile

src, out = sys.argv[1], sys.argv[2]
SKIP = {"package-lock.json", "node_modules/.package-lock.json"}
NATIVE = re.compile(r"\.(node|so(\.\d+)*)$")  # shared libraries keep the execute bit

files = []
for root, dirs, names in os.walk(src):
    dirs.sort()
    for name in names:
        path = os.path.join(root, name)
        rel = os.path.relpath(path, src).replace(os.sep, "/")
        if rel not in SKIP:
            files.append((rel, path))

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for rel, path in sorted(files):
        info = zipfile.ZipInfo(rel, date_time=(1980, 1, 1, 0, 0, 0))
        info.create_system = 3  # Unix, so the permission bits below are honoured
        info.external_attr = (0o100755 if NATIVE.search(rel) else 0o100644) << 16
        info.compress_type = zipfile.ZIP_DEFLATED
        with open(path, "rb") as f:
            z.writestr(info, f.read(), compresslevel=9)
