package sparky;

import com.google.gson.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.bukkit.*;
import org.bukkit.block.data.BlockData;
import org.bukkit.generator.*;

/** An empty world nobody visits, where machines are built and tried before they're built for real. */
final class Lab {
    private static final int HIGH = 120; private final Sparky plugin; private World world; private int runs;
    Lab(Sparky plugin) { this.plugin = plugin; }

    private <T> T on(Callable<T> f) { try { return Bukkit.getScheduler().callSyncMethod(plugin, f).get(60, TimeUnit.SECONDS); } catch (ExecutionException e) { throw new CompletionException(e.getCause()); } catch (Exception e) { throw new CompletionException(e); } }
    private World open() {
        if (world != null) return world; Path old = Bukkit.getWorldContainer().toPath().resolve("sparky_lab"); if (Bukkit.getWorld("sparky_lab") == null && Files.exists(old)) try (var s = Files.walk(old)) { s.sorted(Comparator.reverseOrder()).forEach(p -> p.toFile().delete()); } catch (IOException e) { plugin.getLogger().warning("could not clear the old lab: " + e); }
        world = new WorldCreator("sparky_lab").generateStructures(false).generator(new ChunkGenerator() { }).biomeProvider(new BiomeProvider() {
            @Override public org.bukkit.block.Biome getBiome(WorldInfo w, int x, int y, int z) { return org.bukkit.block.Biome.PLAINS; }
            @Override public List<org.bukkit.block.Biome> getBiomes(WorldInfo w) { return List.of(org.bukkit.block.Biome.PLAINS); }
        }).createWorld();
        world.setAutoSave(false); world.setDifficulty(Difficulty.PEACEFUL); world.setGameRule(GameRule.DO_MOB_SPAWNING, false); world.setGameRule(GameRule.DO_DAYLIGHT_CYCLE, false); world.setGameRule(GameRule.DO_WEATHER_CYCLE, false); world.setTime(6000); return world;
    }

    /** Reads what the designer drew, builds it, and answers with one line: what went wrong, and what moves. One at a time. */
    synchronized String run(Path file) throws IOException {
        JsonObject q = JsonParser.parseString(Files.readString(file)).getAsJsonObject(), a = new JsonObject(); a.add("id", q.get("id")); int look = q.get("look").getAsInt(); Set<Long> held = new HashSet<>(); World w = on(this::open);
        try {
            Bench.Cell o = new Bench.Cell(++runs * 512, HIGH, 0); Map<Bench.Cell, BlockData> cells = new LinkedHashMap<>(); Map<String, BlockData> known = new HashMap<>(); Set<String> wrong = new LinkedHashSet<>();
            for (JsonElement e : q.getAsJsonArray("ops")) {
                JsonArray b = e.getAsJsonArray(); BlockData d = known.computeIfAbsent(b.get(6).getAsString(), s -> { try { return Bukkit.createBlockData(s); } catch (IllegalArgumentException x) { wrong.add(s); return Bukkit.createBlockData(Material.STONE); } });
                for (int x = b.get(0).getAsInt(); x <= b.get(3).getAsInt(); x++) for (int y = b.get(1).getAsInt(); y <= b.get(4).getAsInt(); y++) for (int z = b.get(2).getAsInt(); z <= b.get(5).getAsInt(); z++) cells.put(o.plus(x, y, z), d);
            }
            JsonArray problems = new JsonArray(), moves = new JsonArray(); wrong.stream().limit(8).forEach(s -> problems.add(s + " isn't a state that block can have"));
            if (problems.isEmpty()) {
                int x0 = Integer.MAX_VALUE, x1 = Integer.MIN_VALUE, z0 = Integer.MAX_VALUE, z1 = Integer.MIN_VALUE; for (Bench.Cell c : cells.keySet()) { x0 = Math.min(x0, c.x()); x1 = Math.max(x1, c.x()); z0 = Math.min(z0, c.z()); z1 = Math.max(z1, c.z()); }
                for (int x = (x0 >> 4) - 1; x <= (x1 >> 4) + 1; x++) for (int z = (z0 >> 4) - 1; z <= (z1 >> 4) + 1; z++) { int cx = x, cz = z; on(() -> { w.addPluginChunkTicket(cx, cz, plugin); w.getChunkAt(cx, cz); return held.add(Chunk.getChunkKey(cx, cz)); }); }
                Set<Bench.Cell> parts = new LinkedHashSet<>(); var it = cells.entrySet().iterator();
                while (it.hasNext()) on(() -> { long until = System.nanoTime() + 10_000_000; for (int n = 0; it.hasNext() && ((n++ & 63) != 0 || System.nanoTime() < until); ) { var e = it.next(); var c = e.getKey(); if (!e.getValue().getMaterial().isAir()) w.setBlockData(c.x(), c.y(), c.z(), e.getValue()); if (Bench.PARTS.matcher(e.getValue().getMaterial().getKey().getKey()).matches()) parts.add(c); } return null; });
                Bench.Result r = new Bench(plugin, w, o, parts).run(trials(q.getAsJsonArray("trials"), o)); r.problems().forEach(p -> problems.add(unturn(p, look))); for (Bench.Cell c : r.moves()) { int[] p = unspin(look, c.x() - o.x(), c.z() - o.z()); JsonArray m = new JsonArray(); m.add(p[0]); m.add(c.y() - o.y()); m.add(p[1]); moves.add(m); }
            }
            a.add("problems", problems); a.add("moves", moves);
        } catch (RuntimeException e) { plugin.getLogger().log(java.util.logging.Level.WARNING, "the lab broke", e); JsonArray p = new JsonArray(); p.add("the test lab itself broke: " + e); a.add("problems", p); a.add("moves", new JsonArray()); }
        finally { for (long k : held) on(() -> { w.removePluginChunkTicket((int) k, (int) (k >> 32), plugin); return w.unloadChunk((int) k, (int) (k >> 32), false); }); }
        return a.toString();
    }
    static List<Bench.Trial> trials(JsonArray all, Bench.Cell o) { List<Bench.Trial> l = new ArrayList<>(); for (JsonElement e : all) { JsonObject t = e.getAsJsonObject(); l.add(new Bench.Trial(t.get("name").getAsString(), ats(t.getAsJsonArray("steps"), o), ats(t.getAsJsonArray("expects"), o), t.get("once").getAsBoolean())); } return l; }
    private static List<Bench.At> ats(JsonArray a, Bench.Cell o) { List<Bench.At> l = new ArrayList<>(); for (JsonElement e : a) { JsonArray q = e.getAsJsonArray(); l.add(new Bench.At(o.plus(q.get(0).getAsInt(), q.get(1).getAsInt(), q.get(2).getAsInt()), q.get(3).getAsString())); } return l; }
    /** Back from where a turned design was built to the coordinates its designer used. */
    private static int[] unspin(int k, int x, int z) { return switch (k) { case 1 -> new int[] {z, -x}; case 2 -> new int[] {-x, -z}; case 3 -> new int[] {-z, x}; default -> new int[] {x, z}; }; }
    private static String unturn(String s, int k) { return java.util.regex.Pattern.compile("\\[(-?\\d+),(-?\\d+),(-?\\d+)\\]").matcher(s).replaceAll(m -> { int[] p = unspin(k, Integer.parseInt(m.group(1)), Integer.parseInt(m.group(3))); return "[" + p[0] + "," + m.group(2) + "," + p[1] + "]"; }); }
}
