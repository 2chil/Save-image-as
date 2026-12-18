#!/usr/bin/env python3
"""Add Google Consent Mode v2 (default denied) + the consent banner script
to every HTML page of the site (idempotent).

- Replaces the plain GA4 snippet added by add-ga4.py with one that queues
  gtag('consent', 'default', ... denied ...) before gtag('config', ...),
  and restores a saved "granted" choice from localStorage (key: sia_consent)
  before the config call so returning visitors are tracked as consented.
- Loads assets/consent.js (defer) right after assets/app.js to draw the
  banner and handle Accept / Decline.
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MEASUREMENT_ID = "G-7TZZZEMGG4"

OLD_SNIPPET = """<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id={mid}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){{dataLayer.push(arguments);}}
  gtag('js', new Date());
  gtag('config', '{mid}');
</script>
""".format(mid=MEASUREMENT_ID)

NEW_SNIPPET = """<!-- Google Consent Mode v2 + Google tag (gtag.js) -->
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){{dataLayer.push(arguments);}}
  gtag('consent', 'default', {{
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    wait_for_update: 500
  }});
  try {{
    if (localStorage.getItem('sia_consent') === 'granted') {{
      gtag('consent', 'update', {{ analytics_storage: 'granted' }});
    }}
  }} catch (e) {{}}
  gtag('js', new Date());
  gtag('config', '{mid}');
</script>
<script async src="https://www.googletagmanager.com/gtag/js?id={mid}"></script>
""".format(mid=MEASUREMENT_ID)

APP_SCRIPT = '<script src="assets/app.js" defer></script>'
CONSENT_SCRIPT = '<script src="assets/consent.js" defer></script>'

changed, skipped = [], []
for path in sorted(ROOT.glob("*.html")):
    text = path.read_text(encoding="utf-8")
    if "<head>" not in text or MEASUREMENT_ID not in text:
        skipped.append(path.name)
        continue
    original = text
    if "gtag('consent', 'default'" not in text:
        if OLD_SNIPPET not in text:
            skipped.append(path.name + " (no matching GA snippet)")
            continue
        text = text.replace(OLD_SNIPPET, NEW_SNIPPET, 1)
    if CONSENT_SCRIPT not in text:
        if APP_SCRIPT not in text:
            skipped.append(path.name + " (no app.js tag)")
            continue
        text = text.replace(APP_SCRIPT, APP_SCRIPT + "\n" + CONSENT_SCRIPT, 1)
    if text != original:
        path.write_text(text, encoding="utf-8")
        changed.append(path.name)
    else:
        skipped.append(path.name)

print("changed:", len(changed))
for name in changed:
    print("  +", name)
print("skipped:", len(skipped))
for name in skipped:
    print("  -", name)
sys.exit(0)
