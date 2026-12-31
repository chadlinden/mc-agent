export interface Config {
  lan: string
  follow: string
  kit: string[]
  worldHost: string; realmInvite: string; host: string; port: number
  botName: string; friends: string[]; apiKey: string; model: string
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const get = (key: string, fallback = '') => env[key]?.trim() || fallback
  return {
    lan: get('LAN'),
    follow: get('FOLLOW'),
    kit: get('KIT').split(',').map(s => s.trim()).filter(s => /^[a-z_]+$/.test(s)),
    worldHost: get('WORLD_HOST'), realmInvite: get('REALM_INVITE'),
    host: get('HOST'), port: Number(get('PORT', '19132')),
    botName: get('BOT_NAME', 'Sparky'),
    friends: get('FRIENDS').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    apiKey: get('ANTHROPIC_API_KEY'), model: get('AI_MODEL', 'claude-haiku-5-5'),
  }
}
