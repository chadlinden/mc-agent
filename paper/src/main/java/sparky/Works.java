package sparky;

import com.google.gson.JsonObject;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.bukkit.*;
import org.bukkit.block.Block;
import org.bukkit.block.structure.*;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.*;
import org.bukkit.structure.Structure;
import org.bukkit.util.BlockVector;

/** Planning, building, repairing and undoing. One job at a time. */
final class Works {
    private static final int TILE = 48; private static final long BUDGET = 12_000_000; // at most 12 of each tick's 50 ms
    record Offer(String kind, Plan plan, Path file, World world, long at) { }
    private final Sparky plugin; private final Path dir; Offer offer; String undoAsked; private long undoAt;
    private Job job; private boolean thinking; private String words = ""; // what was said about the bridge being planned
    void bridge(String thing, Player p, Location at) {
        words = thing; if (thing.matches(".*\\b(rail\\w*|train|trestle|trellis|tracks?)\\b.*") || thing.matches("((big|long|new|another|small|wide|simple|nice|little|stone and wood|different) )*bridge( (across|over|to|here|there|from)\\b.*)?")) plan("bridge", p, at); else create(thing.replaceFirst(" (across|over)\\b.*", ""), p, at, true);
    }
    private final Map<String, Mine> mines = new TreeMap<>();

    Works(Sparky plugin) throws IOException { this.plugin = plugin; lab = new Lab(plugin); dir = Files.createDirectories(plugin.getDataFolder().toPath().resolve("builds")); }
    boolean knows(String thing) { return Files.exists(library().resolve(slug(thing) + ".json")); }
    boolean busy() { return job != null || thinking; }

