#!/usr/bin/env python3
"""Add the Save Image As Pro ($9 one-time) funnel to every page (idempotent).

What it adds / updates:
  * .ext-bar (all 23 pages): a small "Pro — $9" link that jumps to the
    Free vs Pro comparison (#pro). On about/privacy it points to index.html#pro.
    The existing "Add to Chrome" pill gets data-placement="ext_bar".
  * .ext-block CTA: data-placement="ext_block" (for GA4 attribution).
  * <section class="pro-block" id="pro"> on the 21 pages that have a converter
    (index + 20 tool pages), right after the extension block:
      - two-column comparison table: Free vs Pro ($9 one-time)
      - "Get Pro — $9" button to https://2chil.gumroad.com/l/save-image-as-pro
      - secondary "Add to Chrome — free" button
  * index.html: new FAQ "What is Save Image As Pro?" in the visible FAQ and in
    the FAQPage JSON-LD (a link to the comparison and a Get Pro link).
  * about.html: link the $9 Pro mention to Gumroad.
  * privacy.html: name Gumroad as a destination of outbound links and mention
    that Pro / extension link clicks are counted as anonymous interaction events.

Every link that should jump to the comparison carries data-pro-gate; every link
to the Gumroad checkout carries data-pro-upgrade. assets/app.js reads those
attributes and sends the GA4 events pro_gate_click / pro_upgrade_click, and
tracks pro_block_view when the section scrolls into view.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
GUMROAD_URL = "https://2chil.gumroad.com/l/save-image-as-pro"

OLD_EXT_BAR_CTA = (
    '<a class="ext-cta" data-ext-cta href="#" rel="noopener">'
    '<span data-ext-label>Coming to the Chrome Web Store</span></a>'
)
OLD_EXT_BLOCK_CTA = (
    '<a class="btn btn--primary ext-cta" data-ext-cta href="#" rel="noopener">'
    '<span data-ext-label>Coming to the Chrome Web Store</span></a>'
)

PRO_BLOCK = """    <section class="pro-block" id="pro" aria-labelledby="pro-title">
      <div class="pro-head">
        <div class="pro-intro">
          <span class="pro-kicker">Save Image As Pro · $9 one-time</span>
          <h2 id="pro-title">Free vs Pro</h2>
          <p>The web converter on this page stays free, with no Pro tier and no daily cap. Pro is an optional lifetime licence for the Chrome extension: it removes the extension's 10-image-per-ZIP cap and lets you type any maximum width from 32 to 8000 px. Everything that is free in the extension stays free.</p>
        </div>
        <div class="pro-actions">
          <a class="btn btn--pro" data-pro-upgrade data-placement="pro_block" href="https://2chil.gumroad.com/l/save-image-as-pro" target="_blank" rel="noopener">Get Pro — $9</a>
          <a class="btn btn--ghost ext-cta" data-ext-cta data-placement="pro_block" href="https://chromewebstore.google.com/detail/save-image-as-%E2%80%94-image-con/lhndcjpmpnnkinfakagdniilcefkmkec" target="_blank" rel="noopener"><span data-ext-label>Add to Chrome — free</span></a>
        </div>
      </div>
      <div class="table-wrap pro-table-wrap">
        <table class="pro-table">
          <caption>Save Image As Chrome extension — what the free plan includes and what Pro adds.</caption>
          <thead>
            <tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">Pro — $9 once</th></tr>
          </thead>
          <tbody>
            <tr><th scope="row">Right-click single-image conversion</th><td>Unlimited, all four formats</td><td>Same — stays free</td></tr>
            <tr><th scope="row">Page scan → one ZIP download</th><td>Up to 10 images per ZIP</td><td><strong>Unlimited images per ZIP</strong></td></tr>
            <tr><th scope="row">Maximum width resize</th><td>6 presets: Original, 800, 1080, 1280, 1920, 2000 px</td><td><strong>Any width you type, 32–8000 px</strong></td></tr>
            <tr><th scope="row">Where conversion runs</th><td>On your device — no upload</td><td>Same — no upload</td></tr>
            <tr><th scope="row">Price</th><td>Free forever</td><td><strong>$9 one time</strong> · no subscription</td></tr>
          </tbody>
        </table>
      </div>
      <p class="pro-note">Checkout is handled by Gumroad. You get a licence key to paste into the extension popup — there is no account or card field inside the extension, and images are never uploaded. <a href="privacy.html">Privacy policy</a></p>
    </section>
"""

INDEX_FAQ_HTML = """      <details>
        <summary>What is Save Image As Pro?</summary>
        <div class="faq-a"><p>Pro is an optional $9 one-time licence for the Chrome extension — not a subscription. It removes the free plan's 10-image-per-ZIP limit and lets you type any maximum width from 32 to 8000 px. Everything free stays free, and the web converter on this site has no Pro tier. <a href="#pro" data-pro-gate data-placement="faq">Compare Free vs Pro</a> or <a href="https://2chil.gumroad.com/l/save-image-as-pro" data-pro-upgrade data-placement="faq" target="_blank" rel="noopener">Get Pro — $9</a>.</p></div>
      </details>
