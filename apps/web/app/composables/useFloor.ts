import { io } from 'socket.io-client'
import {
  floorSnapshot,
  closingTime,
  outsideHours,
  type OperatingHours,
  type FloorCommand,
  type FloorTable,
  type Branch,
  type TableCategory,
  type ArchivedTable,
} from '@rackluno/shared'
import { quote } from '@rackluno/billing'
import { useAccess, ApiError } from '../stores/access'

export function useFloor(branch: Branch) {
  const access = useAccess()
  const path =
    '/businesses/' + branch.businessId + '/branches/' + branch.id + '/floor'
  const hours = shallowRef<OperatingHours | null>(null)
  const tables = ref<FloorTable[]>([])
  const categories = ref<TableCategory[]>([])
  const archived = ref<ArchivedTable[]>([])
  const tableLimitReached = ref(false)
  const limitMessage =
    'Table limit reached across all branches. Archive an unused table or upgrade your plan.'
  const live = ref(false)
  const loaded = ref(false)
  const error = ref('')
  const saving = ref(false)
  const tick = ref(0)
  let anchor = 0
  let serverTime = 0
  const now = computed(() => serverTime + tick.value - anchor)
  let sequence = 0
  let disposed = false
  let denied = false
  const socket = io(useRuntimeConfig().public.api, {
    autoConnect: false,
    transports: ['websocket'],
    auth: (send) =>
      send({
        businessId: branch.businessId,
        branchId: branch.id,
        token: access.socketToken(),
      }),
  })

  async function sync() {
    const current = ++sequence
    const before = performance.now()
    try {
      const snapshot = floorSnapshot.parse(await access.floorRequest(path))
      if (disposed || current !== sequence) return
      // activeMs is calculated at serverTime. Estimate transit with half the round trip.
      const received = performance.now()
      serverTime = snapshot.serverTime
      anchor = (received + before) / 2
      tick.value = received
      tableLimitReached.value = snapshot.tableLimitReached
      hours.value = snapshot.operatingHours
      tables.value = snapshot.tables
      archived.value = snapshot.archived
      categories.value = snapshot.categories
      loaded.value = true
      live.value = socket.connected
      error.value = ''
    } catch (e) {
      if (current !== sequence || disposed) return
      live.value = false
      if (e instanceof ApiError && [403, 404].includes(e.status)) {
        tableLimitReached.value = false
        tables.value = []
        categories.value = []
        archived.value = []
        error.value = 'Branch access unavailable. Refresh permissions.'
      } else error.value = 'Could not load the floor.'
    }
  }
  function display(table: FloorTable) {
    const play = table.play
    if (!play) return { activeMs: 0, fee: 0 }
    if (play.status !== 'Playing') return play
    return quote(
      {
        ...play,
        startedAt: new Date(play.startedAt),
        stoppedAt: null,
        plannedEnd: play.plannedEnd ? new Date(play.plannedEnd) : null,
        pauses: play.pauses.map((p) => ({
          startedAt: new Date(p.startedAt),
          endedAt: p.endedAt ? new Date(p.endedAt) : null,
        })),
      },
      new Date(now.value),
    )
  }

  async function retry() {
    if (!navigator.onLine || disposed) return
    await sync()
    if (!disposed && !error.value && !socket.connected) socket.connect()
  }
  socket.on('ready', () => {
    denied = false
    void sync()
  })
  // A pending write always fetches a fresh snapshot once the server replies.
  // Keep listening during that fetch so later changes can supersede it.
  let writing = false
  socket.on('changed', () => {
    if (!writing) void sync()
  })
  socket.on('disconnect', (reason) => {
    live.value = false
    if (reason === 'io server disconnect') void retry()
  })
  socket.on('connect_error', () => {
    live.value = false
    if (!socket.active) {
      if (denied) {
        error.value = 'Could not subscribe to this branch.'
        return
      }
      denied = true
      void retry()
    }
  })
  function offline() {
    live.value = false
    socket.disconnect()
  }
  function visible() {
    if (!document.hidden) void retry()
  }
  const due = computed(() =>
    tables.value.some(
      (t) =>
        !t.play?.overtime &&
        t.play?.plannedEnd &&
        t.play.status !== 'Awaiting settlement' &&
        Date.parse(t.play.plannedEnd) <= now.value,
    ),
  )
  watch(due, (expired) => {
    if (expired && live.value) void sync()
  })
  let timer: number
  let resync: number
  onMounted(() => {
    socket.connect()
    timer = window.setInterval(() => {
      if (live.value) tick.value = performance.now()
    }, 250)
    resync = window.setInterval(() => {
      if (!document.hidden) void retry()
    }, 60000)
    window.addEventListener('offline', offline)
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', visible)
  })
  onUnmounted(() => {
    disposed = true
    socket.removeAllListeners()
    socket.disconnect()
    window.clearInterval(timer)
    window.clearInterval(resync)
    window.removeEventListener('offline', offline)
    window.removeEventListener('online', retry)
    document.removeEventListener('visibilitychange', visible)
  })
  async function execute(command: FloorCommand) {
    if (!live.value || saving.value) return false
    saving.value = true
    try {
      writing = true
      await access.floorRequest(path, command)
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 422)
        throw new Error(
          command.action === 'start' || command.action === 'extend'
            ? outsideHours
            : limitMessage,
        )
      if (e instanceof ApiError && e.status === 409)
        throw new Error(
          command.action === 'add'
            ? 'Table name already in use.'
            : 'Table or booking changed. Reopen the table and check the available time.',
        )
      throw new Error(
        'Action could not be confirmed. Review the floor before retrying.',
      )
    } finally {
      writing = false
      if (!disposed) await sync()
      saving.value = false
    }
  }
  return {
    closes: computed(() => closingTime(hours.value, now.value)),
    now,
    tableLimitReached,
    limitMessage,
    categories,
    archived,
    tables,
    display,
    loaded,
    live,
    error,
    saving,
    execute,
    retry,
  }
}
