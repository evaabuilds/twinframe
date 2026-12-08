# Twinframe

**Any website in. Working code out.**

### 🚀 [Try it live → https://twinframe.evaabuilds.com](https://twinframe.evaabuilds.com)

Works on laptop and phone. No install needed.

Twinframe turns a website link (or a screenshot) into code you can study, edit and reuse.

![Twinframe](assets/screenshot.png)

## What it can do

| Choose | What you get |
| --- | --- |
| **Part** | Scroll through a long page screen by screen and pick from-here-to-there |
| **Page** | The whole page, top to bottom |
| **Website** | Several pages of the site as one `.zip` |

| Method | How it works |
| --- | --- |
| **▶ Live** | The real site runs inside Twinframe through a small local mirror, so 3D, animations and scroll effects all move |
| **⧉ Exact** | A frozen copy of the HTML and CSS. It looks the same, but nothing moves |
| **✦ AI** | An AI writes new, clean code from the picture (Gemini, optional MiMo) |

It also has:
- a laptop and phone preview
- copy, download or open in a new tab
- a **live package** (`index.html` plus a tiny server) so the copy keeps moving on your own PC
- a similarity score
- 6 colour themes (Neon, Emerald, Crimson, Solar, Ocean, Aurora)

## Run it

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

For the AI method, create `.env.local` with your own key:

```
GEMINI_API_KEY=your-key-here
```

## How it is built

- **React + Vite** for the app. Vite's dev server also hosts the small backend (`vite.config.js`).
- **Puppeteer** (a robot Chrome) in `server/capture.js` opens websites, scrolls them, takes photos and saves the HTML.
- **Live mirror** (`server/live.js`): a proxy on port 5174 that serves the website as if it were at home, so its own JavaScript keeps working.
- **Score** (`server/score.js`): compares colours and edges of the original and the copy.

## Please use it fairly

Twinframe is a learning tool. Clone your own sites, or study how other sites are built. Do not republish someone else's website or design as your own.

---

Made by [evaabuilds](https://github.com/evaabuilds) while learning web development (BCA).
