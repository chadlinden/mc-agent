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

    @Override public void onEnable() {
        getConfig().addDefault("node", "node"); getConfig().addDefault("claude", "claude"); getConfig().addDefault("design-model", "opus"); getConfig().addDefault("pictures", ""); getConfig().addDefault("game-jar", ""); getConfig().addDefault("mine-ticks-per-block", 30); getConfig().options().copyDefaults(true); saveConfig(); for (String f : List.of("planner.mjs", "photo.mjs", "invent.mjs", "sandbox.mjs")) saveResource(f, true);
        body = new Body(this);
        try { works = new Works(this); } catch (IOException e) { throw new IllegalStateException(e); }
        getServer().getPluginManager().registerEvents(this, this);
        getServer().getScheduler().runTaskTimer(this, body::think, 20, 5); getServer().getScheduler().runTaskTimer(this, works::tick, 20, 1); getServer().getScheduler().runTaskTimer(this, works::work, 60, 1); getServer().getScheduler().runTaskLater(this, () -> { works.finishUndo(); works.openMines(); }, 40);
    }
    @Override public void onDisable() { if (works != null) works.shutdown(); if (body != null) body.remove(); }
    Path file(String name) { return getDataFolder().toPath().resolve(name).toAbsolutePath(); }
    Path planner() { return file("planner.mjs"); }
    void sync(Runnable r) { if (isEnabled()) getServer().getScheduler().runTask(this, r); }
    void say(String text) { getServer().broadcast(Component.text("<Sparky> ", NamedTextColor.GOLD).append(Component.text(text, NamedTextColor.WHITE))); }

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

    private void hear(Player p, String text) {
        var k = Orders.parse(text);
        boolean builds = switch (k) { case FORTIFY, MINE, MINE_STOP, MINE_START, VENICE, GARDEN, AZUMAYA, OFFICE, BRIDGE, PHOTO, CREATE, YES, NO, STOP, RESUME, UNDO, REPAIR, VISIT -> true; default -> false; };
        if (builds && !p.hasPermission("sparky.build")) { say("Sorry " + p.getName() + ", only a grown-up can ask me to do that one."); return; }
        switch (k) {
            case HELP -> { say("Say my name and then:"); say("follow me, stay, fight, don't fight"); say("fortify this village, make a city like Venice"); say("establish a mining town (or: at 100 -200), how's the mine, stop mining, start mining"); say("stop building, keep going, check it, undo"); say("make a zen garden, now add an azumaya, give me an office building, build a bridge or a railroad bridge (look across the gap), take a picture. Or name anything else and I'll work out how"); if (!works.designs().isEmpty()) say("I've taught myself: " + String.join(", ", works.designs())); say("what have you built, take me there"); }
            case FOLLOW -> { body.call(p); say("Right behind you, " + p.getName() + "!"); }
            case STAY -> { body.following = false; say("Okay, I'll wait here."); }
            case FIGHT -> { body.fighting = true; if (!body.here()) body.call(p); say("I've got your back!"); }
            case PEACE -> { body.fighting = false; say("Okay, I won't fight."); }
            case FORTIFY -> works.plan("fort", p, p.getLocation());
            case MINE -> spot(p, text, at -> works.plan("mine", p, at));
            case GARDEN -> spot(p, text, at -> works.plan("garden", p, at));
            case AZUMAYA -> spot(p, text, at -> works.plan("azumaya", p, at));
            case OFFICE -> spot(p, text, at -> works.plan("office", p, at));
            case BRIDGE -> spot(p, text, at -> works.bridge(Orders.thing(text), p, at));
            case PHOTO -> works.picture(p, text);
            case CREATE -> spot(p, text, at -> works.create(Orders.thing(text), p, at));
            case MINE_REPORT -> works.askMine();
            case MINE_STOP -> works.pauseMine(true);
            case MINE_START -> works.pauseMine(false);
            case VENICE -> works.plan("venice", p, p.getLocation());
            case OTHER_CITY -> say("Venice is the only city I know how to build so far.");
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
    private void spot(Player p, String text, java.util.function.Consumer<org.bukkit.Location> go) {
        int[] at = Orders.place(text); if (at == null) { go.accept(p.getLocation()); return; } var w = p.getWorld();
        w.getChunkAtAsync(at[0] >> 4, at[1] >> 4).thenAccept(c -> sync(() -> go.accept(w.getHighestBlockAt(at[0], at[1], org.bukkit.HeightMap.MOTION_BLOCKING_NO_LEAVES).getLocation())));
    }

    @EventHandler public void onQuit(PlayerQuitEvent e) { if (body.leader == e.getPlayer()) { body.leader = null; body.remove(); } }
    @EventHandler(ignoreCancelled = true) public void onHit(EntityDamageByEntityEvent e) { Entity by = e.getDamager() instanceof Projectile a && a.getShooter() instanceof Entity s ? s : e.getDamager(); if ((body.is(e.getEntity()) && by instanceof Player) || (body.is(by) && !(e.getEntity() instanceof Enemy))) e.setCancelled(true); }
    @EventHandler(ignoreCancelled = true) public void onCart(org.bukkit.event.vehicle.VehicleDestroyEvent e) { if (works.owns(e.getVehicle())) e.setCancelled(true); }
    @EventHandler public void onDeath(EntityDeathEvent e) { if (body.is(e.getEntity())) { e.getDrops().clear(); e.setDroppedExp(0); say("Ouch! I'll be right back."); } }
}
