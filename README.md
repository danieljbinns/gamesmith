# Gamesmith ⚒️

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Describe a game in a sentence. A crew of AI agents designs it, paints the sprites, codes it, plays it to find bugs, and fixes them. You get a playable game you can share with one link.**
Live app: **https://danieljbinns.github.io/gamesmith/**

Built for Pollinations quest [#20021](https://github.com/pollinations/pollinations/issues/20021). It is frontend only, and users pay from their own Pollen through [Pollinations Pay](https://github.com/pollinations/pollinations/blob/main/BRING_YOUR_OWN_POLLEN.md).

![Gamesmith: the forge crew built, playtested and fixed a game](screenshot.png)

## The forge crew (agents)

| Agent | Model | Job |
|---|---|---|
| 🎨 Designer | `openai/gpt-5.4-nano` | Turns your sentence into a design: rules, win and lose conditions, controls, palette, sprite list |
| 🖌️ Artist | `black-forest-labs/flux.1-schnell` | Paints the player, enemy, item and background. The sprites are cut out in your browser with a flood-fill chroma key and shrunk to small WebP files. |
| 💻 Coder | your pick: `gpt-6.1-terra` (default), `gpt-6.1-sol`, `grok-4.6`, `deepseek-v4.1-flash` | Writes one self-contained HTML5 game with keyboard and touch controls, sound, a score and restart. The code streams in live. If the output is cut off, the coder continues it. If a model fails, Gamesmith falls back to another. |
| 🧪 Playtester | harness plus `gpt-5.4-nano` vision | Boots the game in a sandboxed iframe and collects runtime errors. It counts animation frames, presses keys and taps, and takes screenshots before and after input. Then a vision model checks whether it really looks like a playable game. |
| 🔧 Fixer | same as the coder | Gets the bug report and fixes the code, up to 2 rounds, before you see the game |

After the build you can:
- **Change it in words**, for example "add a boss fight" or "give me 3 lives". Each change is playtested again, and **↶ undo** keeps the previous version.
- **Share**: the whole game, sprites included, is compressed (deflate) into the link itself (`#g=…`). Anyone can open and play it without an account or Pollen. They can also **Remix** it.
- **Download** the game as a single `.html` file, or keep it in **My games** (stored in your browser).

## Pollinations Pay (bring your own Pollen)

- The publishable app key (`pk_…`) is set in `<meta name="pollinations-app-key">`. Sign-in uses `<polli-connect>` from `@pollinations/ui`, and there is a fallback redirect flow.
- Gamesmith asks for a 5 Pollen budget for 7 days, limited to text and image models.
- Your user key stays in `sessionStorage` in this tab only. Gamesmith has no server.
- A typical game costs about $0.05 with the default engine, and art adds about $0.01. Playing shared games is free.
- Games run in `sandbox="allow-scripts"` iframes with an opaque origin, so generated code can't read your key.

## Run locally

```bash
python3 -m http.server 8080   # then open http://localhost:8080
node tests/core.test.js       # unit tests for parsing, SSE, sprite cut-out, share encoding
```

MIT licensed.

## New: arcade, daily jam, free quick game, Pro options

- **Public arcade** (`gallery.json` + `games/`): play any listed game free with no account, then **Remix this game**. Each game has its own page at `play/<slug>/` with a proper title and Open Graph preview image (rebuild with `python3 make-play-pages.py`). Players submit games through a prefilled GitHub issue.
- **Daily game jam:** a new theme every day, one tap to use it.
- **Free quick game:** with no account, one compact game a day comes from the free Pollinations Classic API (`text.pollinations.ai/openai`), with continuation when replies are cut off, plus crash and frame checks.
- **Pro forge options** (Pollinations Pay, the player's own Pollen): pro sprites (Recraft v4.1 Flash, paid Pollen, falls back to standard art), a chiptune soundtrack, levels and a boss, and an extra polish round.
- **Tip link:** set `<meta name="tip-url" content="https://...">` in `index.html` to show a small "Tip the maker" link; it stays hidden while empty.
