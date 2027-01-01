package sparky;

import com.google.gson.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.file.*;
import java.util.*;
import org.bukkit.Bukkit;
import org.bukkit.block.data.BlockData;

/** A building plan written by the planner: every block that has to change, in order. */
final class Plan {
    record Creature(String type, double x, double y, double z) { }
    record Phase(String name, int count) { }
    final String say; final int[] min = new int[3], max = new int[3], spot = new int[3]; final int count, built; final List<Creature> creatures = new ArrayList<>(); final List<Phase> phases = new ArrayList<>();
    final List<int[][]> regions = new ArrayList<>(); record Site(String name, int[] min, int[] max, int[] front) { }
    final List<Site> sites = new ArrayList<>(); final JsonObject mine; final JsonArray trials; final int[][] frame;
    final BlockData[] palette; private final ByteBuffer cells;

    Plan(Path file) throws IOException {
        ByteBuffer all = ByteBuffer.wrap(Files.readAllBytes(file)); byte[] head = new byte[all.getInt()]; all.get(head); cells = all.slice();
        JsonObject h = JsonParser.parseString(new String(head, java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
        say = h.get("say").getAsString(); count = h.get("count").getAsInt(); built = h.get("built").getAsInt();
        if (cells.remaining() != count * 12) throw new IOException("plan is damaged: " + file);
        JsonObject box = h.getAsJsonObject("box"), s = h.getAsJsonObject("spot");
        for (int i = 0; i < 3; i++) { min[i] = box.getAsJsonArray("min").get(i).getAsInt(); max[i] = box.getAsJsonArray("max").get(i).getAsInt(); spot[i] = s.get("xyz".substring(i, i + 1)).getAsInt(); }
        if (h.has("regions")) for (JsonElement e : h.getAsJsonArray("regions")) { int[][] r = new int[2][3]; for (int i = 0; i < 3; i++) { r[0][i] = e.getAsJsonObject().getAsJsonArray("min").get(i).getAsInt(); r[1][i] = e.getAsJsonObject().getAsJsonArray("max").get(i).getAsInt(); } regions.add(r); }
        else regions.add(new int[][] {{min[0] - 1, min[1] - 1, min[2] - 1}, {max[0] + 1, max[1] + 1, max[2] + 1}});
        if (h.has("sites")) for (JsonElement e : h.getAsJsonArray("sites")) { JsonObject o = e.getAsJsonObject(); sites.add(new Site(o.get("name").getAsString(), ints(o.getAsJsonArray("min")), ints(o.getAsJsonArray("max")), ints(o.getAsJsonArray("front")))); }
        frame = h.has("frame") ? new int[2][3] : null; if (frame != null) for (int i = 0; i < 3; i++) { frame[0][i] = h.getAsJsonObject("frame").getAsJsonArray("min").get(i).getAsInt(); frame[1][i] = h.getAsJsonObject("frame").getAsJsonArray("max").get(i).getAsInt(); }
        trials = h.has("trials") ? h.getAsJsonArray("trials") : null; mine = h.has("mine") ? h.getAsJsonObject("mine") : null;
        for (JsonElement e : h.getAsJsonArray("creatures")) { JsonObject c = e.getAsJsonObject(); creatures.add(new Creature(c.get("type").getAsString(), c.get("x").getAsDouble(), c.get("y").getAsDouble(), c.get("z").getAsDouble())); }
        for (JsonElement e : h.getAsJsonArray("phases")) { JsonObject p = e.getAsJsonObject(); phases.add(new Phase(p.get("name").getAsString(), p.get("count").getAsInt())); }
        JsonArray names = h.getAsJsonArray("palette"); palette = new BlockData[names.size()];
        for (int i = 0; i < palette.length; i++) palette[i] = block(names.get(i).getAsString());
    }
    /** A designer can get a detail wrong, such as a state a block doesn't have. Then it's placed plain. */
    private static BlockData block(String s) { try { return Bukkit.createBlockData(s); } catch (IllegalArgumentException e) { return Bukkit.createBlockData(s.replaceAll("\\[.*", "")); } }
    private static int[] ints(JsonArray a) { int[] v = new int[a.size()]; for (int i = 0; i < v.length; i++) v[i] = a.get(i).getAsInt(); return v; }
    int x(int i) { return cells.getInt(i * 12); }
    int z(int i) { return cells.getInt(i * 12 + 4); }
    int y(int i) { return cells.getShort(i * 12 + 8); }
    BlockData block(int i) { return palette[cells.getShort(i * 12 + 10) & 0xffff]; }
    String phaseAt(int i) { for (Phase p : phases) { if (i < p.count) return p.name; i -= p.count; } return "finishing"; }
}
