package sparky;

import io.papermc.paper.event.player.AsyncChatEvent;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer;
import org.bukkit.Bukkit;
import org.bukkit.command.*;
import org.bukkit.entity.*;
import org.bukkit.event.*;
import org.bukkit.event.entity.*;
import org.bukkit.event.player.*;
import org.bukkit.plugin.java.JavaPlugin;

public final class Sparky extends JavaPlugin implements Listener {
    private Body body; private Works works; final Camera camera = new Camera(this);

    Log log;
    @Override public void onEnable() {
        try { log = new Log(getDataFolder().toPath().resolve("logs")); } catch (IOException e) { throw new IllegalStateException(e); } getLogger().addHandler(log.errors()); log.add("STARTED", getPluginMeta().getVersion() + " on " + Bukkit.getVersion());
        getConfig().addDefault("node", "node"); getConfig().addDefault("claude", "claude"); getConfig().addDefault("design-model", "opus"); getConfig().addDefault("route-model", "haiku"); getConfig().addDefault("prompt-file", ""); getConfig().addDefault("pictures", ""); getConfig().addDefault("game-jar", ""); getConfig().addDefault("mine-ticks-per-block", 30); getConfig().options().copyDefaults(true); saveConfig(); for (String f : List.of("planner.mjs", "city.mjs", "route.mjs", "photo.mjs", "invent.mjs", "sandbox.mjs")) saveResource(f, true);
        body = new Body(this);
        try { works = new Works(this); } catch (IOException e) { throw new IllegalStateException(e); }
        getServer().getPluginManager().registerEvents(this, this);
        getServer().getScheduler().runTaskTimer(this, body::think, 20, 5); getServer().getScheduler().runTaskTimer(this, works::tick, 20, 1); getServer().getScheduler().runTaskTimer(this, works::work, 60, 1); getServer().getScheduler().runTaskLater(this, () -> { works.finishUndo(); works.openMines(); }, 40);
    }
    @Override public void onDisable() { if (works != null) works.shutdown(); if (body != null) body.remove(); }
    Path file(String name) { return getDataFolder().toPath().resolve(name).toAbsolutePath(); }
    Path planner() { return file("planner.mjs"); }
    void sync(Runnable r) { if (isEnabled()) getServer().getScheduler().runTask(this, r); }
    /** One of the bundled programs, told where to write its part of the log. */
    ProcessBuilder node(String... args) { List<String> all = new ArrayList<>(List.of(getConfig().getString("node", "node"))); all.addAll(List.of(args)); ProcessBuilder b = new ProcessBuilder(all); b.environment().put("SPARKY_LOGS", log.folder.toString()); b.environment().put("SPARKY_ORDER", log.order()); b.environment().put("SPARKY_LAB", "1"); return b; }
    void say(String text) { log.add("SAID", text); getServer().broadcast(Component.text("<Sparky> ", NamedTextColor.GOLD).append(Component.text(text, NamedTextColor.WHITE))); }

    @EventHandler(ignoreCancelled = true, priority = EventPriority.MONITOR) public void onChat(AsyncChatEvent e) {
        String text = PlainTextComponentSerializer.plainText().serialize(e.message()); String plain = text.toLowerCase(Locale.ROOT).replaceAll("[^a-z ]", "").trim(); boolean answer = plain.matches("yes|yeah|yep|no|nope");
        if (answer) sync(() -> { if (works.waiting() && e.getPlayer().hasPermission("sparky.build")) hear(e.getPlayer(), plain); }); // a plain yes is enough while he's waiting for one
        else if (text.toLowerCase(Locale.ROOT).matches(".*\\bspark(y|ey|ie)?\\b.*")) sync(() -> hear(e.getPlayer(), text));
    }
    @Override public boolean onCommand(CommandSender s, Command c, String label, String[] args) {
        String text = args.length == 0 ? "help" : String.join(" ", args);
        if (s instanceof Player p) hear(p, text);
        else if (args.length > 1 && Bukkit.getPlayerExact(args[0]) != null) hear(Bukkit.getPlayerExact(args[0]), String.join(" ", Arrays.copyOfRange(args, 1, args.length)));
        else s.sendMessage("From the console: sparky <player> <what to say>");
        return true;
    }