    // ---- planning
    void plan(String kind, Player p, Location where) { plan(kind, p, where, null); }
    Path library() { return plugin.getDataFolder().toPath().resolve("designs").toAbsolutePath(); }
    /** Must match slug in invent.ts. */
    static String slug(String s) {
        String t = s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "_").replaceAll("^_|_$", ""); if (t.length() <= 40) return t;
        try { return t.substring(0, 40) + "_" + HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-1").digest(t.getBytes(java.nio.charset.StandardCharsets.UTF_8))).substring(0, 6); } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    /** Builds something from the library, or works out a new design first and keeps it. */
    void create(String thing, Player p, Location at) { create(thing, p, at, false); }
    /** A bridge is designed to fit any crossing, so it's kept apart from things that stand on their own. */
    void create(String thing, Player p, Location at, boolean bridge) {
        if (busy()) { plugin.say("I'm still busy with the last job. Say \"sparky stop building\" to stop it."); return; }
        boolean fresh = thing.matches("(new|different) .+"); String want = thing.replaceFirst("^(new|different) ", ""); Path known = library().resolve((bridge ? "bridge_" : "") + slug(want) + ".json");
        if (Files.exists(known) && !fresh) { plan(bridge ? "bridge" : "made", p, at, known); return; }
        thinking = true; offer = null; plugin.say((fresh ? "A new one, okay. " : "I've never built that before. ") + "Let me work out how to make " + (want.length() > 70 ? "that" : (want.matches("(?i)(an?|the|some|one|two|three|my|[0-9]+) .*") ? "" : "a ") + want) + ". This can take a few minutes.");
        CompletableFuture.supplyAsync(() -> {
            try {
                Path list = dir.resolve("blocks.tmp").toAbsolutePath(); Files.write(list, Arrays.stream(Material.values()).filter(m -> !m.isLegacy() && m.isBlock()).map(m -> m.getKey().getKey()).toList());
                Process run = plugin.node(plugin.file("invent.mjs").toString(), want, library().toString(), list.toString(), plugin.getConfig().getString("claude", "claude"), plugin.getConfig().getString("design-model", "opus"), bridge ? "bridge" : machine ? "machine" : "").redirectErrorStream(true).start(); 
                return follow(run);
            } catch (IOException | InterruptedException e) { throw new CompletionException(e); }
        }).whenComplete((said, bad) -> plugin.sync(() -> {
            thinking = false; JsonObject a = null; try { if (bad == null) a = com.google.gson.JsonParser.parseString(said).getAsJsonObject(); } catch (RuntimeException e) { plugin.getLogger().warning("designer said: " + said); }
            if (a == null || !a.has("file")) { plugin.getLogger().warning("no design: " + (bad != null ? bad : said)); plugin.say("I couldn't work out how to build that one. Try describing it another way."); return; }
            plugin.say("Got it! I'll remember how to build that from now on."); plan(bridge ? "bridge" : "made", p, at, Path.of(a.get("file").getAsString()));
        }));
    }
    /** A whole place: many buildings planned together and joined by roads. Claude imagines it, and that takes several minutes. */
    void city(String said, Player p, Location at) {
        if (busy()) { plugin.say("I'm still busy with the last job. Say \"sparky stop building\" to stop it."); return; }
        String want = said.replaceAll("[^\\p{L}\\p{N} ,.'+&-]", " ").replaceAll("(?i)\\bspark(y|ey|ie)?\\b", " ").replaceAll("\\s+", " ").trim(); String ask = want.substring(0, Math.min(12_000, want.length())); World w = at.getWorld();
        thinking = true; offer = null; plugin.say("That's a big one! I'll plan the whole place first. It'll take several minutes, so carry on and I'll tell you when it's ready.");
        Path map = dir.resolve("city-map.tmp").toAbsolutePath(), out = dir.resolve("city-plan.tmp").toAbsolutePath(), list = dir.resolve("blocks.tmp").toAbsolutePath();
        Scan.write(plugin, w, at.getBlockX() >> 4, at.getBlockZ() >> 4, 13, Math.max(w.getMinHeight(), Math.min(30, at.getBlockY() - 70)), Math.min(w.getMaxHeight() - 1, Math.max(260, at.getBlockY() + 180)), map).thenApplyAsync(v -> {
            try {
                Files.write(list, Arrays.stream(Material.values()).filter(m -> !m.isLegacy() && m.isBlock()).map(m -> m.getKey().getKey()).toList());
                Process run = plugin.node(plugin.file("city.mjs").toString(), map.toString(), out.toString(), library().resolve("cities").toString(), list.toString(), plugin.getConfig().getString("claude", "claude"), plugin.getConfig().getString("design-model", "opus"), "" + at.getBlockX(), "" + at.getBlockY(), "" + at.getBlockZ(), ask).redirectErrorStream(true).start();  designer = run;
                return follow(run);
            } catch (IOException | InterruptedException e) { throw new CompletionException(e); }
        }).whenComplete((said2, bad) -> plugin.sync(() -> {
            boolean stopped = designer == null && bad == null; designer = null; thinking = false; try { Files.deleteIfExists(map); } catch (IOException ignored) { } if (stopped) return;
            try {
                if (bad != null) throw new IOException(bad); JsonObject a = com.google.gson.JsonParser.parseString(said2).getAsJsonObject();
                if (!a.has("ok")) { plugin.getLogger().warning("no city: " + said2); plugin.say(a.get("problem").getAsString()); return; }
                Path file = dir.resolve("city-" + slug(a.get("name").getAsString()) + "-" + new java.text.SimpleDateFormat("yyyyMMdd-HHmmss").format(new Date()) + ".plan"); Files.move(out, file); offer = new Offer("city", new Plan(file), file, w, System.currentTimeMillis() + 3_000_000); // it cost a lot of thought, so it waits an hour for an answer
                int[][] f = offer.plan.frame; plugin.say("It's ready! I can build " + offer.plan.say + ". It covers " + (f[1][0] - f[0][0]) + " by " + (f[1][2] - f[0][2]) + " blocks around " + (f[0][0] + f[1][0]) / 2 + " " + (f[0][2] + f[1][2]) / 2 + ", and takes " + String.format("%,d", offer.plan.count) + " blocks.");
                if (offer.plan.built > 0) plugin.say("Careful: about " + String.format("%,d", offer.plan.built) + " blocks that look built by someone are in the way and would be replaced."); askYes();
            } catch (Exception e) { plugin.getLogger().log(java.util.logging.Level.SEVERE, "city planning failed", e); plugin.say("Something went wrong while I was planning. The details are in the server log."); }
        }));
    }
    /** Listens to a designer: passes on what it says, and runs the lab whenever it wants something tried. Returns its last line. */
    private String follow(Process run) throws IOException, InterruptedException {
        String last = ""; Writer back = new OutputStreamWriter(run.getOutputStream(), java.nio.charset.StandardCharsets.UTF_8);
        try (BufferedReader r = new BufferedReader(new InputStreamReader(run.getInputStream(), java.nio.charset.StandardCharsets.UTF_8))) {
            for (String line; (line = r.readLine()) != null;) {
                if (line.startsWith("SAY ")) { String t = line.substring(4); plugin.sync(() -> plugin.say(t)); }
                else if (line.startsWith("TRY ")) { if (!told) { told = true; plugin.sync(() -> plugin.say("I'm trying it out in my test lab first, to make sure it really works.")); } back.write(lab.run(Path.of(line.substring(4))) + "\n"); back.flush(); }
                else if (!line.isBlank()) { last = line; if (!line.startsWith("{")) plugin.getLogger().info("designer: " + line); }
            }
        }
        run.waitFor(); told = false; return last;
    }
    private final Lab lab; private volatile boolean told; boolean machine; // whether the thing being ordered has to do something
    /** Uses every switch of something he has just built for real, and says how it went. */
    private void prove(String id, Plan plan, World w) {
        thinking = true; plugin.say("Now I'm testing the switches..."); Set<Bench.Cell> parts = new LinkedHashSet<>(); for (int i = 0; i < plan.count; i++) if (Bench.PARTS.matcher(plan.block(i).getMaterial().getKey().getKey()).matches()) parts.add(new Bench.Cell(plan.x(i), plan.y(i), plan.z(i)));
        List<Bench.Trial> all = Lab.trials(plan.trials, new Bench.Cell(0, 0, 0)), safe = all.stream().filter(t -> t.steps().stream().noneMatch(s -> s.what().contains(":"))).toList(); // his test items would be left behind in the machine
        Set<Long> held = new HashSet<>(); for (Bench.Cell c : parts) for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) if (held.add(Chunk.getChunkKey((c.x() >> 4) + a, (c.z() >> 4) + b))) w.addPluginChunkTicket((c.x() >> 4) + a, (c.z() >> 4) + b, plugin);
        CompletableFuture.supplyAsync(() -> new Bench(plugin, w, new Bench.Cell(0, 0, 0), parts).run(safe)).whenComplete((r, bad) -> plugin.sync(() -> {
            thinking = false; for (long k : held) w.removePluginChunkTicket((int) k, (int) (k >> 32), plugin); if (bad != null) { plugin.getLogger().log(java.util.logging.Level.WARNING, "testing " + id + " failed", bad); plugin.say("I couldn't finish testing it. The details are in my log."); return; }
            plugin.log.add("TESTED", id + ": " + (r.problems().isEmpty() ? safe.size() + " trials, everything works" : String.join("; ", r.problems()))); YamlConfiguration c = load(id); c.set("moves", r.moves().stream().map(m -> m.x() + " " + m.y() + " " + m.z()).toList()); save(id, c);
            plugin.say(r.problems().isEmpty() ? (safe.size() == 1 ? "I tested it and it works: " : "I tested all " + safe.size() + " things it does, and they work: ") + String.join(", ", safe.stream().map(Bench.Trial::name).limit(8).toList()) + "." : "It's built, but " + (r.problems().size() == 1 ? "something doesn't" : r.problems().size() + " things don't") + " work the way they should. The details are in my log. Say \"sparky undo\" to take it away.");
            picture(id, plan, w);
        }));
    }
    private volatile Process designer; // the city being planned, if any
    void plan(String kind, Player p, Location where, Path design) {
        if (busy()) { plugin.say("I'm still busy with the last job. Say \"sparky stop building\" to stop it."); return; }
        thinking = true; offer = null;
        plugin.say(kind.equals("fort") ? "Let me look at this village..." : kind.equals("bridge") ? "Let me look across..." : kind.equals("mine") ? "Let me look at the land, and what's under it..." : Set.of("made", "azumaya", "office").contains(kind) ? "Let me find a good spot for it..." : "Let me look for a good empty spot. This can take a minute or two...");
        search(kind, design, Math.floorMod(Math.round(where.getYaw() / 90f) + 2, 4), p, where.getWorld(), where, !kind.equals("venice") ? new int[][] {{0, 0}} : new int[][] {{0, 0}, {24, 0}, {-24, 0}, {0, 24}, {0, -24}, {24, 24}, {-24, -24}, {24, -24}, {-24, 24}}, 0);
    }
    private void search(String kind, Path design, int look, Player p, World w, Location near, int[][] stops, int n) {
        boolean fort = kind.equals("fort"), here = !kind.equals("venice"), mine = kind.equals("mine"); int cx = (near.getBlockX() >> 4) + stops[n][0], cz = (near.getBlockZ() >> 4) + stops[n][1];
        Path map = dir.resolve("map.tmp"), out = dir.resolve("plan.tmp");
        int low = mine || kind.equals("bridge") ? w.getMinHeight() : fort ? Math.max(w.getMinHeight(), near.getBlockY() - 60) : Math.max(w.getMinHeight(), Math.min(30, near.getBlockY() - 70)), high = fort ? Math.min(w.getMaxHeight() - 1, near.getBlockY() + 80) : Math.min(w.getMaxHeight() - 1, Math.max(210, near.getBlockY() + 170));
        Scan.write(plugin, w, cx, cz, fort ? 10 : Set.of("made", "azumaya", "office", "bridge").contains(kind) ? 8 : 13, low, high, map).thenApplyAsync(v -> {
            try {
                Process run = plugin.node(plugin.planner().toString(), kind, map.toString(), out.toString(), "" + (here ? near.getBlockX() : (cx << 4) + 8), "" + near.getBlockY(), "" + (here ? near.getBlockZ() : (cz << 4) + 8), "" + look, design == null ? "" : design.toString(), words).redirectErrorStream(true).start();
                String said = new String(run.getInputStream().readAllBytes()).trim(); if (run.waitFor() != 0) throw new IOException(said);
                Files.deleteIfExists(map); return said.substring(said.lastIndexOf('\n') + 1);
            } catch (IOException | InterruptedException e) { throw new CompletionException(e); }
        }).whenComplete((said, bad) -> plugin.sync(() -> {
            try {
                if (bad != null) throw new IOException(bad);
                if (said.contains("NOSITE") && n + 1 < stops.length) { search(kind, design, look, p, w, near, stops, n + 1); return; }
                thinking = false;
                if (said.contains("NOSITE")) { plugin.say("I couldn't find an empty spot big enough near here. Travel somewhere flatter and ask me again."); return; }
                if (!said.contains("\"ok\"")) { plugin.say(com.google.gson.JsonParser.parseString(said).getAsJsonObject().get("problem").getAsString()); return; }
                Path file = dir.resolve((design == null ? kind : "made-" + design.getFileName().toString().replace(".json", "")) + "-" + new java.text.SimpleDateFormat("yyyyMMdd-HHmmss").format(new Date()) + ".plan"); Files.move(out, file);
                offer = new Offer(kind, new Plan(file), file, w, System.currentTimeMillis());
                plugin.say("I can build " + offer.plan.say + ". That's " + String.format("%,d", offer.plan.count) + " blocks.");
                if (offer.plan.built > 0) plugin.say("Careful: about " + String.format("%,d", offer.plan.built) + " blocks that look built by someone are in the way and would be replaced.");
                askYes();
            } catch (Exception e) { thinking = false; plugin.getLogger().log(java.util.logging.Level.SEVERE, "planning failed", e); plugin.say("Something went wrong while I was planning. The details are in the server log."); }
        }));
    }
    /** Asks before building, unless the order ended in -y. He always asks before building over something people made. */
    boolean sure;
    private void askYes() { if (sure && offer.plan.built == 0) { accept(); return; } plugin.say("Say \"sparky yes\" to start, or \"sparky no\"."); }
    boolean waiting() { return offer != null || undoAsked != null; }
    void drop() { if (offer != null) try { Files.deleteIfExists(offer.file); } catch (IOException ignored) { } offer = null; undoAsked = null; }

