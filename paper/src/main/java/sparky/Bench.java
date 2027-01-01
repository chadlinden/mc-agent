package sparky;

import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.block.*;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.RedstoneSide;
import org.bukkit.*;
import org.bukkit.block.Container;
import org.bukkit.block.data.BlockData;
import org.bukkit.block.data.Openable;
import org.bukkit.craftbukkit.CraftWorld;
import org.bukkit.entity.*;
import org.bukkit.inventory.ItemStack;

/** Brings a redstone build to life and uses every switch, to see whether the right things happen. Runs on its own thread and visits the server's for each step. */
final class Bench {
    record Cell(int x, int y, int z) { Cell plus(int a, int b, int c) { return new Cell(x + a, y + b, z + c); } }
    record At(Cell cell, String what) { }
    record Trial(String name, List<At> steps, List<At> expects, boolean once) { }
    record Result(List<String> problems, Set<Cell> moves) { }
    static final Pattern PARTS = Pattern.compile(".*(redstone|repeater|comparator|lever$|_button$|_pressure_plate$|piston|observer|dispenser|dropper|hopper$|note_block|tripwire|target$|daylight_detector|_door$|trapdoor$|fence_gate$|rail$|copper_bulb|slime_block|honey_block|crafter$|sculk_sensor|lectern|soul_sand|magma_block|water$|bubble_column|bell$).*");

    private final Sparky plugin; private final World world; private final Cell origin; private final Set<Cell> parts; private final Set<Cell> watch = new LinkedHashSet<>(), moves = new LinkedHashSet<>(); private final List<String> problems = new ArrayList<>(); private final List<Entity> visitors = new ArrayList<>();
    Bench(Sparky plugin, World world, Cell origin, Set<Cell> parts) {
        this.plugin = plugin; this.world = world; this.origin = origin; this.parts = parts;
        for (Cell c : parts) for (int a = -2; a <= 2; a++) for (int b = -2; b <= 2; b++) for (int d = -2; d <= 2; d++) if (Math.abs(a) + Math.abs(b) + Math.abs(d) <= 2) watch.add(c.plus(a, b, d));
    }

    // ---- getting onto the server's thread and back
    private <T> T on(Callable<T> f) { try { return Bukkit.getScheduler().callSyncMethod(plugin, f).get(60, TimeUnit.SECONDS); } catch (ExecutionException e) { throw new CompletionException(e.getCause()); } catch (Exception e) { throw new CompletionException(e); } }
    private void ticks(int n) { CompletableFuture<Void> f = new CompletableFuture<>(); Bukkit.getScheduler().runTaskLater(plugin, () -> f.complete(null), n); try { f.get(60, TimeUnit.SECONDS); } catch (Exception e) { throw new CompletionException(e); } }

    Result run(List<Trial> trials) {
        try {
            Map<Cell, BlockData> drawn = look(); List<String> fell = on(this::wake); quiet(200); Map<Cell, BlockData> start = look(); changed(drawn, start);
            if (!fell.isEmpty()) problems.add("these fell off as soon as physics began, because nothing holds them: " + String.join(", ", fell.subList(0, Math.min(12, fell.size()))));
            for (Trial t : trials) if (problems.size() < 8) one(t);
        } finally { on(() -> { visitors.forEach(Entity::remove); return null; }); }
        return new Result(problems, moves);
    }

