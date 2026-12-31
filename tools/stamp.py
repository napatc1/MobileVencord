# Run before publishing a Kettu plugin: python3 tools/stamp.py plugins/ping-box
# Kettu only downloads new code when the manifest's hash changes.
import hashlib, json, os, re, sys
for d in sys.argv[1:]:
    code = open(os.path.join(d, "index.js"), "rb").read()
    h = hashlib.sha256(code).hexdigest()
    path = os.path.join(d, "manifest.json")
    m = json.load(open(path))
    v = re.search(rb'const VERSION = "([^"]+)"', code)
    m["hash"] = h
    m["main"] = "index.js?v=" + h[:12]
    if v:
        m["version"] = v.group(1).decode()
    json.dump(m, open(path, "w"), indent=2)
    print(d, m["version"], h[:12])
