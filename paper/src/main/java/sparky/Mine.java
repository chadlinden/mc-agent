package sparky;

import com.google.gson.*;
import java.util.*;
import net.kyori.adventure.text.Component;
import org.bukkit.*;
import org.bukkit.block.*;
import org.bukkit.block.data.BlockData;
import org.bukkit.attribute.Attribute;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.entity.minecart.StorageMinecart;
import org.bukkit.inventory.*;
import org.bukkit.util.Vector;

/** A working mine: a crew that digs its tunnels, and a cart that takes what they find up to the storehouse. */
final class Mine {
    private static final int SEND_AFTER = 1200, SEND_AT = 6, LIMIT = 1600; // ticks or stacks before the cart leaves; ticks before a stuck cart is helped
    private static final BlockFace[] AROUND = {BlockFace.UP, BlockFace.DOWN, BlockFace.NORTH, BlockFace.SOUTH, BlockFace.EAST, BlockFace.WEST};
    private static final ItemStack PICK = new ItemStack(Material.NETHERITE_PICKAXE);
    private static final List<String> BEST = List.of("diamond", "emerald", "raw_gold", "raw_iron", "lapis_lazuli", "redstone", "coal", "raw_copper");
    private record Branch(int x, int z, int dx, int dz, int from, int to) { }
    private record Level(int[] stop, List<Branch> branches) { }
    enum Run { WAITING, UP, UNLOADING, DOWN }

    final String id; private final Sparky plugin; final World world; private final int[] top; private final Vector up; private final List<int[]> barrels = new ArrayList<>(); private final List<Level> levels = new ArrayList<>();
    private final List<ItemStack> pile = new ArrayList<>(); private final List<IronGolem> crew = new ArrayList<>(); private final Set<Long> held = new HashSet<>(); final Map<String, Integer> found = new TreeMap<>();
    int level, branch, reach, delivered; private final int pace; boolean paused, full; private int tick, since, ride; private StorageMinecart cart; Run run = Run.WAITING;

    Mine(Sparky plugin, String id, World world, JsonObject m, YamlConfiguration c) {
        this.plugin = plugin; pace = Math.max(1, plugin.getConfig().getInt("mine-ticks-per-block", 30)); delivered = c.getInt("mine.delivered"); this.id = id; this.world = world; top = point(m.getAsJsonObject("top")); JsonArray u = m.getAsJsonArray("up"); up = new Vector(u.get(0).getAsInt(), 0, u.get(1).getAsInt());
        m.getAsJsonArray("barrels").forEach(b -> barrels.add(point(b.getAsJsonObject())));
        for (JsonElement e : m.getAsJsonArray("levels")) { JsonObject l = e.getAsJsonObject(); List<Branch> bs = new ArrayList<>(); for (JsonElement f : l.getAsJsonArray("branches")) { JsonObject b = f.getAsJsonObject(); bs.add(new Branch(n(b, "x"), n(b, "z"), n(b, "dx"), n(b, "dz"), n(b, "from"), n(b, "to"))); } levels.add(new Level(point(l.getAsJsonObject("stop")), bs)); }
        level = c.getInt("mine.level"); branch = c.getInt("mine.branch"); reach = c.getInt("mine.reach"); paused = c.getBoolean("mine.paused"); var f = c.getConfigurationSection("mine.found"); if (f != null) for (String k : f.getKeys(false)) found.put(k, f.getInt(k));
    }
    private static int n(JsonObject o, String k) { return o.get(k).getAsInt(); }
    private static int[] point(JsonObject o) { return new int[] {n(o, "x"), n(o, "y"), n(o, "z")}; }
    void remember(YamlConfiguration c) { c.set("mine.level", level); c.set("mine.branch", branch); c.set("mine.reach", reach); c.set("mine.paused", paused); c.set("mine.delivered", delivered); c.set("mine.found", null); found.forEach((k, v) -> c.set("mine.found." + k, v)); }
    boolean finished() { return level >= levels.size(); }
    private int[] stop() { return levels.get(Math.min(level, levels.size() - 1)).stop; }

    String report() {
        StringBuilder s = new StringBuilder(); found.entrySet().stream().sorted(java.util.Comparator.comparingInt((Map.Entry<String, Integer> e) -> { int i = BEST.indexOf(e.getKey()); return i < 0 ? 99 : i; })).forEach(e -> s.append(s.isEmpty() ? "" : ", ").append(e.getValue()).append(" ").append(e.getKey().replace('_', ' ')));
        int all = levels.stream().mapToInt(l -> l.branches.size()).sum(), done = branch; for (int i = 0; i < Math.min(level, levels.size()); i++) done += levels.get(i).branches.size();
        return (finished() ? "The mine is dug out. " : (paused ? "The mine is stopped. " : full ? "The storehouse is full, so the crew is waiting. " : "The crew is digging at height " + (stop()[1]) + ". ") + "Tunnels done: " + done + " of " + all + ". ") + "Found so far: " + (s.isEmpty() ? "nothing yet" : s + ". In the storehouse so far: " + delivered + " items") + ".";
    }

