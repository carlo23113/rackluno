import type {
  Incident,
  MonitoringSnapshot,
  BrowserIncident,
} from '@rackluno/shared'

export class Tracker {
  private readonly startedAt = new Date().toISOString()
  private requests = 0
  private failures = 0
  private slow = 0
  private elapsed = 0
  private browserErrors = 0
  private workerErrors = 0
  private incidents: Incident[] = []

  private record(event: Omit<Incident, 'lastSeen' | 'occurrences'>) {
    const { source, operation, kind, status } = event
    const index = this.incidents.findIndex(
      (item) =>
        item.source === source &&
        item.operation === operation &&
        item.kind === kind &&
        item.status === status,
    )
    const previous = index < 0 ? undefined : this.incidents.splice(index, 1)[0]
    const entry = {
      ...event,
      lastSeen: new Date().toISOString(),
      occurrences: (previous?.occurrences ?? 0) + 1,
    }
    this.incidents.unshift(entry)
    this.incidents.length = Math.min(50, this.incidents.length)
    console.error(JSON.stringify({ event: 'rackluno.incident', ...entry }))
  }

  http(
    operation: string,
    status: number,
    elapsedMs: number,
    reference: string,
    kind = 'Server error',
  ) {
    this.requests++
    this.elapsed += elapsedMs
    if (elapsedMs >= 1000) this.slow++
    if (status < 500) return
    this.failures++
    this.record({ source: 'API', operation, status, kind, reference })
  }

  browser({ portal, kind }: BrowserIncident, reference: string) {
    this.browserErrors++
    this.record({
      source: 'Browser',
      operation: portal,
      status: null,
      kind,
      reference,
    })
  }

  mailFailure(reference: string) {
    this.workerErrors++
    this.record({
      source: 'Worker',
      operation: 'Password reset',
      status: null,
      kind: 'Mail delivery failed',
      reference,
    })
  }

  snapshot(database: boolean): MonitoringSnapshot {
    return {
      startedAt: this.startedAt,
      observedAt: new Date().toISOString(),
      database,
      requests: this.requests,
      failures: this.failures,
      slow: this.slow,
      averageMs: Math.round(this.elapsed / Math.max(this.requests, 1)),
      browserErrors: this.browserErrors,
      incidents: [...this.incidents],
    }
  }
  metrics(database: boolean) {
    return [
      ['database_ready', 'gauge', Number(database)],
      ['process_uptime_seconds', 'gauge', Math.floor(process.uptime())],
      ['process_resident_memory_bytes', 'gauge', process.memoryUsage().rss],
      ['http_requests_total', 'counter', this.requests],
      ['http_errors_total', 'counter', this.failures],
      ['http_slow_total', 'counter', this.slow],
      ['http_duration_seconds_total', 'counter', this.elapsed / 1000],
      ['browser_errors_total', 'counter', this.browserErrors],
      ['worker_errors_total', 'counter', this.workerErrors],
    ]
      .map(
        ([name, type, value]) =>
          '# TYPE rackluno_' +
          name +
          ' ' +
          type +
          '\nrackluno_' +
          name +
          ' ' +
          value +
          '\n',
      )
      .join('')
  }
}
