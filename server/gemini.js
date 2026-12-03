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

export async function generateFromScreenshot({ imageBase64, mimeType }, apiKey) {
  let lastError = 'No model answered'
  for (const model of MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ inline_data: { mime_type: mimeType, data: imageBase64 } }, { text: PROMPT }] }],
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