    // ---- keeping the right places loaded
    private void hold() {
        Set<Long> want = new HashSet<>(); int[] s = levels.get(levels.size() - 1).stop; int far = Math.abs(s[0] - top[0]) + Math.abs(s[2] - top[2]);
        for (int i = -8; i <= far + 8; i += 8) want.add(Chunk.getChunkKey((top[0] - up.getBlockX() * i) >> 4, (top[2] - up.getBlockZ() * i) >> 4));
        for (int[] b : barrels) want.add(Chunk.getChunkKey(b[0] >> 4, b[2] >> 4));
        if (!finished()) { Branch b = levels.get(level).branches.get(branch); int d = Math.max(reach, b.from); for (int o = -8; o <= 8; o += 8) { want.add(Chunk.getChunkKey((b.x + b.dx * d + o) >> 4, (b.z + b.dz * d) >> 4)); want.add(Chunk.getChunkKey((b.x + b.dx * d) >> 4, (b.z + b.dz * d + o) >> 4)); } }
        held.removeIf(k -> { if (want.contains(k)) return false; world.removePluginChunkTicket((int) (long) k, (int) (k >> 32), plugin); return true; });
        for (long k : want) if (held.add(k)) world.addPluginChunkTicket((int) k, (int) (k >> 32), plugin);
    }
    void close(boolean keep) {
        if (keep) { if (alive()) { for (ItemStack i : cart.getInventory()) if (i != null) pile.add(i); } store(pile); }
        if (cart != null) cart.remove(); cart = null; crew.forEach(Entity::remove); crew.clear();
        for (long k : held) world.removePluginChunkTicket((int) k, (int) (k >> 32), plugin); held.clear();
    }

    void tick() {
        tick++; if (paused && run == Run.WAITING && pile.isEmpty()) { if (!held.isEmpty()) close(true); return; }
        if (finished() && run == Run.WAITING && pile.isEmpty()) { if (!held.isEmpty()) { close(true); plugin.say(report()); } return; }
        if (tick % 20 == 1) hold();
        for (long k : held) if (!world.isChunkLoaded((int) k, (int) (k >> 32))) return;
        if (tick % 10 == 0) people();
        if (tick % pace == 0 && !paused && !finished() && !full && pile.size() < 27) dig();
        haul();
    }

    // ---- the crew
    private void people() {
        crew.removeIf(g -> !g.isValid()); int[] h = head();
        if (finished() || paused) return;
        while (crew.size() < 2) { IronGolem g = world.spawn(new Location(world, h[0] + 0.5, h[1], h[2] + 0.5), IronGolem.class, e -> { e.setPersistent(false); e.setRemoveWhenFarAway(false); e.setInvulnerable(true); e.addScoreboardTag("sparky-" + id); e.customName(Component.text(crew.isEmpty() ? "Rusty" : "Bolt")); e.getAttribute(Attribute.SCALE).setBaseValue(0.4); e.getAttribute(Attribute.MOVEMENT_SPEED).setBaseValue(0.25); }); Bukkit.getMobGoals().removeAllGoals(g); crew.add(g); }
        for (int i = 0; i < crew.size(); i++) { IronGolem g = crew.get(i); Branch b = levels.get(level).branches.get(branch); Location to = new Location(world, h[0] + 0.5 - b.dx * (1 + i), h[1], h[2] + 0.5 - b.dz * (1 + i)); double d = g.getLocation().distance(to); if (d > 14) g.teleport(to); else if (d > 0.8) g.getPathfinder().moveTo(to, 1); if (i == 0) g.lookAt(h[0] + 0.5, h[1] + 0.5, h[2] + 0.5); }
    }
    private int[] head() { if (finished()) return stop(); Branch b = levels.get(level).branches.get(branch); int d = Math.max(reach, b.from); return new int[] {b.x + b.dx * d, levels.get(level).stop[1], b.z + b.dz * d}; }

