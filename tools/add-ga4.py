#!/usr/bin/env python3
"""Insert the GA4 Google tag into every HTML page of the site (idempotent)."""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
MEASUREMENT_ID = "G-7TZZZEMGG4"
MARKER = "googletagmanager.com/gtag/js?id=" + MEASUREMENT_ID

SNIPPET = """<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id={mid}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){{dataLayer.push(arguments);}}
  gtag('js', new Date());
  gtag('config', '{mid}');
</script>
""".format(mid=MEASUREMENT_ID)

changed = []
skipped = []
for path in sorted(ROOT.glob("*.html")):
    text = path.read_text(encoding="utf-8")
    if MARKER in text:
        skipped.append(path.name)
        continue
    if "<head>" not in text:
        skipped.append(path.name + " (no <head>)")
        continue
    text = text.replace("<head>", "<head>\n" + SNIPPET, 1)
    path.write_text(text, encoding="utf-8")
    changed.append(path.name)

print("changed:", len(changed))
for n in changed:
    print("  +", n)
print("skipped:", len(skipped))
for n in skipped:
    print("  -", n)
