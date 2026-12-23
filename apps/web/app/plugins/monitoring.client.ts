import type { BrowserIncident } from '@rackluno/shared'
import { useAccess } from '../stores/access'

export default defineNuxtPlugin((app) => {
  const access = useAccess()
  let nextReport = 0
  function report(kind: BrowserIncident['kind']) {
    if (!access.user || !navigator.onLine || Date.now() < nextReport) return
    nextReport = Date.now() + 10000
    access.reportIncident({
      portal: access.user.platformOwner ? 'Platform' : 'Tenant',
      kind,
    })
  }
  app.hook('vue:error', () => report('Vue error'))
  window.addEventListener('error', () => report('Browser error'))
  window.addEventListener('unhandledrejection', () =>
    report('Unhandled rejection'),
  )
})
