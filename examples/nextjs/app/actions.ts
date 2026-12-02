'use server'

import { after } from 'next/server'
import { ib } from '@/lib/ionblink'

// Server actions can't carry custom request headers, so the browser passes its ids as an argument.
export async function upgradePlan(plan: string, ids?: { anon: string; session: string }) {
  const userId = 'u_123' // your signed-in user's id
  // …change the plan…
  ib.event('Plan Upgraded', { plan }, { userId, anonId: ids?.anon, sessionId: ids?.session })
  ib.identify(userId, { plan })
  after(() => ib.flush())
}
