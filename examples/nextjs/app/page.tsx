'use client'

import { upgradePlan } from './actions'

declare global {
  interface Window {
    /** The IonBlink browser SDK (ionblink-js), loaded in layout.tsx. */
    ionblink?: { ids(): { anon: string; session: string } | undefined }
  }
}

export default function Page() {
  async function checkout() {
    const ids = window.ionblink?.ids()
    await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(ids ? { 'x-ionblink-anon': ids.anon, 'x-ionblink-session': ids.session } : {}) },
      body: JSON.stringify({ total: 49 }),
    })
  }

  return (
    <main>
      <button onClick={checkout}>Check out</button>
      <button onClick={() => upgradePlan('pro', window.ionblink?.ids())}>Upgrade to Pro</button>
    </main>
  )
}