    void accept() {
        if (undoAsked != null && System.currentTimeMillis() - undoAt < 120_000) { String id = undoAsked; undoAsked = null; startUndo(id); return; }
        undoAsked = null;
        if (offer == null || System.currentTimeMillis() - offer.at > 600_000) { drop(); plugin.say("Yes to what? Ask me to build something first."); return; }
        if (busy()) { plugin.say("I'm still busy with the last job."); return; }
        Offer o = offer; offer = null; String id = o.file.getFileName().toString().replace(".plan", "");
        YamlConfiguration c = new YamlConfiguration(); c.set("say", o.plan.say); c.set("world", o.world.getName()); c.set("spot", List.of(o.plan.spot[0], o.plan.spot[1], o.plan.spot[2])); c.set("state", "saving"); save(id, c);
        plugin.say("Saving the land first, in case you want it back."); job = new Job(id, o.plan, o.world, Step.SAVE);
    }

    // ---- the list of builds
    private Path note(String id) { return dir.resolve(id + ".yml"); }
    private YamlConfiguration load(String id) { return YamlConfiguration.loadConfiguration(note(id).toFile()); }
    private void save(String id, YamlConfiguration c) { try { c.save(note(id).toFile()); } catch (IOException e) { plugin.getLogger().severe("could not save " + id + ": " + e); } }
    private void state(String id, String s) { plugin.log.add("BUILD", id + " is " + s + (job != null ? ", " + String.format("%,d", job.plan.count) + " blocks" : "")); YamlConfiguration c = load(id); c.set("state", s); save(id, c); }
    List<String> builds() { try (var s = Files.list(dir)) { return new ArrayList<>(s.map(f -> f.getFileName().toString()).filter(f -> f.endsWith(".yml")).map(f -> f.replace(".yml", "")).sorted(Comparator.comparing((String f) -> f.substring(Math.max(0, f.length() - 15)))).toList()); } catch (IOException e) { return new ArrayList<>(); } }
    private String latest(java.util.function.Predicate<String> ok) { List<String> b = builds(); for (int i = b.size() - 1; i >= 0; i--) if (ok.test(load(b.get(i)).getString("state"))) return b.get(i); return null; }
    static String title(String id) { String k = id.replaceFirst("-\\d{8}-\\d{6}$", ""); return switch (k) { case "fort" -> "Village wall"; case "mine" -> "Mining town"; case "venice" -> "Venice"; case "garden" -> "Zen garden"; case "azumaya" -> "Azumaya"; case "office" -> "Office building"; case "bridge" -> "Bridge"; default -> { String t = k.replaceFirst("^(made-(bridge_)?|city-)", ""); if (t.length() == 47) t = t.replaceFirst("(_[^_]*)?_[0-9a-f]{6}$", ""); t = t.replaceFirst("^an?_", "").replace('_', ' '); yield Character.toUpperCase(t.charAt(0)) + t.substring(1); } }; }
    List<String> designs() { try (var s = Files.list(library())) { return s.map(f -> f.getFileName().toString()).filter(f -> f.endsWith(".json")).map(f -> f.replace(".json", "").replaceFirst("^bridge_", "").replace('_', ' ')).sorted().toList(); } catch (IOException e) { return List.of(); } }
    void list() {
        List<String> b = builds(); b.removeIf(id -> "undone".equals(load(id).getString("state")));
        if (b.isEmpty()) { plugin.say("I haven't built anything here yet."); return; }
        for (String id : b.subList(Math.max(0, b.size() - 5), b.size())) { var c = load(id); var s = c.getIntegerList("spot"); plugin.say(title(id) + " at " + s.get(0) + " " + s.get(1) + " " + s.get(2) + (c.getString("state").equals("done") ? "" : " (not finished)")); }
    }
    /** The latest build whose name is in what was said, or null. */
    private String named(String said) {
        String t = said.toLowerCase(Locale.ROOT), id = null;
        for (String i : builds()) { if ("undone".equals(load(i).getString("state"))) continue; for (String word : title(i).toLowerCase(Locale.ROOT).split(" ")) if (word.length() > 2 && t.matches(".*\\b" + word + "\\b.*") || i.startsWith("mine") && t.contains("mine")) id = i; } return id;
    }
    void visit(Player p, String said) {
        String id = named(said); if (id == null && said.toLowerCase(Locale.ROOT).matches(".*\\b(there|it)\\b.*")) id = latest(s -> !"undone".equals(s));
        if (id == null) { plugin.say("I'm not sure where you mean. Ask me \"what have you built\"."); return; }
        var c = load(id); var s = c.getIntegerList("spot"); World w = Bukkit.getWorld(c.getString("world")); if (w == null) return;
        w.getChunkAtAsync(s.get(0) >> 4, s.get(2) >> 4).thenAccept(k -> plugin.sync(() -> { Block at = w.getBlockAt(s.get(0), s.get(1), s.get(2)); while (at.getY() < w.getMaxHeight() - 2 && !(at.isPassable() && at.getRelative(0, 1, 0).isPassable())) at = at.getRelative(0, 1, 0); p.teleport(at.getLocation().add(0.5, 0, 0.5)); }));
    }