    private void one(Trial t) {
        Map<Cell, BlockData> rest = look(); Map<Cell, BlockData> before = on(() -> { Map<Cell, BlockData> m = new HashMap<>(); for (At e : t.expects) m.put(e.cell, at(e.cell)); return m; });
        boolean goods = t.steps.stream().anyMatch(s -> s.what.contains(":") || s.what.equals("wait")); String trouble = use(t); if (trouble != null) { problems.add("trial \"" + t.name + "\": " + trouble); return; }
        Set<At> missing = await(t, before, goods ? 600 : 100); quiet(80); Map<Cell, BlockData> now = look(); Set<Cell> moved = changed(rest, now);
        if (!missing.isEmpty()) {
            List<String> w = on(() -> missing.stream().limit(6).map(e -> name(e.cell) + " should " + (e.what.equals("same") ? "stay the same" : e.what.equals("changes") ? "change" : e.what.startsWith("holds ") ? "hold " + e.what.substring(6) : "become " + e.what) + " but is " + show(at(e.cell))).toList());
            problems.add("trial \"" + t.name + "\": after " + steps(t) + ", " + String.join("; ", w) + ". " + (moved.isEmpty() ? "Nothing at all changed near the redstone, so no signal got anywhere." : "What did change: " + on(() -> String.join(", ", moved.stream().limit(14).map(c -> name(c) + " " + show(rest.get(c)) + " -> " + show(at(c))).toList())) + "."));
        }
        if (t.once || goods) { leave(); quiet(80); return; }
        boolean stays = t.steps.stream().anyMatch(s -> { String p = part(s.cell); return s.what.equals("use") && !p.endsWith("_button"); }); leave(); // a lever stays where it's put
        if (!stays && back(t, before, t.steps.stream().anyMatch(s -> part(s.cell).endsWith("_button") || s.what.equals("step")) ? 90 : 10)) { quiet(60); changed(rest, look()); return; }
        Map<Cell, BlockData> mid = look(); use(t); ticks(4); Map<Cell, BlockData> press = look(); leave(); boolean ok = back(t, before, 120); quiet(80); changed(rest, look()); Map<Cell, BlockData> end = look(); Set<Cell> stirred = new LinkedHashSet<>(changed(mid, press)); stirred.addAll(changed(mid, end));
        if (!ok && missing.isEmpty()) problems.add("trial \"" + t.name + "\": it works the first time, but using it again doesn't put it back: " + on(() -> String.join("; ", t.expects.stream().filter(e -> !at(e.cell).equals(before.get(e.cell))).limit(6).map(e -> name(e.cell) + " was " + show(before.get(e.cell)) + " and is now " + show(at(e.cell))).toList())) + ". The second time, " + (stirred.isEmpty() ? "nothing changed at all." : "this changed: " + String.join(", ", stirred.stream().limit(14).map(c -> name(c) + " " + show(mid.get(c)) + " -> " + show(press.get(c)) + " -> " + show(end.get(c))).toList()) + "."));
    }
    private String part(Cell c) { return on(() -> world.getBlockAt(c.x, c.y, c.z).getType().getKey().getKey()); }
    private String steps(Trial t) { return String.join(", ", t.steps.stream().map(s -> s.what + " at " + name(s.cell)).toList()); }

    /** Waits for everything that was expected to have happened at least once. Returns what never did. */
    private Set<At> await(Trial t, Map<Cell, BlockData> before, int limit) {
        Set<At> left = new LinkedHashSet<>(t.expects); boolean still = t.expects.stream().anyMatch(e -> e.what.equals("same")); Set<At> broken = new LinkedHashSet<>();
        for (int i = 0; i < limit; i += 2) {
            on(() -> { left.removeIf(e -> !e.what.equals("same") && is(e, before.get(e.cell))); for (At e : t.expects) if (e.what.equals("same") && !at(e.cell).equals(before.get(e.cell))) broken.add(e); return null; });
            if (left.stream().allMatch(e -> e.what.equals("same")) && (!still || i >= 40)) break; ticks(2);
        }
        left.removeIf(e -> e.what.equals("same")); left.addAll(broken); return left;
    }
    private boolean back(Trial t, Map<Cell, BlockData> before, int limit) { for (int i = 0; ; i += 2) { if (on(() -> t.expects.stream().allMatch(e -> at(e.cell).equals(before.get(e.cell))))) return true; if (i >= limit) return false; ticks(2); } }
    private boolean is(At e, BlockData was) {
        BlockData d = at(e.cell); if (e.what.equals("air")) return d.getMaterial().isAir(); if (e.what.equals("solid")) return d.getMaterial().isSolid(); if (e.what.equals("changes")) return !d.equals(was);
        if (e.what.startsWith("holds ")) { Material m = Material.matchMaterial(e.what.substring(6).trim()); return m != null && world.getBlockAt(e.cell.x, e.cell.y, e.cell.z).getState(false) instanceof Container c && c.getInventory().contains(m); }
        try { return raw(e.cell).matches(Bukkit.createBlockData(e.what)); } catch (IllegalArgumentException x) { return false; }
    }

    // ---- using things
    private String use(Trial t) { for (At s : t.steps) { String bad = s.what.equals("wait") ? null : on(() -> touch(s)); if (bad != null) return bad; ticks(4); } return null; }
    private String touch(At s) {
        Location l = new Location(world, s.cell.x + 0.5, s.cell.y + 0.1, s.cell.z + 0.5); var block = world.getBlockAt(s.cell.x, s.cell.y, s.cell.z);
        if (s.what.equals("step")) { visitors.add(world.spawn(l, Pig.class, p -> { p.setSilent(true); p.setInvulnerable(true); p.setPersistent(false); })); return null; }
        if (s.what.contains(":")) {
            Material m = Material.matchMaterial(s.what.substring(s.what.indexOf(':') + 1)); if (m == null || !m.isItem()) return "there is no item called " + s.what.substring(s.what.indexOf(':') + 1);
            if (s.what.startsWith("drop")) { world.dropItem(l.add(0, 0.5, 0), new ItemStack(m, Math.min(5, m.getMaxStackSize()))).setVelocity(new org.bukkit.util.Vector()); return null; }
            if (!(block.getState(false) instanceof Container c)) return name(s.cell) + " isn't a container, it's " + show(block.getBlockData()); c.getInventory().addItem(new ItemStack(m, Math.min(5, m.getMaxStackSize()))); return null;
        }
        ServerLevel level = ((CraftWorld) world).getHandle(); BlockPos p = new BlockPos(s.cell.x, s.cell.y, s.cell.z); BlockState b = level.getBlockState(p);
        if (b.getBlock() instanceof LeverBlock lever) lever.pull(b, level, p, null); else if (b.getBlock() instanceof ButtonBlock button) button.press(b, level, p, null);
        else if (block.getBlockData() instanceof Openable o && !block.getType().getKey().getKey().startsWith("iron_")) { o.setOpen(!o.isOpen()); block.setBlockData(o, true); }
        else return "nobody can use " + show(block.getBlockData()) + " at " + name(s.cell); return null;
    }
    private void leave() { on(() -> { visitors.forEach(Entity::remove); visitors.clear(); return null; }); }

