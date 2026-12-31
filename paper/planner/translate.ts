// The planners speak Bedrock; this server speaks Java.
const TO_JAVA: Record<string, string> = { fence_gate: 'oak_fence_gate', brick_block: 'bricks', hardened_clay: 'terracotta', grass_path: 'dirt_path', snow: 'snow_block', snow_layer: 'snow', stonecutter_block: 'stonecutter', dirt_with_roots: 'rooted_dirt' }
const TO_BEDROCK = Object.fromEntries(Object.entries(TO_JAVA).map(([a, b]) => [b, a]))
const CLIMB = ['east', 'west', 'south', 'north']; const FACE: Record<string, string> = { 2: 'north', 3: 'south', 4: 'west', 5: 'east' }

/** 'ladder ["facing_direction"=4]' -> 'ladder[facing=west]' */
export function toJava(block: string): string {
  if (/^\w+\[/.test(block)) return block // already Java
  const m = block.match(/^(\w+)(?: \[(.*)\])?$/); if (!m) throw new Error(`can't read block: ${block}`)
  const name = TO_JAVA[m[1]!] ?? m[1]!; const p: string[] = []
  for (const part of m[2]?.split(',') ?? []) {
    const [k, v] = part.replaceAll('"', '').split('=') as [string, string]
    if (k === 'weirdo_direction') p.push(`facing=${CLIMB[+v]}`)
    else if (k === 'facing_direction') p.push(`facing=${FACE[v]}`)
    else if (k === 'minecraft:cardinal_direction') p.push(`facing=${v}`)
    else if (k === 'upper_block_bit') p.push(`half=${v === 'true' ? 'upper' : 'lower'}`)
    else if (k === 'hanging') p.push(`hanging=${v}`)
    else if (k === 'persistent_bit') p.push(`persistent=${v}`)
    else throw new Error(`no Java word for ${k}`)
  }
  return p.length ? `${name}[${p.join(',')}]` : name
}

/** 'minecraft:white_bed[part=head]' -> 'bed' */
export function toBedrock(state: string): string {
  const name = state.replace(/^minecraft:/, '').replace(/\[.*/, '')
  if (/_bed$/.test(name)) return 'bed'
  if (/^(cave_air|void_air)$/.test(name)) return 'air'
  if (name === 'wall_torch') return 'torch'
  return TO_BEDROCK[name] ?? name
}

export const isWaterState = (s: string) => /^minecraft:(water|bubble_column|kelp|kelp_plant|seagrass|tall_seagrass)\b/.test(s) || /waterlogged=true/.test(s)

/** Things nature makes. Anything else was put there by a player or a structure, so Sparky keeps off it. */
const NATURAL = /^(air|cave_air|water|lava|bubble_column|kelp|kelp_plant|seagrass|tall_seagrass|sea_pickle|\w*coral\w*|grass_block|dirt|coarse_dirt|rooted_dirt|podzol|mycelium|mud|muddy_mangrove_roots|clay|sand|red_sand|gravel|suspicious_\w+|sandstone|red_sandstone|stone|granite|diorite|andesite|tuff|calcite|deepslate|dripstone_block|pointed_dripstone|bedrock|obsidian|magma_block|smooth_basalt|amethyst\w*|budding_amethyst|\w+_amethyst_bud|\w+_ore|infested_\w+|raw_\w+_block|snow|snow_block|powder_snow|ice|packed_ice|blue_ice|terracotta|(white|orange|yellow|red|brown|light_gray)_terracotta|\w+_log|\w+_leaves|\w+_sapling|mangrove_\w+|bamboo|bamboo_sapling|vine|cave_vines\w*|glow_lichen|glow_berries|spore_blossom|azalea|flowering_azalea|\w*moss_\w+|hanging_roots|\w*dripleaf\w*|short_grass|tall_grass|short_dry_grass|tall_dry_grass|fern|large_fern|bush|firefly_bush|leaf_litter|wildflowers|dead_bush|cactus|cactus_flower|sugar_cane|pumpkin|melon|sweet_berry_bush|lily_pad|dandelion|poppy|blue_orchid|allium|azure_bluet|\w+_tulip|oxeye_daisy|cornflower|lily_of_the_valley|torchflower|sunflower|lilac|rose_bush|peony|pink_petals|\w*eyeblossom|brown_mushroom|red_mushroom|\w*mushroom_block|mushroom_stem|bee_nest|cobweb|sculk\w*|resin_clump|pale_\w+|cobweb)$/
export const isNatural = (state: string) => NATURAL.test(state.replace(/^minecraft:/, '').replace(/\[.*/, ''))
