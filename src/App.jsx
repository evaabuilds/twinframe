import { useEffect, useRef, useState } from 'react'
import './App.css'

// The Twinframe logo: two overlapping frames (the screenshot and its code twin).
function Logo() {
  return (
    <svg className="logo" viewBox="0 0 40 40" aria-hidden="true">
      <rect x="4" y="8" width="22" height="22" rx="5" />
      <rect x="14" y="12" width="22" height="22" rx="5" />
    </svg>
  )
}

// Shows the AI's page at a real desktop size (1280px wide), then shrinks it to fit the box,
// so it looks like the original screenshot instead of a squeezed phone-size page.
function ScaledPreview({ html }) {
  const boxRef = useRef(null)
  const [scale, setScale] = useState(0.5)
  useEffect(() => {
    const box = boxRef.current
    const observer = new ResizeObserver(() => setScale(box.clientWidth / 1280))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="frame result" ref={boxRef}>
      {/* sandbox = a safe box: the AI's code can run, but it cannot touch our app or your data */}
      <iframe title="Generated page" sandbox="allow-scripts" srcDoc={html}
              style={{ transform: `scale(${scale})`, height: `${100 / scale}%` }} />
    </div>
  )
}

function App() {
  // The screenshot the user gave us, as a temporary browser URL (null = nothing yet).
  const [image, setImage] = useState(null)
  const [file, setFile] = useState(null) // the real image file, to send to the AI
  const [status, setStatus] = useState('idle') // idle | working | done | error
  const [html, setHtml] = useState('') // the code the AI wrote
  const [error, setError] = useState('')
  const [model, setModel] = useState('')
  const [view, setView] = useState('preview') // preview | code

  // Turn a picked/dropped/pasted file into something the page can show.
  function loadFile(newFile) {
    if (!newFile || !newFile.type.startsWith('image/')) return
    setImage(URL.createObjectURL(newFile))
    setFile(newFile)
    setStatus('idle')
    setHtml('')
  }

  function clearAll() {
    setImage(null)
    setFile(null)
    setStatus('idle')
    setHtml('')
  }

  // Read the file as Base64 text, because the AI API wants the image as text.
  function toBase64(f) {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result.split(',')[1]) // drop the "data:image/png;base64," part
      reader.readAsDataURL(f)
    })
  }

  // Send the screenshot to our small backend, which asks Gemini for the code.
  async function generate() {
    setStatus('working')
    setError('')
    try {
      const imageBase64 = await toBase64(file)
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, mimeType: file.type }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setHtml(data.html)
      setModel(data.model)
      setView('preview')
      setStatus('done')
    } catch (err) {
      setError(err.message)
      setStatus('error')
    }
  }

  // Ctrl+V anywhere on the page pastes a screenshot.
  useEffect(() => {
    function onPaste(event) {
      const item = [...event.clipboardData.items].find((i) => i.type.startsWith('image/'))
      if (item) loadFile(item.getAsFile())
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  return (
    <div className="app">
      <div className="grid-bg" aria-hidden="true" />
      <div className="glow glow-a" aria-hidden="true" />
      <div className="glow glow-b" aria-hidden="true" />

      <header className="topbar">
        <div className="brand">
          <Logo />
          <h1>Twin<span>frame</span></h1>
        </div>
        <p className="tagline">Screenshot in. Working code out.</p>
        <span className="status"><i /> v0.1 preview</span>
      </header>

      <main className="panels">
        <section className="panel">
          <div className="panel-head">
            <span className="tag">01</span>
            <h2>Screenshot</h2>
          </div>
          {image ? (
            <div className="frame shot">
              <img src={image} alt="Your screenshot" />
              {status === 'working' && <div className="scan" aria-hidden="true" />}
              <button className="ghost" onClick={clearAll}>Remove</button>
              <button className="generate" onClick={generate} disabled={status === 'working'}>
                {status === 'working' ? 'Reading your screenshot…' : status === 'done' ? 'Generate again' : '✦ Generate code'}
              </button>
            </div>
          ) : (
            <label
              className="frame drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                loadFile(e.dataTransfer.files[0])
              }}
            >
              <div className="drop-icon">⬡</div>
              <span className="big">Drop a screenshot here</span>
              <span className="hint">or paste with <kbd>Ctrl</kbd> + <kbd>V</kbd>, or click to choose</span>
              <input type="file" accept="image/*" onChange={(e) => loadFile(e.target.files[0])} hidden />
            </label>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <span className="tag">02</span>
            <h2>Live preview</h2>
            {status === 'done' && (
              <div className="tabs">
                <button className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')}>Preview</button>
                <button className={view === 'code' ? 'on' : ''} onClick={() => setView('code')}>Code</button>
              </div>
            )}
          </div>
          {status === 'done' ? (
            view === 'preview' ? (
              <ScaledPreview html={html} />
            ) : (
              <pre className="frame code"><code>{html}</code></pre>
            )
          ) : (
            <div className="frame empty">
              <div className={status === 'working' ? 'orbit fast' : 'orbit'} aria-hidden="true"><span /></div>
              {status === 'working' && <span>Gemini is writing your code…</span>}
              {status === 'error' && <span className="err">Something went wrong: {error}</span>}
              {status === 'idle' && <span>Your generated page will appear here.</span>}
            </div>
          )}
          {status === 'done' && <p className="meta">Made by {model}</p>}
        </section>
      </main>
    </div>
  )
}

export default App