    // ---- jobs
    void stop() { if (designer != null) { Process d = designer; designer = null; d.descendants().forEach(ProcessHandle::destroy); d.destroy(); plugin.say("Okay, I've stopped planning."); return; } if (job == null) { plugin.say("I'm not building anything."); return; } if (job.step == Step.UNDO) { plugin.say("I'm putting the land back. It's safer to let me finish."); return; } job.end(); job = null; plugin.say("Stopped. Say \"sparky keep going\" to carry on."); }
    void resume(boolean repair) {
        if (busy()) { plugin.say("I'm already working on it."); return; }
        String id = latest(s -> repair ? "done".equals(s) : Set.of("building", "saving").contains(s)); if (id == null) { plugin.say(repair ? "I have nothing finished to check." : "There's nothing to finish."); return; }
        try { boolean saved = !"saving".equals(load(id).getString("state")); job = new Job(id, new Plan(dir.resolve(id + ".plan")), Bukkit.getWorld(load(id).getString("world")), saved ? Step.BUILD : Step.SAVE); job.repair = repair; plugin.say(repair ? "Checking every block..." : "Picking up where I left off."); }
        catch (IOException e) { plugin.getLogger().severe(e.toString()); plugin.say("I can't read my plan for that one."); }
    }
    void askUndo() {
        if (busy()) { plugin.say("I'm busy. Say \"sparky stop building\" first."); return; }
        String id = latest(s -> Set.of("done", "building").contains(s)); if (id == null) { plugin.say("There's nothing to undo."); return; }
        if (sure) { drop(); startUndo(id); return; }
        drop(); undoAsked = id; undoAt = System.currentTimeMillis(); var s = load(id).getIntegerList("spot");
        plugin.say("That takes away the " + title(id).toLowerCase(Locale.ROOT) + " and puts the land at " + s.get(0) + " " + s.get(2) + " back exactly as it was. Anything anyone added there since will be lost. Say \"sparky yes\" to do it.");
    }
    private void startUndo(String id) {
        if (busy()) { plugin.say("I'm busy right now."); return; }
        Mine m = mines.remove(id); if (m != null) m.close(false);
        try { job = new Job(id, new Plan(dir.resolve(id + ".plan")), Bukkit.getWorld(load(id).getString("world")), Step.UNDO); state(id, "undoing"); plugin.say("Putting the land back..."); }
        catch (IOException e) { plugin.getLogger().severe(e.toString()); plugin.say("I can't read my notes for that one."); }
    }
    void finishUndo() { String id = latest("undoing"::equals); if (id != null && !busy()) startUndo(id); } // after a restart in the middle of one
    void tick() { if (job != null) try { if (job.step()) { job.end(); job = null; } } catch (Exception e) { plugin.getLogger().log(java.util.logging.Level.SEVERE, "building failed", e); job.end(); job = null; plugin.say("I hit a problem and stopped. The details are in the server log."); } }
    void shutdown() { if (designer != null) { designer.descendants().forEach(ProcessHandle::destroy); designer.destroy(); } if (job != null) job.end(); mines.values().forEach(m -> { m.close(true); keep(m); }); }

