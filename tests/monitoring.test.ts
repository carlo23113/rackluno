import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { Tracker } from '../apps/api/src/monitoring/tracker'
import { monitoringSnapshot } from '@rackluno/shared'

afterEach(() => {
  vi.restoreAllMocks()
})

it('counts completed requests, groups server errors and separates browser and background failures', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const tracker = new Tracker()
  const reference = randomUUID()
  tracker.http('/ready', 200, 20, randomUUID())
  tracker.http('/platform', 403, 980, randomUUID())
  tracker.http('/ready', 503, 1000, randomUUID())
  tracker.http('/ready', 503, 2000, reference)
  tracker.browser({ portal: 'Tenant', kind: 'Browser error' }, randomUUID())
  tracker.mailFailure(randomUUID())
  const snapshot = monitoringSnapshot.parse(tracker.snapshot(false))
  expect(snapshot).toMatchObject({
    requests: 4,
    failures: 2,
    slow: 2,
    averageMs: 1000,
    browserErrors: 1,
    database: false,
  })
  expect(snapshot.incidents.map((entry) => entry.source)).toEqual([
    'Worker',
    'Browser',
    'API',
  ])
  expect(snapshot.incidents[2]).toMatchObject({ occurrences: 2, reference })
  expect(logged).toHaveBeenCalledTimes(4)
  const metrics = tracker.metrics(false)
  expect(metrics).toContain('rackluno_http_duration_seconds_total 4\n')
  expect(metrics).toContain('rackluno_database_ready 0\n')
  expect(metrics).not.toContain(reference)
})

it('bounds incident memory while preserving cumulative counters', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const tracker = new Tracker()
  for (let i = 0; i < 60; i++) tracker.http('/route' + i, 500, 2, randomUUID())
  const snapshot = tracker.snapshot(true)
  expect(snapshot.incidents).toHaveLength(50)
  expect(snapshot.incidents[0]?.operation).toBe('/route59')
  expect(snapshot.failures).toBe(60)
})
