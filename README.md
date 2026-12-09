# Twinframe

**Any website in. Working code out.**

### 🚀 [Try it live → https://twinframe.evaabuilds.com](https://twinframe.evaabuilds.com)

Works on laptop and phone. No install needed.

Twinframe turns a website link (or a screenshot) into code you can study, edit and reuse.

![Twinframe](assets/screenshot.png)

## What it can do

| What to copy | What you get |
| --- | --- |
| **Part** | Scroll through a long page screen by screen and pick from-here-to-there |
| **Page** | The whole page, top to bottom |
| **Website** | Several pages of the site as one `.zip` |

| How | How it works |
| --- | --- |
| **Live** | The real site runs inside Twinframe through a small local mirror, so 3D, animations and scroll effects all move |
| **Exact** | A frozen copy of the HTML and CSS. It looks the same, but nothing moves |
| **AI** | An AI writes new, clean code from the picture (Gemini, optional MiMo) |

It also has:
- a laptop and phone preview, with Source / Result tabs on phones
- copy, download or open in a new tab
- a **live package** (`index.html` plus a tiny server) so the copy keeps moving on your own PC
- a similarity score
- a calm "Midnight Gold" design with **System**, **Light** and **Dark** modes (System follows your device)
- clear messages when a link is wrong, a site is down or its certificate is broken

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

Run the tests with:

```bash
npm test
```

## How it is built

- **React + Vite** for the app. Vite's dev server also hosts the small backend (`vite.config.js`).
- **Puppeteer** (a robot Chrome) in `server/capture.js` opens websites, scrolls them, takes photos and saves the HTML.
- **Robot tabs** (`server/robottab.js`): photos are taken one at a time, with the tab brought to the front first and a 30 second limit, so a busy robot browser never hangs.
- **Live mirror** (`server/live.js`): a proxy on port 5174 that serves the website as if it were at home, so its own JavaScript keeps working.
- **Safety** (`server/netguard.js`): blocks links to private or local network addresses, so the server can't be used to reach machines it shouldn't.
- **Score** (`server/score.js`): compares colours and edges of the original and the copy.

## Please use it fairly

Twinframe is a learning tool. Clone your own sites, or study how other sites are built. Do not republish someone else's website or design as your own.

## Contact

Ideas, bugs or just want to say hi? Write to [evaa.builds@gmail.com](mailto:evaa.builds@gmail.com) or open an issue here on GitHub.

---

Crafted by [Eva](https://github.com/evaabuilds) while learning web development (BCA).
