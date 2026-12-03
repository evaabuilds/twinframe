// Talks to Google Gemini. This file runs on the SERVER side (inside Vite's dev server),
// so the API key never reaches the browser.

// Free models to try, best first. If one is busy (503), we try the next.
// Smarter models first; the lighter ones are the backup when Google is busy.
const MODELS = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest']

const PROMPT = `You are an expert front-end developer.
Recreate the web page in this screenshot as ONE complete HTML file.
Rules:
- Use Tailwind CSS from <script src="https://cdn.tailwindcss.com"></script>.
- Match the layout, colours, spacing, font sizes and text as closely as you can.
- For images and logos, use simple coloured boxes or inline SVG shapes (no external image links).
- Return ONLY the HTML, starting with <!DOCTYPE html>. No explanations.`

// The AI sometimes wraps its answer in \`\`\`html ... \`\`\` fences. Remove them.
function cleanHtml(text) {
  return text.replace(/^\s*```(?:html)?\s*/i, '').replace(/\s*```\s*$/, '').trim()
}

// Extra instructions when we know more about the live website (from a link).
function extraFor(pageInfo) {
  if (!pageInfo) return ''
  return `

What we found on the LIVE website (use it, the screenshot only shows one moment):
${pageInfo}

If the site uses 3D / WebGL / three.js, recreate a SIMILAR animated 3D scene with three.js, loaded like this:
<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.170.0/build/three.module.js"}}</script>
<script type="module">import * as THREE from 'three'; /* your scene, animated with requestAnimationFrame, resizes with the window */</script>
If it uses animation libraries (GSAP etc.), add similar animations (CSS or GSAP from a CDN).
Use the real headings, menu links and button texts listed above. Make it interactive where the original is.`
}

export async function generateFromScreenshot({ imageBase64, mimeType, pageInfo }, apiKey) {
  return askGemini([{ inline_data: { mime_type: mimeType, data: imageBase64 } }, { text: PROMPT + extraFor(pageInfo) }], apiKey)
}

const IMPROVE = `You are an expert front-end developer fixing your own work.
IMAGE 1 is the TARGET design. IMAGE 2 is how your current HTML (below) actually looks in a 1280x800 browser.
Compare them carefully: layout, positions, sizes, spacing, colours, backgrounds, fonts, text, missing or extra parts.
Fix every difference you can see so the result looks like IMAGE 1. Keep what is already right.
Return ONLY the complete fixed HTML file, starting with <!DOCTYPE html>.

CURRENT HTML:
`

export async function improveCode({ html, imageBase64, mimeType, renderedBase64, pageInfo }, apiKey) {
  return askGemini([
    { inline_data: { mime_type: mimeType, data: imageBase64 } },
    { inline_data: { mime_type: 'image/jpeg', data: renderedBase64 } },
    { text: IMPROVE + html + extraFor(pageInfo) },
  ], apiKey)
}

// Xiaomi MiMo (paid, pay-as-you-go). Used FIRST when MIMO_API_KEY is in .env.local.
// It speaks the "OpenAI style" API, so images go in as image_url parts.
const MIMO_MODELS = ['mimo-v2.6-pro', 'mimo-v2.6-flash']
async function askMimo(parts, key) {
  const content = parts.map((p) => (p.inline_data
    ? { type: 'image_url', image_url: { url: `data:${p.inline_data.mime_type};base64,${p.inline_data.data}` } }
    : { type: 'text', text: p.text }))
  let lastError = 'MiMo did not answer'
  for (const model of MIMO_MODELS) {
    const res = await fetch('https://api.xiaomimimo.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content }], thinking: { type: 'disabled' }, max_tokens: 16000 }),
    })
    if (res.ok) {
      const data = await res.json()
      return { html: cleanHtml(data.choices?.[0]?.message?.content || ''), model }
    }
    lastError = `${model}: ${res.status} ${(await res.text()).slice(0, 120)}`
  }
  throw new Error(lastError)
}

// Ask the AI: MiMo first if you added its key, otherwise (or if it fails) the free Gemini models.
async function askGemini(parts, apiKey) {
  const mimoKey = process.env.MIMO_API_KEY
  if (mimoKey) {
    try { return await askMimo(parts, mimoKey) } catch (err) { console.warn('[twinframe] MiMo failed, using Gemini:', err.message) }
  }
  let lastError = 'No model answered'
  for (const model of MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ parts }],
        }),
      },
    )
    if (res.ok) {
      const data = await res.json()
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
      return { html: cleanHtml(text), model }
    }
    lastError = `${model}: ${res.status}`
    if (![429, 500, 503, 404].includes(res.status)) break // a real error, not "busy": stop trying
  }
  throw new Error(lastError)
}
