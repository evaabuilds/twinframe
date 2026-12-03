import { useEffect, useState } from 'react'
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

function App() {
  // The screenshot the user gave us, as a temporary browser URL (null = nothing yet).
  const [image, setImage] = useState(null)

  // Turn a picked/dropped/pasted file into something the page can show.
  function loadFile(file) {
    if (!file || !file.type.startsWith('image/')) return
    setImage(URL.createObjectURL(file))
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
              <div className="scan" aria-hidden="true" />
              <button className="ghost" onClick={() => setImage(null)}>Remove</button>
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
          </div>
          <div className="frame empty">
            <div className="orbit" aria-hidden="true"><span /></div>
            <span>Your generated page will appear here.</span>
          </div>
        </section>
      </main>
    </div>
  )
}

export default App