    // ---- physics
    /** Blocks are placed without physics, so redstone lies dead. This joins it up and lets every part notice its neighbours. Returns what couldn't stay up. */
    private List<String> wake() {
        ServerLevel level = ((CraftWorld) world).getHandle(); List<String> fell = new ArrayList<>(); int quietly = net.minecraft.world.level.block.Block.UPDATE_CLIENTS | net.minecraft.world.level.block.Block.UPDATE_KNOWN_SHAPE;
        for (Cell c : parts) {
            BlockPos p = new BlockPos(c.x, c.y, c.z); BlockState s = level.getBlockState(p), n; if (s.isAir() || s.getBlock() instanceof LiquidBlock || s.getBlock() instanceof ObserverBlock) continue;
            if (s.getBlock() instanceof RedStoneWireBlock) { BlockState cross = s.setValue(RedStoneWireBlock.NORTH, RedstoneSide.SIDE).setValue(RedStoneWireBlock.EAST, RedstoneSide.SIDE).setValue(RedStoneWireBlock.SOUTH, RedstoneSide.SIDE).setValue(RedStoneWireBlock.WEST, RedstoneSide.SIDE); BlockPos up = p.above(); n = cross.updateShape(level, level, p, Direction.UP, up, level.getBlockState(up), level.getRandom()); }
            else n = net.minecraft.world.level.block.Block.updateFromNeighbourShapes(s, level, p);
            if (n.isAir() || !n.canSurvive(level, p)) { fell.add(show(at(c)) + " at " + name(c)); continue; } if (n != s) level.setBlock(p, n, quietly);
        }
        for (Cell c : parts) {
            BlockPos p = new BlockPos(c.x, c.y, c.z); BlockState s = level.getBlockState(p); if (s.isAir()) continue; var f = s.getFluidState(); if (!f.isEmpty()) level.scheduleTick(p, f.getType(), f.getType().getTickDelay(level)); if (s.getBlock() instanceof SoulSandBlock || s.getBlock() instanceof MagmaBlock) level.scheduleTick(p, s.getBlock(), 20);
            level.neighborChanged(p, s.getBlock(), null); level.updateNeighborsAt(p, s.getBlock());
        }
        return fell;
    }
    /** Waits until nothing near the redstone has moved for a second. Clocks never rest, so there's a limit. */
    private void quiet(int limit) { Map<Cell, BlockData> was = look(); for (int t = 0, still = 0; t < limit && still < 24; t += 8) { ticks(8); Map<Cell, BlockData> is = look(); still = is.equals(was) ? still + 8 : 0; was = is; } }
    /** What's there, leaving out how far a plant has grown, since that changes by itself. */
    private BlockData at(Cell c) { BlockData d = raw(c); if (d instanceof org.bukkit.block.data.Ageable a && a.getAge() != 0) { a.setAge(0); return a; } return d; }
    private BlockData raw(Cell c) { return world.getBlockData(c.x, c.y, c.z); }
    private Map<Cell, BlockData> look() { return on(() -> { Map<Cell, BlockData> m = new HashMap<>(watch.size() * 2); for (Cell c : watch) m.put(c, at(c)); return m; }); }
    private Set<Cell> changed(Map<Cell, BlockData> a, Map<Cell, BlockData> b) { Set<Cell> s = new LinkedHashSet<>(); for (Cell c : watch) if (!a.get(c).equals(b.get(c))) s.add(c); moves.addAll(s); return s; }
    private String name(Cell c) { return "[" + (c.x - origin.x) + "," + (c.y - origin.y) + "," + (c.z - origin.z) + "]"; }
    private static String show(BlockData d) { String s = d.getAsString(true).replace("minecraft:", ""); return s.length() > 90 ? s.substring(0, 90) : s; }
}
