// Talks to Google Gemini. This file runs on the SERVER side (inside Vite's dev server),
// so the API key never reaches the browser.

// Free models to try, best first. If one is busy (503), we try the next.
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest']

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
  let lastError = 'No model answered'
  for (const model of MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ inline_data: { mime_type: mimeType, data: imageBase64 } }, { text: PROMPT + extraFor(pageInfo) }] }],
        }),
      },
    )
    if (res.ok) {
      const data = await res.json()
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || ''
      return { html: cleanHtml(text), model }
    }
    lastError = `${model}: ${res.status}`
    if (res.status !== 503 && res.status !== 429) break // a real error, not "busy": stop trying
  }
  throw new Error(lastError)
}
