import 'dotenv/config'
import { expect } from 'vitest'
import { branch, session, profile } from '@rackluno/shared'
export const base = process.env.NUXT_PUBLIC_API ?? 'http://localhost:3001'
export function send(path: string, token = '', body?: object, cookie = '') {
  return fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-RackLuno': '1',
      Origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
      Authorization: 'Bearer ' + token,
      Cookie: cookie,
    },
    body: JSON.stringify(body),
  })
}
export async function login(name: string) {
  const response = await send('/auth/login', '', {
    email: name + '@rackluno.test',
    password: process.env.DEMO_PASSWORD,
  })
  expect(response.status).toBe(200)
  const token = session.parse(await response.json()).accessToken
  const business = profile.parse(await (await send('/me', token)).json())
    .memberships[0]!
  const path = '/businesses/' + business.businessId
  const rows = branch
    .array()
    .parse(await (await send(path + '/branches', token)).json())
  return {
    path,
    token,
    rows,
    cookie: response.headers.get('set-cookie')!.split(';')[0]!,
  }
}
export type Login = Awaited<ReturnType<typeof login>>