    /** Orders that are plain enough to need no thought, so they work at once. */
    private static final Set<Orders.Kind> PLAIN = EnumSet.of(Orders.Kind.HELP, Orders.Kind.YES, Orders.Kind.NO, Orders.Kind.STOP, Orders.Kind.RESUME, Orders.Kind.UNDO, Orders.Kind.REPAIR, Orders.Kind.LIST, Orders.Kind.PEACE, Orders.Kind.FOLLOW, Orders.Kind.STAY, Orders.Kind.FIGHT, Orders.Kind.MINE_REPORT, Orders.Kind.MINE_STOP, Orders.Kind.MINE_START, Orders.Kind.GARDEN, Orders.Kind.AZUMAYA, Orders.Kind.OFFICE);
    private static final Set<Orders.Kind> GROWNUP = EnumSet.complementOf(EnumSet.of(Orders.Kind.HELP, Orders.Kind.FOLLOW, Orders.Kind.STAY, Orders.Kind.FIGHT, Orders.Kind.PEACE, Orders.Kind.MINE_REPORT, Orders.Kind.LIST, Orders.Kind.UNKNOWN));
    private void hear(Player p, String said) {
        log.heard(works.busy()); org.bukkit.Location here = p.getLocation(); log.add("HEARD", p.getName() + " at " + here.getBlockX() + " " + here.getBlockY() + " " + here.getBlockZ() + ": " + said);
        boolean sure = Orders.SURE.matcher(said).find(); String typed = Orders.SURE.matcher(said).replaceAll(" ").trim(), text = typed;
        var longer = Orders.LONGER.matcher(typed); if (longer.find() && p.hasPermission("sparky.build")) { // chat stops at 256 characters, so long orders come from a book or a file
            boolean book = longer.group(1).equalsIgnoreCase("book"); String all = book ? book(p) : promptFile(); if (all == null) return;
            log.add("READ", all.length() + " characters from " + (book ? "a book" : "the prompt file") + ": " + all); if (all.length() >= LONGEST) say("That's longer than I can take in, so I'm only using the first 12,000 characters."); say("I've read your " + (book ? "book" : "prompt file") + ": " + String.format("%,d", all.split("\\s+").length) + " words."); text = all;
        }
        consider(p, here, typed, text, sure);
    }
    private static final int LONGEST = 12_000;
    /** The book the player holds, or else the first one they carry. */
    private String book(Player p) {
        List<org.bukkit.inventory.ItemStack> all = new ArrayList<>(List.of(p.getInventory().getItemInMainHand(), p.getInventory().getItemInOffHand())); for (var i : p.getInventory().getStorageContents()) if (i != null) all.add(i);
        for (var i : all) if (i.getItemMeta() instanceof org.bukkit.inventory.meta.BookMeta b && b.hasPages()) { StringBuilder t = new StringBuilder(); for (Component page : b.pages()) t.append(PlainTextComponentSerializer.plainText().serialize(page)).append(' '); String s = tidy(t.toString()); if (!s.isEmpty()) return s; }
        say("I don't see a book with writing in it. Write in a book and quill, hold it, and ask me again."); return null;
    }
    private Path promptPath() { String f = getConfig().getString("prompt-file", ""); return f.isBlank() ? file("prompt.txt") : Path.of(f); }
    private String promptFile() {
        Path f = promptPath(); try { if (Files.exists(f) && Files.size(f) < 1_000_000) { String s = tidy(Files.readString(f)); if (!s.isEmpty()) return s; } say("Your prompt file is empty. Paste what you want into " + f.getFileName() + ", save it, and ask me again."); if (!Files.exists(f)) Files.createFile(f); }
        catch (IOException e) { getLogger().log(java.util.logging.Level.WARNING, "could not read " + f, e); say("I couldn't read your prompt file. It has to be plain text."); } return null;
    }
    private static String tidy(String s) { String t = s.replaceAll("\\s+", " ").trim(); return t.substring(0, Math.min(LONGEST, t.length())); }
    private void consider(Player p, org.bukkit.Location here, String typed, String text, boolean sure) {
        boolean full = !typed.equals(text); var k = full ? Orders.Kind.CITY : Orders.parse(text); String thing = full ? null : Orders.thing(text);
        if (GROWNUP.contains(k) && !p.hasPermission("sparky.build")) { say("Sorry " + p.getName() + ", only a grown-up can ask me to do that one."); return; }
        boolean learned = thing != null && k == Orders.Kind.CREATE && works.knows(thing);
        if (PLAIN.contains(k) || learned || works.busy() && k != Orders.Kind.UNKNOWN || !p.hasPermission("sparky.build")) { act(p, here, typed, text, k, thing, "", sure); return; }
        say("Hmm, let me think..."); final var guess = k; String order = log.order();
        java.util.concurrent.CompletableFuture.supplyAsync(() -> { // a small, quick model works out what was meant
            try { Process run = node(file("route.mjs").toString(), getConfig().getString("claude", "claude"), getConfig().getString("route-model", "haiku"), works.library().toString(), text).redirectErrorStream(true).start(); run.getOutputStream().close(); String out = new String(run.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8).trim(); run.waitFor(); return com.google.gson.JsonParser.parseString(out.substring(out.lastIndexOf('\n') + 1)).getAsJsonObject(); }
            catch (IOException | InterruptedException e) { throw new java.util.concurrent.CompletionException(e); }
        }).whenComplete((a, bad) -> sync(() -> {
            log.back(order); if (!p.isOnline()) return;
            if (bad != null || !a.has("action")) { log.add("GUESSED", guess + " by its keywords, because the small model didn't answer" + (bad == null ? "" : ": " + bad)); act(p, here, typed, text, guess, thing, "", sure); return; }
            String action = a.get("action").getAsString(), what = a.get("thing").getAsString(), design = a.get("design").getAsString(); log.add("UNDERSTOOD", action + (what.isEmpty() ? "" : ": " + what) + (design.isEmpty() ? "" : ": " + design));
            if (action.equals("none")) { String reply = a.get("reply").getAsString(); say(reply.isEmpty() ? "I don't know that one. Say \"sparky what can you do\" and I'll tell you." : reply); return; }
            if (!works.busy()) works.machine = a.has("machine") && a.get("machine").getAsBoolean(); act(p, here, typed, text, Orders.kind(action), what.isEmpty() ? thing : what, design, sure);
        }));
    }
    private void act(Player p, org.bukkit.Location here, String typed, String text, Orders.Kind k, String thing, String design, boolean sure) {
        log.add("DOING", k + (thing == null ? "" : " " + thing) + (sure ? " (without asking)" : "")); if (GROWNUP.contains(k) && !works.busy()) works.sure = sure; // a word said while he plans doesn't change that order
        if (!design.isEmpty() && !works.busy()) { Path f = works.library().resolve(design); spot(here, typed, at -> works.plan(design.startsWith("bridge_") ? "bridge" : "made", p, at, f)); return; }
        switch (k) {
            case HELP -> { say("Say my name and then:"); say("follow me, stay, fight, don't fight"); say("fortify this village, make a city like Venice, or describe a whole place: a space academy with a harbor and a town"); say("establish a mining town (or: at 100 -200), how's the mine, stop mining, start mining"); say("stop building, keep going, check it, undo"); say("Long orders: write them in a book or your prompt file, then say build my book, or build my prompt"); say("I can build redstone too: hidden doors, hatches, lifts, code locks. I test every switch first"); say("Put -y on the end and I'll start without asking"); say("make a zen garden, now add an azumaya, give me an office building, build a bridge or a railroad bridge (look across the gap), take a picture. Or name anything else and I'll work out how"); if (!works.designs().isEmpty()) say("I've taught myself: " + String.join(", ", works.designs())); say("what have you built, take me there"); }
            case FOLLOW -> { body.call(p); say("Right behind you, " + p.getName() + "!"); }
            case STAY -> { body.following = false; say("Okay, I'll wait here."); }
            case FIGHT -> { body.fighting = true; if (!body.here()) body.call(p); say("I've got your back!"); }
            case PEACE -> { body.fighting = false; say("Okay, I won't fight."); }
            case FORTIFY -> works.plan("fort", p, here);
            case MINE -> spot(here, typed, at -> works.plan("mine", p, at));
            case GARDEN -> spot(here, typed, at -> works.plan("garden", p, at));
            case AZUMAYA -> spot(here, typed, at -> works.plan("azumaya", p, at));
            case OFFICE -> spot(here, typed, at -> works.plan("office", p, at));
            case BRIDGE -> spot(here, typed, at -> works.bridge(thing == null ? "bridge" : thing, p, at));
            case PHOTO -> works.picture(p, text);
            case CREATE -> spot(here, typed, at -> works.create(thing, p, at));
            case MINE_REPORT -> works.askMine();
            case MINE_STOP -> works.pauseMine(true);
            case MINE_START -> works.pauseMine(false);
            case VENICE -> works.plan("venice", p, here);
            case CITY -> spot(here, typed, at -> works.city(text, p, at));
            case YES -> works.accept();
            case NO -> { works.drop(); say("Okay, never mind."); }
            case STOP -> works.stop();
            case RESUME -> works.resume(false);
            case REPAIR -> works.resume(true);
            case UNDO -> works.askUndo();
            case LIST -> works.list();
            case VISIT -> works.visit(p, text);
            case UNKNOWN -> say("I don't know that one. Say \"sparky what can you do\" and I'll tell you.");
        }
    }

