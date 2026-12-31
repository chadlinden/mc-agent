package sparky;

import com.google.gson.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.bukkit.*;
import org.bukkit.block.data.BlockData;

/** Reads a square of the world and writes it down for the planner. */
final class Scan {
    static CompletableFuture<Void> write(Sparky plugin, World world, int cx, int cz, int chunks, int minY, int maxY, Path to) {
        int side = chunks * 2 + 1, x0 = (cx - chunks) << 4, z0 = (cz - chunks) << 4, sx = side * 16, sy = maxY - minY + 1;
        char[] cells = new char[sx * sx * sy]; Map<BlockData, Integer> ids = new ConcurrentHashMap<>(); List<String> palette = Collections.synchronizedList(new ArrayList<>());
        List<int[]> todo = new ArrayList<>(); for (int x = -chunks; x <= chunks; x++) for (int z = -chunks; z <= chunks; z++) todo.add(new int[] {cx + x, cz + z});
        CompletableFuture<Void> all = CompletableFuture.completedFuture(null);
        for (int from = 0; from < todo.size(); from += 24) { // a few chunks at a time, so the game stays smooth
            List<int[]> part = todo.subList(from, Math.min(from + 24, todo.size()));
            all = all.thenCompose(v -> CompletableFuture.allOf(part.stream().map(c -> world.getChunkAtAsync(c[0], c[1]).thenApply(k -> k.getChunkSnapshot(false, false, false))
                .thenAcceptAsync(s -> read(s, cells, ids, palette, (c[0] << 4) - x0, (c[1] << 4) - z0, sx, sy, minY))).toArray(CompletableFuture[]::new)));
        }
        return all.thenRunAsync(() -> {
            JsonObject h = new JsonObject(); h.add("min", array(x0, minY, z0)); h.add("size", array(sx, sy, sx)); JsonArray p = new JsonArray(); palette.forEach(p::add); h.add("palette", p);
            byte[] head = h.toString().getBytes(StandardCharsets.UTF_8);
            try (DataOutputStream out = new DataOutputStream(new BufferedOutputStream(Files.newOutputStream(to), 1 << 20))) { out.writeInt(head.length); out.write(head); for (char c : cells) out.writeShort(c); } catch (IOException e) { throw new CompletionException(e); }
        });
    }
    private static void read(ChunkSnapshot s, char[] cells, Map<BlockData, Integer> ids, List<String> palette, int dx, int dz, int sx, int sy, int minY) {
        BlockData lastData = null; int last = 0;
        for (int x = 0; x < 16; x++) for (int z = 0; z < 16; z++) { int o = ((dx + x) * sx + dz + z) * sy; for (int y = 0; y < sy; y++) {
            BlockData d = s.getBlockData(x, y + minY, z);
            if (!d.equals(lastData)) { lastData = d; Integer id = ids.get(d); if (id == null) synchronized (palette) { id = ids.get(d); if (id == null) { id = palette.size(); palette.add(d.getAsString()); ids.put(d, id); } } last = id; }
            cells[o + y] = (char) last;
        } }
    }
    private static JsonArray array(int... v) { JsonArray a = new JsonArray(); for (int i : v) a.add(i); return a; }
    private Scan() { }
}
