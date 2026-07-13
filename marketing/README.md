# Clodity marketing kit

Ready-to-post **images**, **videos**, and **copy** for advertising Clodity.

## Images (`marketing/images/`)

| File | Size | Use for |
| --- | --- | --- |
| `clodity-square-1080.png` | 1080×1080 | Instagram, LinkedIn, general social |
| `clodity-og-1600x900.png` | 1600×900 | X/Twitter, Open Graph, blog headers |
| `clodity-story-1080x1920.png` | 1080×1920 | Reels / Stories / TikTok cover |
| `clodity-banner-1500x500.png` | 1500×500 | GitHub / LinkedIn banner |
| `clodity-agents-1080.png` | 1080×1080 | Agent lineup (“works with”) |
| `clodity-hero-atmosphere.jpg` | 16:9 | Flat graphic B-roll / video source |
| `clodity-panels-atmosphere.jpg` | 16:9 | Flat graphic B-roll / video source |

**Regenerate text cards** (after editing `scripts/cards.html`):

```sh
node marketing/scripts/render-cards.mjs
```

## Videos (`marketing/videos/`)

| File | Length | Use for |
| --- | --- | --- |
| `clodity-hero-6s.mp4` | 6s | X, LinkedIn, Product Hunt, silent loop |
| `clodity-panels-6s.mp4` | 6s | Alternate cut / B-roll |
| `clodity-reel-12s.mp4` | 12s | Reels / TikTok / Stories (hero + panels) |

Tip: overlay the install line as on-screen text when posting vertical video (`npm i -g clodity`).

## Posts (`marketing/posts/`)

| File | Channel |
| --- | --- |
| `00-caption-cheatsheet.md` | Hooks, install line, hashtags |
| `01-twitter-x.md` | X / Twitter (4 variants + thread) |
| `02-linkedin.md` | LinkedIn |
| `03-hackernews.md` | Show HN title + body |
| `04-reddit.md` | Reddit (r/commandline, Claude, etc.) |
| `05-discord-producthunt-email.md` | Discord, Product Hunt, email/bio |

## Suggested launch order

1. **Today:** X Post A + square or OG image (+ hero video if you can)  
2. **Same day:** LinkedIn Post A + OG image  
3. **When demo feels solid:** Show HN (`03-hackernews.md`)  
4. **Community:** one Reddit post (don’t cross-post spam)  
5. **Later:** Product Hunt with gallery images + reel  

## Brand notes

Avoid the default “AI product” look (cyan glow, dark grids, soft sans, hype slogans).

- **Paper** `#efe9df` · **ink** `#14120f` · **safety yellow** `#f0b429` · **field** `#2a2824`
- **Type:** Barlow Condensed (headlines) · Source Serif 4 (body) · IBM Plex Mono (commands)
- **Layout:** hard borders, hard shadow, square corners—tool sticker / packing label
- **Copy:** plain and specific (“opens the real CLI”, binary names)—not “one terminal to rule them all”
- **Price:** MIT / free; always show install command when possible
