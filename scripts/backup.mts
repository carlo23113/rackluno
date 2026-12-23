import { spawn, spawnSync } from 'node:child_process'
import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto'
import {
  constants,
  openSync,
  closeSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'

const script = fileURLToPath(import.meta.url)
const root = dirname(dirname(script))
const base = { PATH: process.env.PATH, LC_ALL: 'C' }
const hash = (text: string | Buffer) =>
  createHash('sha256').update(text).digest()
const pattern = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.rlbackup$/
let stage = 'configuration'

export function retention(value = '14') {
  const count = Number(value)
  if (!Number.isSafeInteger(count) || count < 1) throw Error()
  return count
}
export function archives(names: string[]) {
  return names
    .filter((name) => pattern.test(name))
    .sort()
    .reverse()
}

export function source(value: string) {
  const url = new URL(value)
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    url.pathname.length < 2
  )
    throw Error()
  for (const [key, val] of url.searchParams) {
    if (key === 'schema' && val === 'public') continue
    if (
      key !== 'sslmode' ||
      !['require', 'disable', 'prefer', 'verify-full', 'verify-ca'].includes(
        val,
      )
    )
      throw Error()
  }
  const env = {
    ...base,
    PGHOST: url.hostname.replace(/^\[|\]$/g, ''),
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGPASSWORD: decodeURIComponent(url.password),
    PGSSLMODE: url.searchParams.get('sslmode') || 'prefer',
    PGCONNECT_TIMEOUT: '10',
    PGOPTIONS: '-c default_transaction_read_only=on',
  }
  if (!/^[\w.-]+$/.test(env.PGDATABASE)) throw Error()
  return {
    env,
    scope: hash(JSON.stringify([env.PGHOST, env.PGPORT, env.PGDATABASE]))
      .toString('hex')
      .slice(0, 16),
  }
}

