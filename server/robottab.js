// ROBOT BROWSER TABS + PHOTOS
// Chrome only keeps drawing the tab that is "in front". Twinframe runs several jobs at the same time
// (photo of the page, scrolling through the screens, saving the page...), and opening a new tab pushes
// the other tabs to the back. A photo (screenshot) of a tab in the back can then wait for minutes:
// that is what made "Part" and "Website" hang for 2 minutes now and then.
// So: opening a tab and taking a photo take turns (one at a time), the tab is brought to the front right
// before its photo, and a photo never waits longer than 30 seconds.

let turn = Promise.resolve()
function inTurn(job) {
  const run = turn.then(job)
  turn = run.catch(() => {}) // one failed job must not block the next ones
  return run
}

// Open a new tab (waits while another tab is taking its photo).
export const openTab = (browser) => inTurn(() => browser.newPage())

// Take a photo of a tab, safely. Same options as page.screenshot().
export function photo(page, options, ms = 30000) {
  return inTurn(async () => {
    await page.bringToFront()
    let timer
    try {
      return await Promise.race([
        page.screenshot(options),
        new Promise((_, fail) => { timer = setTimeout(() => fail(new Error('The robot browser took too long to take a picture. Please try again.')), ms) }),
      ])
    } finally {
      clearTimeout(timer)
    }
  })
}