    // ---- pictures
    private void picture(String id, Plan plan, World w) {
        boolean bridge = id.contains("bridge"); int[] lo = (plan.frame != null ? plan.frame[0] : plan.min).clone(), hi = (plan.frame != null ? plan.frame[1] : plan.max).clone(); lo[1] = bridge ? Math.max(lo[1], plan.spot[1] - 14) : !plan.sites.isEmpty() ? lo[1] - 6 : plan.spot[1] - 1; int x = plan.spot[0], z = plan.spot[2];
        if (bridge) { boolean eastWest = hi[0] - lo[0] > hi[2] - lo[2]; x = eastWest ? (lo[0] + hi[0]) / 2 : hi[0] + 20; z = eastWest ? hi[2] + 20 : (lo[2] + hi[2]) / 2; } // from the side
        plugin.camera.shoot(title(id), w, lo, hi, x + "," + z); int n = 1; // then each landmark on its own
        for (Plan.Site s : plan.sites) { int[] a = s.min().clone(), b = s.max().clone(); a[1]--; Bukkit.getScheduler().runTaskLater(plugin, () -> plugin.camera.quietly(title(id) + " - " + s.name().replaceAll("[^\\p{L}\\p{N} -]", ""), w, a, b, s.front()[0] + "," + s.front()[1]), 200L * n++); }
    }
    /** A picture of one of his builds if the player names it, or else of whatever they're looking at. */
    void picture(Player p, String said) {
        String id = named(said); if (id != null) try { World w = Bukkit.getWorld(load(id).getString("world")); if (w != null) { plugin.say("Smile!"); picture(id, new Plan(dir.resolve(id + ".plan")), w); return; } } catch (IOException e) { plugin.getLogger().warning(e.toString()); }
        plugin.say("Smile!"); Location l = p.getEyeLocation(); int x = l.getBlockX(), y = l.getBlockY(), z = l.getBlockZ(), far = 88; // through the player's own eyes
        plugin.camera.shoot("View", l.getWorld(), new int[] {x - far, y - 40, z - far}, new int[] {x + far, y + 70, z + far}, l.getX() + "," + l.getY() + "," + l.getZ() + "," + l.getYaw() + "," + l.getPitch());
    }