    /** Where the player means: the coordinates they gave, or else where they stand. */
    private void spot(org.bukkit.Location here, String text, java.util.function.Consumer<org.bukkit.Location> go) {
        int[] at = Orders.place(text); if (at == null) { go.accept(here); return; } var w = here.getWorld();
        w.getChunkAtAsync(at[0] >> 4, at[1] >> 4).thenAccept(c -> sync(() -> go.accept(w.getHighestBlockAt(at[0], at[1], org.bukkit.HeightMap.MOTION_BLOCKING_NO_LEAVES).getLocation())));
    }

    @EventHandler public void onQuit(PlayerQuitEvent e) { if (body.leader == e.getPlayer()) { body.leader = null; body.remove(); } }
    @EventHandler(ignoreCancelled = true) public void onHit(EntityDamageByEntityEvent e) { Entity by = e.getDamager() instanceof Projectile a && a.getShooter() instanceof Entity s ? s : e.getDamager(); if ((body.is(e.getEntity()) && by instanceof Player) || (body.is(by) && !(e.getEntity() instanceof Enemy))) e.setCancelled(true); }
    @EventHandler(ignoreCancelled = true) public void onCart(org.bukkit.event.vehicle.VehicleDestroyEvent e) { if (works.owns(e.getVehicle())) e.setCancelled(true); }
    @EventHandler public void onDeath(EntityDeathEvent e) { if (body.is(e.getEntity())) { e.getDrops().clear(); e.setDroppedExp(0); say("Ouch! I'll be right back."); } }
}
