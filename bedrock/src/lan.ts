import { createRequire } from 'node:module'

/**
 * Minecraft 1.26.71 wraps LAN signalling replies in a "reliable" envelope (packet type 3) that nethernet 1.1.2
 * drops, so joining timed out. Layout seen on the wire: length u16, type u16, sender u64, reserved 8 bytes,
 * recipient u64, message id u64, sequence u64, then an ordinary discovery packet. The host repeats it until
 * acknowledged; we don't know the acknowledgement format, so repeats are ignored instead.
 */
export function unwrapReliableSignals(require: NodeJS.Require) {
  const { Client } = require('nethernet')
  if (Client.prototype.unwrapsReliable) return
  Client.prototype.unwrapsReliable = true
  const { decrypt, encrypt, calculateChecksum } = require('nethernet/src/crypto')
  const HEADER = 44
  const original = Client.prototype.processPacket
  Client.prototype.processPacket = function (packet: Buffer, from: unknown) {
    let inner: Buffer | undefined
    try {
      const plain: Buffer = decrypt(packet.subarray(32))
      if (plain.length > HEADER && plain.readUInt16LE(2) === 3 && calculateChecksum(plain).equals(packet.subarray(0, 32))) {
        const id = plain.subarray(4, HEADER).toString('hex')
        this.seenReliable ??= new Set()
        if (this.seenReliable.has(id)) return
        this.seenReliable.add(id)
        inner = plain.subarray(HEADER)
      }
    } catch { /* not for us; the original handler reports bad packets */ }
    return original.call(this, inner ? Buffer.concat([calculateChecksum(inner), encrypt(inner)]) : packet, from)
  }
}

/** Finds a Bedrock world open on the home network and returns the options to join it. The bot still signs in: worlds advertise
 * that they take self-signed players, but 1.26.71 refuses them with not_authenticated. */
export async function findLanWorld(host: string) {
  // Discovery loads raknet-native even when it isn't used. We don't build it, so give it an empty stand-in.
  const require = createRequire(import.meta.url)
  const id = require.resolve('raknet-native')
  require.cache[id] ??= { id, filename: id, loaded: true, exports: {} } as any
  unwrapReliableSignals(require)
  const bedrock = require('bedrock-protocol')
  const versions: Record<string, number> = require('bedrock-protocol/src/options').Versions

  const world = await bedrock.ping({ transport: 'nethernet', host, timeout: 10000 })
  console.log(`Found "${world.levelName}" hosted by ${world.motd} (${world.gameVersion})`)
  // Hotfixes such as 1.26.71 share a protocol number with the release they patch.
  const version = Object.keys(versions).find(v => versions[v] === world.protocol)
  if (!version) throw new Error(`No support yet for ${world.gameVersion} (protocol ${world.protocol}). Try: npm install bedrock-protocol@latest`)
  return { host, transport: 'nethernet', nethernet: { networkId: world.networkId, signalling: 'lan' }, version, skipPing: true }
}
