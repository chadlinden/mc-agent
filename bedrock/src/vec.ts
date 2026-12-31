export interface Vec { x: number; y: number; z: number }
export const flat = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z)
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
/** Bedrock sends player positions at eye height; everything in this project uses feet. */
export const EYE = 1.62001
export const toFeet = (p: Vec): Vec => ({ x: p.x, y: p.y - EYE, z: p.z })
export const toEyes = (p: Vec): Vec => ({ x: p.x, y: p.y + EYE, z: p.z })
