# Save Image As

**Right-click any image and save it as PNG, JPG, WebP or AVIF — converted on your device. No uploads, no account, free.**

This repository holds the source of the **Save Image As** website — a set of 20 browser-based image converters and tools that run entirely client-side — published at **https://saveimageas.runlocaltools.com/**.

The companion **Save Image As** Chrome extension puts the same conversion into the browser's right-click menu. It is distributed through the Chrome Web Store.

| | |
|---|---|
| Website | https://saveimageas.runlocaltools.com/ |
| Chrome extension | https://chromewebstore.google.com/detail/save-image-as-%E2%80%94-image-con/lhndcjpmpnnkinfakagdniilcefkmkec |
| Save Image As Pro ($9 one-time) | https://2chil.gumroad.com/l/save-image-as-pro |
| Privacy policy | https://saveimageas.runlocaltools.com/privacy.html |
| RunLocalTools hub | https://runlocaltools.com/ |

---

## Features

### Website (browser converter)
- **20 converters and tools**, all using the same in-browser converter with format-specific defaults:
  - **Pair converters** — WebP → PNG/JPG/AVIF, AVIF → PNG/JPG/WebP, PNG → JPG/WebP/AVIF, JPG → PNG/WebP/AVIF, SVG → PNG, BMP → PNG, GIF → PNG, ICO → PNG
  - **Batch converter** — up to 100 files at once, converted one at a time, downloaded as a single ZIP built in the browser
  - **Image resizer** — cap the width, keep the aspect ratio
  - **Image compressor** — live file-size readout while you tune quality
  - **Reddit WebP → PNG** — a one-click fix for the `.webp` files Reddit saves
- Choose output quality for JPG, WebP and AVIF, or keep PNG lossless
- Transparency is preserved for every format that supports it; JPG output is composited on white
- Automatic, tidy file names taken from the original image
- Works in current Chrome, Edge, Firefox and Safari — desktop and mobile — with no install and no sign-up

### Chrome extension (Manifest V3)
- **Save image as ▸ PNG / JPG / WebP / AVIF** in the right-click menu — converts the image you already see, without opening a tab
- **Page scan** from the toolbar popup: every image on the page at its real resolution, pick the ones you want and download one ZIP (built in the browser, no external service; the popup can be closed while the batch finishes)
- Quality slider for JPG, WebP and AVIF; maximum-width resize
- Built in **5 languages**: English, 한국어, 日本語, Español, Deutsch
- Native notification when a ZIP has been saved or an image could not be loaded

## Free vs. Pro

The website converter is **free, with no Pro tier and no daily cap**. Pro is an optional lifetime licence for the **Chrome extension**.

| | Free | Pro — $9 one-time |
|---|---|---|
| Right-click single-image conversion (PNG / JPG / WebP / AVIF) | Unlimited | Same — stays free |
| Quality selection | Yes | Yes |
| Page scan · select images · one ZIP download | Up to **10 images per ZIP** | **Unlimited images per ZIP** |
| Maximum-width resize | 6 presets: Original, 800, 1080, 1280, 1920, 2000 px | **Any width you type, 32–8000 px** |
| Where conversion runs | On your device — no upload | Same — no upload |
| Price | Free forever | **$9 once**, no subscription |

- Checkout and licence-key delivery are handled by Gumroad: **https://2chil.gumroad.com/l/save-image-as-pro**
- You paste the licence key into the extension popup to activate Pro. There is no account or card field inside the extension, and images are never uploaded.

## Supported formats

| | Formats |
|---|---|
| **Output** | PNG, JPG, WebP, AVIF |
| **Input** | PNG, JPG/JPEG, WebP, AVIF, GIF (first frame), BMP, ICO, SVG |

**Honest limits**
- **HEIC and RAW are not supported** — browsers have no built-in decoder for them.
- **Animated GIFs** are converted to a single still frame (the first one).
- **AVIF output**: on the website, AVIF is encoded by libavif compiled to WebAssembly. In the extension, if your Chrome build cannot encode AVIF, the image is saved as high-quality WebP (92%) with a notice instead of failing silently.
- Some sites block cross-origin image requests (login, cookies, referrer checks). If a right-click fetch fails, open the image in a new tab and right-click it there.

## Privacy — 100% local

**Your images are never uploaded.**

- **Website:** your browser decodes the file, draws it on a canvas and encodes the result in memory. There is no upload endpoint on the site, so no image, thumbnail, filename or metadata is sent to any server. When you close or reload the tab, everything is gone. The only file downloaded for a conversion is the AVIF encoder (`assets/vendor/avif/avif_enc.wasm`, ~3.4 MB), served by the site the first time you convert to AVIF; it contains no information about your images.
- **Statistics:** anonymous page counts via Google Analytics (Consent Mode v2, denied by default) are collected **only if you accept analytics cookies** in the cookie banner. They never receive a file, a filename or any image data. You can change your choice at any time via **Cookie settings** in the footer.
- **Extension:** no analytics, no telemetry, no ads, no account. Its only network requests are (1) the image you right-clicked, which your browser had already loaded, and (2) a licence check at `api.gumroad.com` — only if you entered a Pro key. Everything else happens in an offscreen document inside your browser.
- You can verify this yourself: open your browser's Developer Tools → Network tab while converting an image; no upload request will appear.

See the full policy at **https://saveimageas.runlocaltools.com/privacy.html**.

## Repository layout

```
index.html                     Home page + local converter + Free vs Pro
<format>-to-<format>.html      Pair converter pages (webp-to-png, avif-to-jpg, …)
batch-image-converter.html     Batch converter (up to 100 files → ZIP)
image-resizer.html             Image resizer
image-compressor.html          Image compressor
reddit-webp-to-png.html        Reddit WebP → PNG
save-image-as-type-alternative.html  Save Image As Type alternative (pSEO comparison)
about.html · privacy.html      About page and privacy policy
assets/
  app.js · avif-worker.js      Converter logic and AVIF Web Worker
  consent.js · style.css       Cookie consent banner and styles
  og-image.png · favicon.svg   Social preview image and favicon
  vendor/avif/                 Vendored libavif encoder (WASM) + licence
CNAME · robots.txt · sitemap.xml
tools/                         One-off maintenance scripts used to add GA4,
                               consent and the Pro funnel to the pages
```

## Local preview

The site is fully static — no build step. Serve the repository root with any static file server, for example:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

Deployment is GitHub Pages from the `main` branch, served at the custom domain in `CNAME` (`saveimageas.runlocaltools.com`).

## Part of RunLocalTools

Save Image As is one of the local-first tools in the **RunLocalTools** family:

- **RunLocalTools hub** — https://runlocaltools.com/
- SnipBG — on-device AI background remover — https://snipbg.runlocaltools.com/
- TextOrbit — local image & PDF OCR — https://textorbit.runlocaltools.com/
- SignLane — PDF form filling & signing — https://signlane.runlocaltools.com/
- GridToSheet — table to Excel & CSV — https://gridtosheet.runlocaltools.com/

---

AVIF encoding uses libavif compiled to WebAssembly (Apache-2.0, via `@jsquash/avif`); see `assets/vendor/avif/NOTICE.md` and `LICENSE`. Chrome and the Chrome Web Store are trademarks of Google LLC.
