import crypto from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const encode = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')

/**
 * Minecraft has two sign-in routes: the old certificate chain and the newer multiplayer token. New accounts can be
 * refused by the old one (401) and accepted by the new one, but bedrock-protocol insists on both. When only the
 * new one works, we log in with that alone.
 */
export function createAuth(profile: string, folder: string, onCode: (d: any) => void) {
  const signedIn = path.join(folder, 'signed-in')
  const { Authflow, Titles } = require('prismarine-auth')
  const flow = new Authflow(profile, folder, { authTitle: Titles.MinecraftNintendoSwitch, deviceType: 'Nintendo', flow: 'live' }, (d: any) => {
    if (existsSync(signedIn) && !process.env.SIGN_IN) {
      console.error("Microsoft won't renew this account's sign-in. It may be locked: check it in a browser at https://account.microsoft.com. Stopping, since retrying can only make that worse. To sign in again: SIGN_IN=1 npm start")
      process.exit(1)
    }
    onCode(d)
  })
  let tokenOnly = false
  flow.getMinecraftBedrockToken = async (publicKey: string, options: any = {}) => {
    const token = await flow.getMinecraftBedrockMultiplayerToken(publicKey, options)
    mkdirSync(folder, { recursive: true }); writeFileSync(signedIn, '')
    try {
      const chain = await flow.getMinecraftBedrockChain(publicKey)
      tokenOnly = false
      return { chain, token }
    } catch (e) {
      if (!String((e as Error).message).startsWith('401')) throw e
      tokenOnly = true
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
      const hash = crypto.createHash('md5').update(`pocket-auth-1-xuid:${claims.xid}`).digest()
      hash[6] = (hash[6]! & 0x0f) | 0x30; hash[8] = (hash[8]! & 0x3f) | 0x80
      const id = hash.toString('hex').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5')
      // bedrock-protocol reads our own name out of chain[1]. This stand-in stays local: see attach().
      return { chain: ['', `.${encode({ extraData: { displayName: claims.xname, identity: id, XUID: claims.xid } })}.`], token }
    }
  }
  return {
    flow,
    /** Never send the local stand-in to a server. */
    attach(client: any) { client.prependListener('session', () => { if (tokenOnly) client.accessToken = [] }) },
  }
}