    private void next() { reach = 0; if (++branch >= levels.get(level).branches.size()) { if (level + 1 < levels.size()) plugin.say("The crew finished a level and is heading deeper."); branch = 0; level++; } }
    private void dig() {
        Branch b = levels.get(level).branches.get(branch); reach = Math.max(reach, b.from); if (reach > b.to) { next(); return; }
        int[] h = head(); Block low = world.getBlockAt(h[0], h[1], h[2]), high = low.getRelative(0, 1, 0);
        if (!mineable(low) || !mineable(high)) { next(); return; } // somebody's building, or something the crew shouldn't break
        BlockFace ahead = face(b.dx, b.dz), back = ahead.getOppositeFace(); List<Block> ore = new ArrayList<>();
        for (Block c : List.of(high, low)) {
            for (BlockFace f : AROUND) { Block s = c.getRelative(f); if (s.equals(low) || s.equals(high) || f == back) continue; if (isOre(s)) ore.add(s); else if (s.isLiquid() || (f != ahead && (!s.isSolid() || s.getType().hasGravity()) && natural(s))) s.setBlockData(rock(s), false); }
            take(c, Material.AIR.createBlockData());
        }
        for (Block o : ore) vein(o);
        if (reach % 7 == 0) low.setBlockData(Material.TORCH.createBlockData(), false);
        if (!crew.isEmpty()) crew.getFirst().playEffect(EntityEffect.ENTITY_ATTACK);
        reach++;
    }
    /** Digs out a whole vein, packing the holes with rock so nothing leaks in. */
    private void vein(Block start) {
        if (!isOre(start)) return; Deque<Block> todo = new ArrayDeque<>(List.of(start)); Set<Block> seen = new HashSet<>(todo); String what = start.getType().name(); int n = 0;
        while (!todo.isEmpty() && n < 40) { Block o = todo.poll(); n++; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { Block s = o.getRelative(x, y, z); if (world.isChunkLoaded(s.getX() >> 4, s.getZ() >> 4) && isOre(s) && seen.add(s)) todo.add(s); } take(o, rock(o)); }
        if (what.contains("DIAMOND")) plugin.say("The crew found diamonds!"); else if (what.contains("EMERALD")) plugin.say("The crew found emeralds!");
    }
    private void take(Block b, BlockData with) {
        Material m = b.getType(); if (isOre(b)) for (ItemStack i : b.getDrops(PICK)) { found.merge(i.getType().getKey().getKey(), i.getAmount(), Integer::sum); add(i); }
        if (m.isSolid()) { world.playSound(b.getLocation(), b.getBlockData().getSoundGroup().getBreakSound(), 0.6f, 0.9f); world.spawnParticle(Particle.BLOCK, b.getLocation().add(0.5, 0.5, 0.5), 12, 0.3, 0.3, 0.3, b.getBlockData()); }
        b.setBlockData(with, false);
    }
    private void add(ItemStack i) { for (ItemStack p : pile) if (p.isSimilar(i) && p.getAmount() < p.getMaxStackSize()) { int k = Math.min(i.getAmount(), p.getMaxStackSize() - p.getAmount()); p.setAmount(p.getAmount() + k); i.setAmount(i.getAmount() - k); if (i.getAmount() == 0) return; } pile.add(i.clone()); }

    static boolean isOre(Block b) { String n = b.getType().name(); return n.endsWith("_ORE") || n.startsWith("RAW_") && n.endsWith("_BLOCK"); }
    private static final Set<Material> ROCK = EnumSet.of(Material.STONE, Material.DEEPSLATE, Material.GRANITE, Material.DIORITE, Material.ANDESITE, Material.TUFF, Material.CALCITE, Material.DIRT, Material.GRAVEL, Material.SAND, Material.CLAY, Material.SANDSTONE, Material.SMOOTH_BASALT, Material.AMETHYST_BLOCK, Material.DRIPSTONE_BLOCK, Material.POINTED_DRIPSTONE, Material.MAGMA_BLOCK, Material.OBSIDIAN, Material.COBBLESTONE, Material.COBBLED_DEEPSLATE, Material.INFESTED_STONE, Material.INFESTED_DEEPSLATE, Material.MOSS_BLOCK, Material.MOSS_CARPET, Material.ROOTED_DIRT, Material.GLOW_LICHEN, Material.STONE_BRICKS, Material.DEEPSLATE_BRICKS);
    private static boolean natural(Block b) { return b.getType().isAir() || b.isLiquid() || ROCK.contains(b.getType()) || Set.of("CAVE_VINES", "CAVE_VINES_PLANT", "VINE", "SEAGRASS", "KELP", "SHORT_GRASS", "HANGING_ROOTS", "SPORE_BLOSSOM", "AZALEA", "FLOWERING_AZALEA", "SCULK_VEIN").contains(b.getType().name()); }
    private static boolean mineable(Block b) { return isOre(b) || natural(b); }
    private static BlockData rock(Block b) { return (b.getY() > 0 ? Material.COBBLESTONE : Material.COBBLED_DEEPSLATE).createBlockData(); }
    private static BlockFace face(int dx, int dz) { return dx > 0 ? BlockFace.EAST : dx < 0 ? BlockFace.WEST : dz > 0 ? BlockFace.SOUTH : BlockFace.NORTH; }

