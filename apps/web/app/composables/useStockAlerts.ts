import { stockAlertCount } from '@rackluno/shared'
import { useAccess } from '../stores/access'

export function useStockAlerts(enabled: Ref<boolean>) {
  const access = useAccess()
  const count = ref<number>()
  let revision = 0
  function update(branchId: string, value: number | undefined) {
    if (enabled.value && branchId === access.selected?.id) {
      revision++
      count.value = value
    }
  }
  watch(
    () =>
      enabled.value && access.membership?.access.allowed
        ? access.selected
        : undefined,
    (branch, _, cleanup) => {
      count.value = undefined
      if (!branch) return
      const path =
        '/businesses/' +
        branch.businessId +
        '/branches/' +
        branch.id +
        '/inventory/alerts'
      async function refresh() {
        if (document.hidden) return
        const current = ++revision
        try {
          const data = stockAlertCount.parse(await access.floorRequest(path))
          if (current === revision) count.value = data.count
        } catch {
          if (current === revision) count.value = undefined
        }
      }
      void refresh()
      const timer = setInterval(refresh, 30000)
      window.addEventListener('online', refresh)
      document.addEventListener('visibilitychange', refresh)
      cleanup(() => {
        revision++
        clearInterval(timer)
        window.removeEventListener('online', refresh)
        document.removeEventListener('visibilitychange', refresh)
      })
    },
    { immediate: true },
  )
  return { count, update }
}