    // ---- mines
    private void keep(Mine m) { YamlConfiguration c = load(m.id); m.remember(c); save(m.id, c); }
    void openMines() { for (String id : builds()) if (id.startsWith("mine") && "done".equals(load(id).getString("state")) && !mines.containsKey(id)) try { World w = Bukkit.getWorld(load(id).getString("world")); JsonObject m = new Plan(dir.resolve(id + ".plan")).mine; if (w != null && m != null) mines.put(id, new Mine(plugin, id, w, m, load(id))); } catch (IOException e) { plugin.getLogger().severe("could not open " + id + ": " + e); } }
    void work() { if (Bukkit.getOnlinePlayers().isEmpty()) return; for (Mine m : List.copyOf(mines.values())) try { m.tick(); if (Bukkit.getCurrentTick() % 600 == 0) keep(m); } catch (Exception e) { plugin.getLogger().log(java.util.logging.Level.SEVERE, "mine trouble", e); m.paused = true; plugin.say("Something went wrong in the mine, so I stopped it. The details are in the server log."); } }
    boolean owns(Entity e) { return mines.values().stream().anyMatch(m -> m.owns(e)); }
    void askMine() { if (mines.isEmpty()) plugin.say("There's no mine yet. Say \"sparky establish a mining town\"."); mines.values().forEach(m -> plugin.say(m.report())); }
    void pauseMine(boolean stop) { if (mines.isEmpty()) { askMine(); return; } mines.values().forEach(m -> { m.paused = stop; keep(m); }); plugin.say(stop ? "Okay, the crew is putting down their picks." : "Back to work, crew!"); }