    // ---- the cart
    boolean owns(Entity e) { return e.equals(cart) || crew.contains(e); }
    private boolean alive() { return cart != null && cart.isValid(); }
    private Location middle(int[] p) { return new Location(world, p[0] + 0.5, p[1] + 0.0625, p[2] + 0.5); }
    private void put(int[] p) { if (!alive()) { cart = world.spawn(middle(p), StorageMinecart.class, c -> { c.setPersistent(false); c.addScoreboardTag("sparky-" + id); c.customName(Component.text("Ore cart")); c.setSlowWhenEmpty(false); }); } cart.setVelocity(new Vector()); cart.teleport(middle(p)); }
    /** How far along the slope from a point, with up the slope as positive. */
    private double along(int[] p) { return cart.getLocation().toVector().subtract(middle(p).toVector()).setY(0).dot(up); }

    private void haul() {
        since++; ride++;
        switch (run) {
            case WAITING -> {
                if (!alive()) put(stop()); if (pile.isEmpty() || full && tick % 200 != 0) return;
                if (pile.size() >= SEND_AT || since > SEND_AFTER || finished() || paused) { Iterator<ItemStack> i = pile.iterator(); while (i.hasNext()) { ItemStack s = i.next(); if (cart.getInventory().addItem(s.clone()).isEmpty()) i.remove(); else break; } run = Run.UP; ride = 0; }
            }
            case UP -> { if (!alive()) { run = Run.WAITING; return; } if (along(top) >= -0.4) { put(top); run = Run.UNLOADING; ride = 0; } else push(1); }
            case UNLOADING -> {
                if (!alive()) { run = Run.DOWN; return; } if (ride < 50) { cart.setVelocity(new Vector()); return; }
                List<ItemStack> load = new ArrayList<>(); for (ItemStack i : cart.getInventory()) if (i != null) load.add(i); cart.getInventory().clear(); int had = load.size(); store(load); for (ItemStack i : load) cart.getInventory().addItem(i);
                if (!load.isEmpty()) { if (!full) plugin.say("The storehouse is full! Empty some barrels and the crew will carry on."); full = true; ride = -150; return; }
                if (had > 0) world.playSound(middle(top), Sound.BLOCK_BARREL_CLOSE, 1, 1); full = false; since = 0; run = Run.DOWN; ride = 0;
            }
            case DOWN -> { if (!alive()) { run = Run.WAITING; return; } if (along(stop()) <= 0.4) { put(stop()); run = Run.WAITING; } else push(-1); }
        }
    }
    private void push(int way) {
        if (ride > LIMIT) { put(way > 0 ? top : stop()); return; } // stuck: help it along
        Vector v = cart.getVelocity(); double s = v.dot(up) * way; if (s < 0.25) cart.setVelocity(up.clone().multiply(0.35 * way).setY(v.getY()));
        if (cart.getPassengers().isEmpty()) return;
    }
    /** Puts things away, like with like. Whatever doesn't fit stays in the list. */
    private void store(List<ItemStack> load) {
        for (Iterator<ItemStack> it = load.iterator(); it.hasNext();) { ItemStack s = it.next(); int size = s.getAmount(); Inventory empty = null;
            for (int[] b : barrels) { if (s == null || s.getAmount() == 0) break; if (!(world.getBlockAt(b[0], b[1], b[2]).getState(false) instanceof Container c)) continue; Inventory v = c.getInventory(); if (v.isEmpty()) { if (empty == null) empty = v; continue; } if (v.contains(s.getType())) { var left = v.addItem(s.clone()); s = left.isEmpty() ? null : left.get(0); } }
            if (s != null && empty != null) { var left = empty.addItem(s.clone()); s = left.isEmpty() ? null : left.get(0); }
            if (s != null) for (int[] b : barrels) { if (s == null) break; if (world.getBlockAt(b[0], b[1], b[2]).getState(false) instanceof Container c) { var left = c.getInventory().addItem(s.clone()); s = left.isEmpty() ? null : left.get(0); } }
            delivered += size - (s == null ? 0 : s.getAmount()); it.remove(); if (s != null) { load.add(s); return; }
        }
    }
}
