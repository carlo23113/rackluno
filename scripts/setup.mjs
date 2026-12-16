import { randomBytes } from 'node:crypto'
import { writeFileSync, readFileSync } from 'node:fs'
const secret = () => randomBytes(32).toString('hex')
const password = secret()
const env = readFileSync('.env.example', 'utf8')
  .replace('POSTGRES_PASSWORD=', 'POSTGRES_PASSWORD=' + password)
  .replace('YOUR_PASSWORD', password)
  .replace('JWT_SECRET=', 'JWT_SECRET=' + secret())
  .replace('DEMO_PASSWORD=', 'DEMO_PASSWORD=' + secret())
try {
  writeFileSync('.env', env, { flag: 'wx', mode: 0o600 })
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.info('Keeping existing .env')
}
