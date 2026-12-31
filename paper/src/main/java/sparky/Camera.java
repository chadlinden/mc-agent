package sparky;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.CompletionException;
import org.bukkit.*;

/** Takes pictures of the world, using the block pictures from the copy of the game on this computer. */
final class Camera {
    private final Sparky plugin; private boolean warned; private int count;
    Camera(Sparky plugin) { this.plugin = plugin; }

    /** The game's own jar, which holds what every block looks like. */
    private Path game() throws IOException {
        String set = plugin.getConfig().getString("game-jar", ""); if (!set.isBlank()) return Path.of(set); String home = System.getProperty("user.home"), data = System.getenv("APPDATA"); List<Path> found = new ArrayList<>();
        for (Path p : List.of(Path.of(home, "Library/Application Support/minecraft/versions"), Path.of(home, ".minecraft/versions"), Path.of(data == null ? home : data, ".minecraft/versions"))) if (Files.isDirectory(p)) try (var s = Files.find(p, 2, (f, a) -> f.toString().endsWith(".jar") && a.size() > 15_000_000)) { found.addAll(s.toList()); }
        String want = Bukkit.getMinecraftVersion(); return found.stream().min(Comparator.comparing((Path f) -> !f.getFileName().toString().endsWith(want + ".jar")).thenComparing(f -> -f.toFile().lastModified())).orElse(null);
    }
    private Path folder() { String set = plugin.getConfig().getString("pictures", ""); return set.isBlank() ? Path.of(System.getProperty("user.home"), "Pictures", "Sparky") : Path.of(set); }

    void shoot(String title, World world, int[] lo, int[] hi, String front) { shoot(title, world, lo, hi, front, false); }
    /** One of a set, so it isn't announced. */
    void quietly(String title, World world, int[] lo, int[] hi, String front) { shoot(title, world, lo, hi, front, true); }
    private void shoot(String title, World world, int[] lo, int[] hi, String front, boolean quiet) {
        int cx = Math.floorDiv(lo[0] + hi[0], 32), cz = Math.floorDiv(lo[2] + hi[2], 32), reach = Math.min(12, (Math.max(hi[0] - lo[0], hi[2] - lo[2]) / 2 + 30) / 16);
        Path map = plugin.getDataFolder().toPath().resolve("photo-" + count++ + ".tmp").toAbsolutePath();
        Scan.write(plugin, world, cx, cz, reach, Math.max(world.getMinHeight(), lo[1] - 14), Math.min(world.getMaxHeight() - 1, hi[1] + 3), map).thenApplyAsync(v -> {
            try {
                Path jar = game(); if (jar == null) return "nogame"; Files.createDirectories(folder());
                Path to = folder().resolve(title + " " + new java.text.SimpleDateFormat("yyyy-MM-dd HH.mm.ss").format(new Date()) + ".png");
                Process run = plugin.node(plugin.file("photo.mjs").toString(), map.toString(), jar.toString(), to.toString(), lo[0] + "," + lo[1] + "," + lo[2] + "," + hi[0] + "," + hi[1] + "," + hi[2], front).redirectErrorStream(true).start(); run.getOutputStream().close();
                String said = new String(run.getInputStream().readAllBytes()).trim(); if (run.waitFor() != 0) throw new IOException(said); plugin.log.add("PICTURE", to.toString()); return "ok";
            } catch (IOException | InterruptedException e) { throw new CompletionException(e); }
        }).whenComplete((said, bad) -> { try { Files.deleteIfExists(map); } catch (IOException ignored) { } plugin.sync(() -> {
            if (bad != null) { plugin.getLogger().log(java.util.logging.Level.WARNING, "picture failed", bad); plugin.say("My picture didn't come out. The details are in the server log."); }
            else if (said.equals("nogame")) { if (!warned) plugin.say("I can't take pictures: I need a copy of Minecraft Java on this computer to know what the blocks look like."); warned = true; }
            else if (!quiet) plugin.say("I took a picture! It's in the Sparky folder in your Pictures.");
        }); });
    }
}
