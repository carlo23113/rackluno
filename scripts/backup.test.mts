import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  archives,
  due,
  openArchive,
  retention,
  seal,
  source,
} from './backup.mjs'

const name = (date: Date) =>
  date.toISOString().replaceAll(':', '-') + '.rlbackup'

it('limits rotation to named archives and rejects unsafe retention settings', () => {
  const a = name(new Date(1)),
    b = name(new Date(2))
  expect(archives(['.running', a, '../' + a, 'other.rlbackup', b])).toEqual([
    b,
    a,
  ])
  expect(retention()).toBe(14)
  for (const value of ['0', '-1', 'Infinity', '1.1', ''])
    expect(() => retention(value)).toThrow()
})

it('catches up missed 3am runs once per local day', () => {
  const saved = name(new Date(2026, 11, 22, 4))
  expect(due(saved, new Date(2026, 11, 23, 2, 59))).toBe(false)
  expect(due(saved, new Date(2026, 11, 23, 3))).toBe(true)
  expect(due(saved, new Date(2026, 11, 24, 1))).toBe(true)
})

it('isolates databases and keeps the archive location stable across password changes', () => {
  const url = 'postgres://user:pw@localhost:5434/example'
  const { scope, env } = source(url)
  expect(env.PGOPTIONS).toContain('default_transaction_read_only=on')
  expect(source(url.replace('pw', 'new')).scope).toBe(scope)
  expect(source(url + '2').scope).not.toBe(scope)
  expect(() => source(url + '?schema=other')).toThrow()
  expect(() => source(url + '?host=other')).toThrow()
})

it('authenticates both the snapshot fingerprint and dump before restore', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rl-test-'))
  try {
    const original = join(dir, 'original'),
      file = join(dir, 'archive'),
      out = join(dir, 'out')
    const key = randomBytes(32),
      digest = randomBytes(32),
      data = randomBytes(150000)
    writeFileSync(original, data)
    await seal(original, file, key, digest)
    expect(await openArchive(file, out, key)).toEqual(digest)
    expect(readFileSync(out).equals(data)).toBe(true)
    await expect(openArchive(file, out, key)).rejects.toThrow()
    await expect(
      openArchive(file, out + 'wrong', randomBytes(32)),
    ).rejects.toThrow()
    const bytes = readFileSync(file)
    for (const pos of [16, 81, bytes.length - 1]) {
      const corrupted = Buffer.from(bytes)
      corrupted[pos] = corrupted[pos]! ^ 1
      writeFileSync(file, corrupted)
      await expect(openArchive(file, out + pos, key)).rejects.toThrow()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
