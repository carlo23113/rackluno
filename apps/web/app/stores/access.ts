import { defineStore } from 'pinia'
import {
  branch,
  profile,
  session,
  staff,
  type BrowserIncident,
  type Feature,
  type Branch,
  type Profile,
  type Staff,
} from '@rackluno/shared'

export class ApiError extends Error {
  constructor(readonly status: number) {
    super('Request failed')
  }
}
export const useAccess = defineStore('access', () => {
  const base = useRuntimeConfig().public.api
  let token = ''
  let refreshing: Promise<void> | undefined
  const user = ref<Profile>()
  const businessId = ref('')
  const membership = computed(() =>
    user.value?.memberships.find((m) => m.businessId === businessId.value),
  )
  const enabled = (feature: Feature) =>
    membership.value?.entitlements.features.includes(feature) ?? false
  const branches = ref<Branch[]>([])
  const selected = ref<Branch>()
  const people = ref<Staff[]>([])
  const busy = ref(false)
  const error = ref('')
  const notice = ref('')

  watch(selected, (branch) => {
    if (branch) sessionStorage.setItem('branch:' + branch.businessId, branch.id)
  })
  function clear() {
    if (businessId.value)
      sessionStorage.removeItem('branch:' + businessId.value)
    token = ''
    user.value = undefined
    businessId.value = ''
    branches.value = []
    selected.value = undefined
    people.value = []
  }
  async function request(
    path: string,
    body?: object,
    retry = true,
  ): Promise<unknown> {
    const res = await fetch(base + path, {
      credentials: 'include',
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body instanceof FormData
          ? {}
          : { 'Content-Type': 'application/json' }),
        'X-RackLuno': '1',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body instanceof FormData ? body : JSON.stringify(body),
    })
    if (
      res.status === 401 &&
      retry &&
      (!path.startsWith('/auth/') ||
        path === '/auth/change-password' ||
        path === '/auth/logout-all')
    ) {
      await refresh()
      return request(path, body, false)
    }
    if (res.status === 402 && membership.value?.access.allowed)
      void checkAccess()
    if (!res.ok) throw new ApiError(res.status)
    return res.status === 204 ? undefined : res.json()
  }
  function refresh() {
    refreshing ??= request('/auth/refresh', {})
      .then((data) => {
        token = session.parse(data).accessToken
      })
      .finally(() => {
        refreshing = undefined
      })
    return refreshing
  }
  async function run(action: () => Promise<void>, login = false) {
    if (busy.value) return
    busy.value = true
    error.value = notice.value = ''
    try {
      await action()
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0
      if (status === 401) {
        clear()
        await navigateTo('/sign-in', { replace: true })
        if (login) error.value = 'Check your email and password.'
      } else if (status === 422)
        error.value = 'Your subscription branch limit has been reached.'
      else if (status === 409)
        error.value = 'A branch with that name already exists.'
      else if (status === 400) error.value = 'Check all fields and try again.'
      else if (status === 403 || status === 404)
        error.value = 'Access unavailable. Refresh permissions.'
      else error.value = 'Could not connect. Check your connection and retry.'
    } finally {
      busy.value = false
    }
  }
  const path = () => '/businesses/' + businessId.value
  async function load(
    preferred = selected.value?.id,
    business = businessId.value,
  ) {
    const data = profile.parse(await request('/me'))
    user.value = data
    businessId.value =
      data.memberships.find((m) => m.businessId === business)?.businessId ??
      data.memberships[0]?.businessId ??
      ''
    selected.value = undefined
    branches.value = []
    people.value = []
    if (!membership.value?.access.allowed) return
    branches.value = branch.array().parse(await request(path() + '/branches'))
    preferred ??=
      sessionStorage.getItem('branch:' + businessId.value) ?? undefined
    selected.value =
      branches.value.find((b) => b.id === preferred) ?? branches.value[0]
    if (membership.value.role === 'OWNER')
      people.value = staff.array().parse(await request(path() + '/staff'))
  }
  const reload = (business?: string) =>
    run(async () => {
      if (!token) await refresh()
      await load(selected.value?.id, business)
    })
  const login = (email: string, password: string) =>
    run(async () => {
      token = session.parse(
        await request('/auth/login', { email, password }),
      ).accessToken
      await navigateTo('/', { replace: true })
      await load()
    }, true)
  const logout = (all: boolean) =>
    run(async () => {
      await request(all ? '/auth/logout-all' : '/auth/logout', {})
      clear()
      await navigateTo('/sign-in', { replace: true })
    })
  const select = (id: string) =>
    run(async () => {
      selected.value = branch.parse(await request(path() + '/branches/' + id))
    })
  const create = (name: string, reason: string) =>
    run(async () => {
      const row = branch.parse(
        await request(path() + '/branches', { name, reason }),
      )
      await load(row.id)
      notice.value = 'Branch created.'
    })
  const assign = (userId: string, reason: string) =>
    run(async () => {
      await request(
        path() + '/branches/' + selected.value?.id + '/assignments',
        { userId, reason },
      )
      await load()
      notice.value = 'Branch access granted.'
    })

  async function checkAccess() {
    const previous = membership.value
    if (!user.value || busy.value) return
    try {
      const data = profile.parse(await floorRequest('/me'))
      if (!previous || user.value?.platformOwner) return
      const current = data.memberships.find(
        (m) => m.businessId === previous.businessId,
      )
      if (
        previous !== membership.value ||
        JSON.stringify(previous) === JSON.stringify(current)
      )
        return
      if (current && !current.access.allowed) {
        user.value = data
        selected.value = undefined
        branches.value = []
        people.value = []
      } else await reload()
    } catch {
      // Retry at the next interval or when connectivity returns.
    }
  }
  async function floorRequest(path: string, body?: object) {
    try {
      return await request(path, body)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clear()
        await navigateTo('/sign-in', { replace: true })
      }
      throw e
    }
  }
  return {
    enabled,
    checkAccess,
    floorRequest,
    reportIncident(event: BrowserIncident) {
      // Reporting is best effort and must never refresh or clear a session.
      void request('/monitoring/browser', event, false).catch(() => undefined)
    },
    socketToken: () => token,
    user,
    membership,
    people,
    branches,
    selected,
    busy,
    error,
    notice,
    reload,
    login,
    logout,
    select,
    create,
    assign,
  }
})