"""

INDEX_FAQ_JSONLD = """    },
    {
     "@type": "Question",
     "name": "What is Save Image As Pro?",
     "acceptedAnswer": {
      "@type": "Answer",
      "text": "Pro is an optional $9 one-time licence for the Chrome extension — not a subscription. It removes the free plan's 10-image-per-ZIP limit and lets you type any maximum width from 32 to 8000 px. Everything free stays free, and the web converter on this site has no Pro tier."
     }
    }
   ]
  }
 ]
}
</script>"""

INDEX_FAQ_JSONLD_OLD = """    }
   ]
  }
 ]
}
</script>"""


def update_ext_bar(text, page_name):
    if "data-pro-gate" in text and 'class="ext-pro"' in text:
        return text
    # Placement on the existing "Add to Chrome" pill in the top bar.
    old_pill = '<a class="ext-cta" data-ext-cta href="#" rel="noopener">'
    new_pill = '<a class="ext-cta" data-ext-cta data-placement="ext_bar" href="#" rel="noopener">'
    if old_pill in text:
        text = text.replace(old_pill, new_pill, 1)
    href = "#pro" if 'class="ext-block"' in text else "index.html#pro"
    old_pill_full = new_pill + '<span data-ext-label>Coming to the Chrome Web Store</span></a>'
    if old_pill_full in text:
        text = text.replace(
            old_pill_full,
            old_pill_full + '\n    <a class="ext-pro" data-pro-gate data-placement="ext_bar" href="' + href + '" aria-label="Compare Save Image As Pro ($9 one-time)">Pro — $9</a>',
            1,
        )
    return text


def update_ext_block(text):
    # Attribute the bottom "Add to Chrome" button so GA4 can tell placements apart.
    return text.replace(OLD_EXT_BLOCK_CTA, OLD_EXT_BLOCK_CTA.replace("data-ext-cta", "data-ext-cta data-placement=\"ext_block\""), 1)


def add_pro_block(text):
    if 'id="pro"' in text and 'class="pro-block"' in text:
        return text
    pattern = re.compile(r'(<section class="ext-block">.*?</section>)(\s*</div>\s*</main>)', re.S)
    match = pattern.search(text)
    if not match:
        return text
    return text[:match.end(1)] + "\n\n" + PRO_BLOCK.rstrip("\n") + match.group(2) + text[match.end(2):]


def update_index_faq(text):
    if "What is Save Image As Pro?" not in text:
        # Visible FAQ: append after the last entry before the .faq container closes.
        anchor = """      <details>
        <summary>Can it convert HEIC, RAW or PDF?</summary>
        <div class="faq-a"><p>No, and that is deliberate: browsers cannot decode HEIC or camera RAW without shipping a large decoder, and PDF is a different kind of file. For iPhone photos, export them as JPG from the Photos app first.</p></div>
      </details>
      </div>"""
        replacement = anchor[:-len("      </div>")] + INDEX_FAQ_HTML + "      </div>"
        if anchor in text:
            text = text.replace(anchor, replacement, 1)
        # JSON-LD FAQPage
        if INDEX_FAQ_JSONLD_OLD in text:
            text = text.replace(INDEX_FAQ_JSONLD_OLD, INDEX_FAQ_JSONLD, 1)
    return text


def update_about(text):
    if 'data-placement="about"' in text:
        return text
    old = "The extension is free, and an optional $9 one-time Pro licence lifts its per-ZIP batch limit."
    new = ('The extension is free, and an optional $9 one-time Pro licence lifts its per-ZIP batch limit '
           '(<a href="' + GUMROAD_URL + '" data-pro-upgrade data-placement="about" target="_blank" rel="noopener">Get Pro — $9</a>; '
           '<a href="index.html#pro">compare Free vs Pro</a>).')
    return text.replace(old, new, 1)


def update_privacy(text):
    old_links = "Some pages link to external sites such as the Chrome Web Store or Google's policies."
    new_links = "Some pages link to external sites such as the Chrome Web Store, Gumroad (the checkout for the optional Pro licence) or Google's policies."
    if old_links in text:
        text = text.replace(old_links, new_links, 1)
    old_events = 'We also send non-personal interaction events (for example "a batch conversion ran", with the chosen format and how many files were converted) so we can tell which tools people actually use.'
    new_events = 'We also send non-personal interaction events (for example "a batch conversion ran", with the chosen format and how many files were converted, or "an extension or Pro link was clicked", with the page title and placement) so we can tell which tools and buttons people actually use.'
    if old_events in text:
        text = text.replace(old_events, new_events, 1)
    return text


def main():
    changed = []
    for path in sorted(ROOT.glob("*.html")):
        text = path.read_text(encoding="utf-8")
        if "G-7TZZZEMGG4" not in text:
            continue
        original = text
        text = update_ext_bar(text, path.name)
        text = update_ext_block(text)
        if path.name not in ("about.html", "privacy.html"):
            text = add_pro_block(text)
        if path.name == "index.html":
            text = update_index_faq(text)
        elif path.name == "about.html":
            text = update_about(text)
        elif path.name == "privacy.html":
            text = update_privacy(text)
        if text != original:
            path.write_text(text, encoding="utf-8")
            changed.append(path.name)

    print(f"updated {len(changed)} files")
    for name in changed:
        print("  +", name)
    return 0


if __name__ == "__main__":
    sys.exit(main())
