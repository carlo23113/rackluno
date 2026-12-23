// External smoke check for a deployment or a scheduled runner. No credentials.
async function probe(path: string) {
  try {
    const url = new URL(process.env.NUXT_PUBLIC_API || 'http://localhost:3001')
    if (url.search || url.hash || url.username || url.password) throw Error()
    url.pathname = url.pathname.replace(/\/$/, '') + path
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    const body = (await response.json()) as { status?: string }
    if (response.status === 200 && body.status === 'ok') {
      console.log(path, 'ok')
      return
    }
  } catch {
    // Avoid printing the configured URL or the server response.
  }
  console.error(path, 'unavailable')
  process.exitCode = 1
}
await Promise.all([probe('/health'), probe('/ready')])
