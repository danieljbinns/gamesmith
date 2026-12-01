#!/usr/bin/env python3
"""Builds play/<slug>/index.html for every gallery.json game: a static page with its own title and
Open Graph preview (crawlers can't read #g= links), which then opens the game in Gamesmith."""
import json, html, os, shutil
BASE = "https://danieljbinns.github.io/gamesmith/"
g = json.load(open("gallery.json"))
shutil.rmtree("play", ignore_errors=True)
for x in g["games"]:
    e = lambda s: html.escape(str(s), quote=True)
    t, d, img, url = e(x["title"]), e(x["pitch"]), BASE + x["thumb"], BASE + "play/" + x["slug"] + "/"
    os.makedirs("play/" + x["slug"], exist_ok=True)
    open("play/%s/index.html" % x["slug"], "w").write(f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{t} · play free on Gamesmith</title>
<meta name="description" content="{d} Play free in your browser, no account. Remix it into your own game." />
<link rel="canonical" href="{url}" />
<meta property="og:type" content="website" /><meta property="og:site_name" content="Gamesmith" />
<meta property="og:title" content="{t} · play free on Gamesmith" />
<meta property="og:description" content="{d} Play free, no account. Remix it into your own game." />
<meta property="og:url" content="{url}" /><meta property="og:image" content="{img}" />
<meta property="og:image:width" content="640" /><meta property="og:image:height" content="360" />
<meta name="twitter:card" content="summary_large_image" /><meta name="twitter:title" content="{t} · Gamesmith" />
<meta name="twitter:description" content="{d}" /><meta name="twitter:image" content="{img}" />
<meta http-equiv="refresh" content="0; url=../../?play={e(x['slug'])}" />
<script>location.replace('../../?play=' + {json.dumps(x['slug'])});</script>
</head><body style="background:#120d22;color:#eee;font-family:system-ui;padding:2rem">
<p><a style="color:#ffd166" href="../../?play={e(x['slug'])}">Play {t} on Gamesmith</a></p>
</body></html>
""")
print("built", len(g["games"]), "play pages")
