import path from 'node:path'
import bedrock from 'bedrock-protocol'
import { createAuth } from './auth.ts'
import { loadConfig } from './config.ts'
import { findLanWorld } from './lan.ts'
import { Sidekick } from './sidekick.ts'

const config = loadConfig()
const auth = createAuth(config.botName, path.join(import.meta.dirname, '..', '.auth'), d => console.log(`\nSign in as the BOT's Microsoft account (not your own):\n  ${d.verification_uri}\n  code: ${d.user_code}\n`))
let current: any
let stopping = false

if (!config.lan && !config.worldHost && !config.realmInvite && !config.host) {
  console.error('Set LAN, WORLD_HOST, REALM_INVITE or HOST in bedrock/.env first (copy .env.example).')
  process.exit(1)
}

function pickSession(sessions: any[]) {
  const wanted = config.worldHost.toLowerCase()
  const describe = (s: any) => `${s.customProperties?.hostName ?? '?'} - ${s.customProperties?.worldName ?? '?'} (${s.customProperties?.version ?? '?'})`
  const found = sessions.find(s => s.customProperties?.hostName?.toLowerCase() === wanted)
  if (!found) throw new Error(`${config.worldHost} has no joinable world right now.${sessions.length ? ` Open worlds: ${sessions.map(describe).join('; ')}` : ''}`)
  console.log(`Joining ${describe(found)}`)
  return found
}

async function join(): Promise<void> {
  const lan = config.lan ? await findLanWorld(config.lan) : null
  return new Promise(resolve => {
    const target = lan ?? (config.host ? { host: config.host, port: config.port }
      : config.realmInvite ? { realms: { realmInvite: config.realmInvite } }
        : { world: { pickSession } })
    const client: any = bedrock.createClient({
      ...target, username: config.botName, profilesFolder: path.join(import.meta.dirname, '..', '.auth'),
      raknetBackend: 'jsp-raknet', viewDistance: 4, connectTimeout: 30000, conLog: console.log,
      authflow: auth.flow,
    } as any)
    current = client
    auth.attach(client)
    new Sidekick(client, config)
    client.on('play_status', (p: any) => { if (p.status.startsWith('failed')) console.error(`The world refused us: ${p.status}. "failed_client" means the game is newer than this bot; run: npm install bedrock-protocol@latest`) })
    client.on('kick', (p: any) => console.error(`The world sent us away: ${p.reason}${p.message ? ` (${p.message})` : ''}`))
    client.on('error', (e: Error) => { console.error(`[connection] ${e.message}`); if (!client.status) resolve() })
    client.on('close', () => resolve())
  })
}

process.on('SIGINT', () => {
  stopping = true
  try { current?.disconnect('Bye!') } catch { /* already gone */ }
  setTimeout(() => process.exit(0), 300)
})

while (!stopping) {
  await join().catch(e => console.error(`[connection] ${e.message?.split('\n')[0]}`))
  if (stopping) break
  console.log('Not in a world. Trying again in 30 seconds (Ctrl+C to quit).')
  await new Promise(r => setTimeout(r, 30000))
}
