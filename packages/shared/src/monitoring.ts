import { z } from 'zod'

export const browserIncident = z.strictObject({
  portal: z.enum(['Platform', 'Tenant']),
  kind: z.enum(['Vue error', 'Browser error', 'Unhandled rejection']),
})
export type BrowserIncident = z.infer<typeof browserIncident>
const count = z.int().nonnegative()
const incident = z.strictObject({
  source: z.enum(['API', 'Browser', 'Worker']),
  operation: z.string().max(240),
  kind: z.string().max(64),
  status: z.int().nullable(),
  lastSeen: z.iso.datetime(),
  reference: z.uuid(),
  occurrences: count,
})
export type Incident = z.infer<typeof incident>
export const monitoringSnapshot = z.strictObject({
  startedAt: z.iso.datetime(),
  observedAt: z.iso.datetime(),
  database: z.boolean(),
  requests: count,
  failures: count,
  slow: count,
  averageMs: count,
  browserErrors: count,
  incidents: incident.array().max(50),
})
export type MonitoringSnapshot = z.infer<typeof monitoringSnapshot>