function run(
  tool: string,
  args: string[],
  env: NodeJS.ProcessEnv = base,
  input?: string,
) {
  const result = spawnSync(tool, args, {
    env,
    input,
    encoding: 'utf8',
    timeout: 900000,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  if (result.status !== 0) {
    stage += ' (' + tool + ')'
    const reason = result.stderr?.match(
      /duplicate key|violates foreign key|violates check|conflicting key|does not exist|invalid byte sequence|not available|unrecognized parameter|unrecognized configuration parameter|permission denied|already exists|not supported|could not connect|invalid input syntax|syntax error|no space left|could not open|unsupported version/i,
    )
    if (reason) stage += ' ' + reason[0]
    throw Error()
  }
  return result.stdout
}

const psql = ['-XqAtw', '-v', 'ON_ERROR_STOP=1']
function fingerprint(env: NodeJS.ProcessEnv, snapshot?: string) {
  const start = snapshot ? "SET TRANSACTION SNAPSHOT '" + snapshot + "';" : ''
  const rows = run(
    'psql',
    psql,
    env,
    `
 BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
 ${start}
 SELECT 'rackluno' WHERE EXISTS (SELECT FROM pg_constraint WHERE conrelid='public."Reservation"'::regclass AND conname='reservation_no_overlap' AND convalidated)
 AND EXISTS (SELECT FROM pg_index WHERE indexrelid='public.one_unsettled_session'::regclass AND indisunique AND indisvalid)
 AND EXISTS (SELECT FROM pg_extension WHERE extname='btree_gist');
 SELECT json_build_array(migration_name,checksum) FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name COLLATE "C";
 SELECT format('SELECT json_build_array(%L,count(*)) FROM public.%I',tablename,tablename) FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE "C" \\gexec
 COMMIT;
 `,
  )
  if (
    !rows.startsWith('rackluno\n') ||
    !rows.includes('["Business",') ||
    !rows.includes('["Receipt",')
  )
    throw Error()
  return hash(rows)
}

// Keep the exporting transaction open while both readers import its snapshot.
async function dump(env: NodeJS.ProcessEnv, file: string) {
  stage = 'source snapshot'
  const holder = spawn('psql', psql, { env, stdio: ['pipe', 'pipe', 'ignore'] })
  const exited = once(holder, 'close').catch(() => [])
  holder.stdin.on('error', () => holder.kill())
  const lines = createInterface({ input: holder.stdout })
  const timeout = setTimeout(() => holder.kill(), 30000)
  try {
    holder.stdin.write(
      'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();\n',
    )
    const { value: id } = await lines[Symbol.asyncIterator]().next()
    clearTimeout(timeout)
    if (!id || !/^([A-Fa-f0-9]+-){2}\d+$/.test(id)) throw Error()
    stage = 'source schema and row counts'
    const digest = fingerprint(env, id)
    stage = 'read-only dump'
    const args = [
      '-w',
      '-Fc',
      '--no-owner',
      '--no-privileges',
      '--snapshot=' + id,
    ]
    // Compose's server may have newer catalog fields than the host pg_dump.
    const dockerEnv = {
      ...base,
      HOME: homedir(),
      PATH: join(homedir(), '.docker/bin') + ':' + base.PATH,
    }
    const container = 'rackluno-postgres-1'
    const compose =
      env.PGHOST === '127.0.0.1' &&
      env.PGPORT === '5434' &&
      env.PGUSER === 'rackluno' &&
      env.PGDATABASE === 'rackluno' &&
      spawnSync('docker', ['port', container, '5432/tcp'], {
        env: dockerEnv,
        encoding: 'utf8',
        timeout: 10000,
      }).stdout?.trim() === '127.0.0.1:5434'
    if (compose) {
      const fd = openSync(file, 'wx', 0o600)
      try {
        const result = spawnSync(
          'docker',
          [
            'exec',
            '-e',
            'PGOPTIONS=-c default_transaction_read_only=on',
            container,
            'pg_dump',
            '-U',
            'rackluno',
            '-d',
            'rackluno',
            ...args,
          ],
          { env: dockerEnv, stdio: ['ignore', fd, 'pipe'], timeout: 900000 },
        )
        if (result.status !== 0) throw Error()
      } finally {
        closeSync(fd)
      }
    } else run('pg_dump', [...args, '-f', file], env)
    return digest
  } finally {
    clearTimeout(timeout)
    holder.stdin.end()
    await exited
  }
}

export async function seal(
  file: string,
  out: string,
  key: Buffer,
  digest: Buffer,
) {
  const nonce = randomBytes(12)
  const header = Buffer.concat([Buffer.from('RL01'), nonce, digest, hash(key)])
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(header)
  writeFileSync(out, header, { flag: 'wx', mode: 0o600 })
  await pipeline(
    createReadStream(file),
    cipher,
    createWriteStream(out, { flags: 'a' }),
  )
  writeFileSync(out, cipher.getAuthTag(), { flag: 'a', flush: true })
}

export async function openArchive(file: string, out: string, key: Buffer) {
  const size = statSync(file).size
  if (size <= 96) throw Error()
  const header = await slice(file, 0, 79)
  const tag = await slice(file, size - 16, size - 1)
  if (
    header.toString('ascii', 0, 4) !== 'RL01' ||
    !hash(key).equals(header.subarray(48))
  )
    throw Error()
  const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(4, 16))
  decipher.setAAD(header)
  decipher.setAuthTag(tag)
  await pipeline(
    createReadStream(file, { start: 80, end: size - 17 }),
    decipher,
    createWriteStream(out, { flags: 'wx', mode: 0o600 }),
  )
  return header.subarray(16, 48)
}
async function slice(file: string, start: number, end: number) {
  const chunks: Buffer[] = []
  for await (const chunk of createReadStream(file, { start, end }))
    chunks.push(chunk)
  return Buffer.concat(chunks)
}

function restore(tmp: string, file: string, digest: Buffer) {
  stage = 'temporary cluster initialization'
  const data = join(tmp, 'data')
  const ctl = ['-D', data, '-w']
  run('initdb', [
    '-D',
    data,
    '-U',
    'restore_check',
    '--locale=C',
    '-E',
    'UTF8',
    '--auth-local=trust',
    '--auth-host=reject',
  ])
  // Only a private socket exists. Never pass source connection settings to restore tools.
  const local = {
    ...base,
    PGHOST: tmp,
    PGUSER: 'restore_check',
    PGDATABASE: 'postgres',
    PGPORT: '5432',
  }
  stage = 'temporary cluster startup'
  try {
    run('pg_ctl', [
      ...ctl,
      '-l',
      join(tmp, 'server.log'),
      '-o',
      '-k ' +
        tmp +
        " -c listen_addresses='' -c unix_socket_permissions=0700 -p 5432",
      'start',
    ])
    stage = 'isolated restore'
    run(
      'pg_restore',
      [
        '-w',
        '--single-transaction',
        '--exit-on-error',
        '--no-owner',
        '--no-privileges',
        '-d',
        'postgres',
        file,
      ],
      local,
    )
    stage = 'restored schema, migrations and row counts'
    if (!fingerprint(local).equals(digest)) throw Error()
  } finally {
    if (existsSync(join(data, 'postmaster.pid')))
      run('pg_ctl', [...ctl, '-m', 'fast', 'stop'])
  }
}

const label = 'com.rackluno.backup'
const domain = 'gui/' + process.getuid?.()
const service = domain + '/' + label
function schedule(install: boolean) {
  stage = 'macOS LaunchAgent setup'
  if (process.platform !== 'darwin') throw Error()
  const dir = join(homedir(), 'Library', 'LaunchAgents')
  const plist = join(dir, label + '.plist')
  const log = join(homedir(), 'Library', 'Logs', label + '.log')
  const xml = (value: string) =>
    value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
  const marker = '<!-- RackLuno ' + xml(script) + ' -->'
  if (existsSync(plist)) {
    if (!readFileSync(plist, 'utf8').includes(marker)) throw Error()
    const current = spawnSync('launchctl', ['print', service], {
      encoding: 'utf8',
    })
    if (current.stdout?.includes('state = running')) throw Error()
    if (current.status === 0) run('launchctl', ['bootout', service])
    rmSync(plist)
  }
  if (!install) return
  mkdirSync(dir, { recursive: true })
  mkdirSync(dirname(log), { recursive: true })
  writeFileSync(
    plist,
    `<?xml version="1.0" encoding="UTF-8"?>
${marker}
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>--experimental-strip-types</string><string>${xml(script)}</string><string>scheduled</string></array>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>3600</integer>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
<key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>0</integer></dict>
<key>StandardOutPath</key><string>${xml(log)}</string>
<key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>`,
    { flag: 'wx' },
  )
  run('plutil', ['-lint', plist])
  run('launchctl', ['bootstrap', domain, plist])
  console.log('Scheduled daily at 03:00 local time.')
}

export function due(name: string, now: Date) {
  const cutoff = new Date(now)
  cutoff.setHours(3, 0, 0, 0)
  if (now < cutoff) cutoff.setDate(cutoff.getDate() - 1)
  return name < cutoff.toISOString().replaceAll(':', '-')
}

async function main() {
  process.umask(0o077)
  const [action, id, target] = process.argv.slice(2)
  if (action === 'backup:install' || action === 'backup:uninstall')
    return schedule(action === 'backup:install')
  const envFile = join(root, '.env')
  if (existsSync(envFile)) process.loadEnvFile(envFile)
  const { env, scope } = source(process.env.DATABASE_URL || '')
  const dir = join(
    resolve(
      process.env.BACKUP_DIR ||
        join(homedir(), '.local/share/rackluno/backups'),
    ),
    scope,
  )
  const keyFile = resolve(
    process.env.BACKUP_KEY_FILE ||
      join(homedir(), '.config/rackluno/backup.key'),
  )
  const keep = retention(process.env.BACKUP_RETENTION)
  const saving = action === 'backup' || action === 'scheduled'
  const exporting = action === 'restore:export'
  if (
    !saving &&
    !exporting &&
    action !== 'restore:test' &&
    action !== 'backup:status'
  )
    throw Error()
  if (exporting && (!id || !target)) throw Error()
  if (saving) mkdirSync(dir, { recursive: true })
  stage = 'backup location'
  const list = existsSync(dir) ? archives(readdirSync(dir)) : []
  const latest = list[0]
  if (
    action === 'scheduled' &&
    latest &&
    !existsSync(join(dir, 'failed')) &&
    !due(latest, new Date())
  )
    return
  if (action === 'backup:status') {
    const loaded =
      process.platform === 'darwin' &&
      spawnSync('launchctl', ['print', service]).status === 0
    console.log(
      'macOS schedule loaded',
      loaded,
      '\nDirectory',
      dir,
      '\nArchives',
      list.length,
      '\nLatest',
      latest || 'none',
    )
    stage = 'missing or stale backup, failed run or unavailable key'
    if (
      !latest ||
      Date.now() - statSync(join(dir, latest)).mtimeMs > 26 * 3600000 ||
      existsSync(join(dir, 'failed')) ||
      !existsSync(keyFile) ||
      statSync(keyFile).mode & 0o077 ||
      !hash(readFileSync(keyFile)).equals(
        await slice(join(dir, latest), 48, 79),
      )
    )
      throw Error()
    return
  }
  const lock = join(dir, '.running')
  stage = 'exclusive backup lock'
  mkdirSync(lock)
  const partial = join(lock, 'pending')
  const failed = join(dir, 'failed')
  let tmp = ''
  try {
    stage = 'private key'
    if (saving && !latest && !existsSync(keyFile)) {
      mkdirSync(dirname(keyFile), { recursive: true })
      writeFileSync(keyFile, randomBytes(32), {
        flag: 'wx',
        mode: 0o600,
        flush: true,
      })
    }
    if (statSync(keyFile).mode & 0o077) throw Error()
    const key = readFileSync(keyFile)
    if (key.length !== 32) throw Error()
    if (
      saving &&
      latest &&
      !hash(key).equals(await slice(join(dir, latest), 48, 79))
    )
      throw Error()
    stage = 'private workspace'
    tmp = mkdtempSync('/tmp/rackluno-')
    const file = join(tmp, 'data.dump')
    const name = saving
      ? new Date().toISOString().replaceAll(':', '-') + '.rlbackup'
      : id || latest
    if (
      !name ||
      (!saving && !list.includes(name)) ||
      (saving && latest && name <= latest)
    )
      throw Error()
    if (saving) {
      const digest = await dump(env, file)
      stage = 'archive encryption'
      await seal(file, partial, key, digest)
      rmSync(file)
    }
    stage = 'archive authentication'
    const expected = await openArchive(
      saving ? partial : join(dir, name),
      file,
      key,
    )
    restore(tmp, file, expected)
    if (saving) {
      stage = 'publication and retention'
      renameSync(partial, join(dir, name))
      for (const old of list.slice(keep - 1)) rmSync(join(dir, old))
      rmSync(failed, { force: true })
    }
    if (exporting && target) {
      stage = 'export to a new file'
      copyFileSync(file, target, constants.COPYFILE_EXCL)
    }
    console.log(new Date().toISOString(), 'Restore verified', name)
  } catch (error) {
    if (saving) writeFileSync(failed, new Date().toISOString() + ' ' + stage)
    throw error
  } finally {
    if (tmp && !existsSync(join(tmp, 'data', 'postmaster.pid')))
      rmSync(tmp, { recursive: true, force: true })
    rmSync(lock, { recursive: true, force: true })
  }
}
if (process.argv[1] && resolve(process.argv[1]) === script) {
  main().catch(() => {
    console.error(
      new Date().toISOString(),
      'RackLuno backup operation failed during',
      stage,
    )
    process.exitCode = 1
  })
}