    enum Step { SAVE, BUILD, UNDO }

    private final class Job {
        final String id; final Plan plan; final World world; Step step; boolean repair; private int i, changed, told; private final List<int[]> tiles = new ArrayList<>(); private final Set<Long> held = new HashSet<>(); private CompletableFuture<?> loading;
        Job(String id, Plan plan, World world, Step step) {
            if (world == null) throw new IllegalStateException("that world isn't loaded"); this.id = id; this.plan = plan; this.world = world; this.step = step;
            for (int[][] r : plan.regions) for (int x = r[0][0]; x <= r[1][0]; x += TILE) for (int z = r[0][2]; z <= r[1][2]; z += TILE) tiles.add(new int[] {x, z, Math.min(TILE, r[1][0] + 1 - x), Math.min(TILE, r[1][2] + 1 - z), r[0][1], r[1][1] - r[0][1] + 1});
        }
        /** Keeps the needed chunks loaded, and lets go of the rest. True once they're ready. */
        private boolean ready(int x0, int z0, int x1, int z1) {
            boolean ok = true;
            for (int x = x0 >> 4; x <= x1 >> 4; x++) for (int z = z0 >> 4; z <= z1 >> 4; z++) { if (held.add(Chunk.getChunkKey(x, z))) { world.addPluginChunkTicket(x, z, plugin); } ok &= world.isChunkLoaded(x, z); }
            if (held.size() > 90) { held.removeIf(k -> { int x = (int) (long) k, z = (int) (k >> 32); if (x >= x0 >> 4 && x <= x1 >> 4 && z >= z0 >> 4 && z <= z1 >> 4) return false; world.removePluginChunkTicket(x, z, plugin); return true; }); }
            return ok;
        }
        void end() { for (long k : held) world.removePluginChunkTicket((int) k, (int) (k >> 32), plugin); held.clear(); }
        private NamespacedKey key(int n) { return new NamespacedKey("sparky", id + "_" + n); }

        boolean step() throws IOException { return switch (step) { case SAVE -> saveLand(); case BUILD -> build(); case UNDO -> undo(); }; }

