import { useEffect, useState } from 'react'
import './App.css'

function App() {
  // The screenshot the user gave us, as a temporary browser URL (null = nothing yet).
  const [image, setImage] = useState(null)

  // Turn a picked/dropped/pasted file into something an <img> can show.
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
      <header className="topbar">
        <h1>Twinframe</h1>
        <p>Screenshot in, working code out.</p>
      </header>

      <main className="panels">
        <section className="panel">
          <h2>Screenshot</h2>
          {image ? (
            <div className="shot">
              <img src={image} alt="Your screenshot" />
              <button onClick={() => setImage(null)}>Remove</button>
            </div>
          ) : (
            <label
              className="drop"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                loadFile(e.dataTransfer.files[0])
              }}
            >
              <span className="big">Paste (Ctrl+V), drop, or click to choose a screenshot</span>
              <input type="file" accept="image/*" onChange={(e) => loadFile(e.target.files[0])} hidden />
            </label>
          )}
        </section>

        <section className="panel">
          <h2>Preview</h2>
          <div className="empty">Your generated page will appear here.</div>
        </section>
      </main>
    </div>
  )
}

export default App
