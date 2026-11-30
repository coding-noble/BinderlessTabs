import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'
import { toast } from './ui/common'

// Text shared into the installed app (Android's share sheet) arrives as ?text=…: it goes to Import.
const shared = new URLSearchParams(location.search)
const sharedText = [shared.get('title'), shared.get('text'), shared.get('url')].filter(Boolean).join('\n')
if (sharedText) history.replaceState(null, '', `${location.pathname}#/import?text=${encodeURIComponent(sharedText)}`)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Works offline once loaded. A new version waits until it's asked for, so a song is never
// reloaded in the middle of a gig; it also takes over the next time the app is opened.
const update = registerSW({
  onNeedRefresh() {
    toast('A new version of Binderless Tabs is ready', { label: 'Reload', run: () => void update(true) }, 15000)
  },
  onOfflineReady() {
    toast('Ready to work offline')
  },
})