        private boolean saveLand() throws IOException {
            int[] t = tiles.get(i); if (!ready(t[0], t[1], t[0] + t[2] - 1, t[1] + t[3] - 1)) return false;
            var m = Bukkit.getStructureManager(); Structure s = m.createStructure(); s.fill(new Location(world, t[0], t[4], t[1]), new BlockVector(t[2], t[5], t[3]), false); m.saveStructure(key(i), s);
            if (m.loadStructure(key(i), false) == null) throw new IOException("the saved land didn't read back");
            if (++i < tiles.size()) return false;
            i = 0; step = Step.BUILD; state(id, "building"); plugin.say("Saved. Building now!"); return false;
        }

        private Set<Bench.Cell> moving;
        private Set<Bench.Cell> moving() { if (moving == null) { moving = new HashSet<>(); for (String m : load(id).getStringList("moves")) { String[] p = m.split(" "); moving.add(new Bench.Cell(Integer.parseInt(p[0]), Integer.parseInt(p[1]), Integer.parseInt(p[2]))); } } return moving; }
        private boolean build() {
            long until = System.nanoTime() + BUDGET;
            while (i < plan.count) {
                int x = plan.x(i), z = plan.z(i); if (!world.isChunkLoaded(x >> 4, z >> 4) || !held.contains(Chunk.getChunkKey(x >> 4, z >> 4))) { if (!ready(x, z, x, z)) return false; }
                Block b = world.getBlockAt(x, plan.y(i), z); var want = plan.block(i); if (repair && plan.trials != null && (moving().contains(new Bench.Cell(x, plan.y(i), z)) || Bench.PARTS.matcher(want.getMaterial().getKey().getKey()).matches())) { i++; continue; } // a door that's open isn't broken
                if (!b.getBlockData().equals(want)) { if (b.getState(false) instanceof org.bukkit.block.Container c && !(b.getBlockData().getMaterial() == want.getMaterial())) c.getInventory().forEach(it -> { if (it != null) world.dropItemNaturally(b.getLocation().add(0.5, 1, 0.5), it); }); b.setBlockData(want, false); changed++; }
                i++;
                if ((i & 31) == 0 && System.nanoTime() > until) break;
            }
            int done = plan.count == 0 ? 100 : (int) (100L * i / plan.count);
            if (!repair && done >= told + 25 && done < 100) { told = done / 25 * 25; plugin.say(told + "% done. Working on: " + plan.phaseAt(i) + "."); }
            if (i < plan.count) return false;
            if (!repair) for (Plan.Creature c : plan.creatures) { ready((int) c.x(), (int) c.z(), (int) c.x(), (int) c.z()); Entity e = world.spawnEntity(new Location(world, c.x(), c.y(), c.z()), EntityType.valueOf(c.type().toUpperCase(Locale.ROOT))); e.addScoreboardTag("sparky-" + id); if (e instanceof IronGolem g) g.setPlayerCreated(true); if (e instanceof LivingEntity l) l.setRemoveWhenFarAway(false); }
            state(id, "done"); if (!repair) { World w = world; Bukkit.getScheduler().runTaskLater(plugin, () -> { if (plan.trials != null) prove(id, plan, w); else picture(id, plan, w); }, plan.trials != null ? 5 : 40); } if (plan.mine != null) openMines(); plugin.say(repair ? (changed == 0 ? "Every block is right where it should be." : "Fixed " + changed + " blocks.") : "All done! It's at " + plan.spot[0] + " " + plan.spot[1] + " " + plan.spot[2] + ". " + (plan.mine != null ? "The crew is starting to dig! Ask me \"how's the mine\"." : "Don't like it? Say \"sparky undo\".")); return true;
        }

        private boolean undo() throws IOException {
            int[] t = tiles.get(i); if (!ready(t[0], t[1], t[0] + t[2] - 1, t[1] + t[3] - 1)) return false;
            for (Entity e : world.getNearbyEntities(new org.bukkit.util.BoundingBox(t[0] - 24, t[4] - 20, t[1] - 24, t[0] + t[2] + 24, t[4] + t[5] + 20, t[1] + t[3] + 24))) if (e.getScoreboardTags().contains("sparky-" + id)) e.remove();
            Structure s = Bukkit.getStructureManager().loadStructure(key(i), false); if (s == null) throw new IOException("saved land is missing: " + key(i));
            s.place(new Location(world, t[0], t[4], t[1]), false, StructureRotation.NONE, Mirror.NONE, 0, 1f, new Random(0));
            if (++i < tiles.size()) return false;
            state(id, "undone"); plugin.say("Done. The land is back how it was."); return true;
        }
    }
}
