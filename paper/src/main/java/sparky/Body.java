package sparky;

import java.util.Comparator;
import org.bukkit.*;
import org.bukkit.attribute.Attribute;
import org.bukkit.entity.*;
import org.bukkit.persistence.PersistentDataType;

/** Sparky himself: a small iron golem with a mind of his own. */
final class Body {
    private static final double TOO_FAR = 22, NEAR = 3.5;
    private final Sparky plugin; private final NamespacedKey mark;
    IronGolem golem; Player leader; boolean following = true, fighting = true;
    private Mob foe; private int tick, stuck, back; private Location last;

    Body(Sparky plugin) { this.plugin = plugin; mark = new NamespacedKey(plugin, "sidekick"); }
    boolean is(Entity e) { return e.getPersistentDataContainer().has(mark, PersistentDataType.BYTE); }

    void call(Player p) { leader = p; following = true; if (!here()) appear(spotBy(p)); else if (far(p)) golem.teleport(spotBy(p)); }
    boolean here() { return golem != null && golem.isValid(); }
    private boolean far(Player p) { return golem.getWorld() != p.getWorld() || golem.getLocation().distance(p.getLocation()) > TOO_FAR; }

    /** Not in the middle of flying somewhere. (He takes no harm from falls or water.) */
    private boolean settled() { return !leader.isFlying() && !leader.isGliding(); }

    private void appear(Location at) {
        remove();
        golem = at.getWorld().spawn(at, IronGolem.class, g -> {
            g.getPersistentDataContainer().set(mark, PersistentDataType.BYTE, (byte) 1);
            g.setPersistent(false); g.setRemoveWhenFarAway(false); // he's kept by this plugin, never saved in the world
            g.customName(net.kyori.adventure.text.Component.text("Sparky")); g.setCustomNameVisible(true); g.setPlayerCreated(true); g.setCanPickupItems(false);
            g.getAttribute(Attribute.SCALE).setBaseValue(0.6); g.getAttribute(Attribute.MOVEMENT_SPEED).setBaseValue(0.3); g.getAttribute(Attribute.FOLLOW_RANGE).setBaseValue(40);
        });
        Bukkit.getMobGoals().removeAllGoals(golem);
        golem.getWorld().spawnParticle(Particle.ELECTRIC_SPARK, golem.getLocation().add(0, 1, 0), 30, 0.4, 0.6, 0.4);
        foe = null; stuck = 0;
    }
    void remove() { if (golem != null) golem.remove(); golem = null; }

    private Location spotBy(Player p) {
        Location l = p.getLocation();
        for (int[] d : new int[][] {{-1, 0}, {1, 0}, {0, -1}, {0, 1}, {-2, 1}, {2, -1}}) for (int y = 1; y >= -2; y--) {
            Location t = l.getBlock().getLocation().add(d[0] + 0.5, y, d[1] + 0.5); var b = t.getBlock();
            if (b.isPassable() && !b.isLiquid() && b.getRelative(0, 1, 0).isPassable() && b.getRelative(0, -1, 0).isSolid()) return t;
        }
        return l;
    }

    /** Twice a second is not enough for a fight, so this runs every 5 ticks. */
    void think() {
        tick++;
        if (leader == null || !leader.isOnline()) { if (here() && Bukkit.getOnlinePlayers().isEmpty()) remove(); return; }
        if (!here()) { if (following && !leader.isDead() && ++back > 20) { back = 0; appear(spotBy(leader)); } return; }
        back = 0;
        if (golem.getHealth() < golem.getAttribute(Attribute.MAX_HEALTH).getValue() && tick % 8 == 0) golem.heal(1);
        if (following && !leader.isDead() && leader.getGameMode() != GameMode.SPECTATOR && far(leader)) { if (settled()) { golem.teleport(spotBy(leader)); foe = null; } return; }
        if (fight()) return;
        if (!following) { golem.getPathfinder().stopPathfinding(); return; }
        double d = golem.getLocation().distance(leader.getLocation());
        if (d < NEAR) { golem.getPathfinder().stopPathfinding(); golem.lookAt(leader); stuck = 0; return; }
        golem.getPathfinder().moveTo(leader, d > 9 ? 1.5 : 1.1);
        stuck = last != null && last.getWorld() == golem.getWorld() && last.distanceSquared(golem.getLocation()) < 0.02 ? stuck + 1 : 0; last = golem.getLocation();
        if (stuck > 16 && settled()) { golem.teleport(spotBy(leader)); stuck = 0; }
    }

    private boolean fight() {
        if (!fighting) { foe = null; return false; }
        Location home = following ? leader.getLocation() : golem.getLocation();
        if (foe == null || !foe.isValid() || foe.getWorld() != golem.getWorld() || foe.getLocation().distance(home) > 16)
            foe = golem.getNearbyEntities(12, 6, 12).stream().filter(e -> e instanceof Enemy && e instanceof Mob && !(e instanceof Creeper) && !(e instanceof Enderman) && !(e instanceof PigZombie) && e.customName() == null)
                .map(e -> (Mob) e).filter(golem::hasLineOfSight).min(Comparator.comparingDouble(m -> m.getLocation().distanceSquared(golem.getLocation()))).orElse(null);
        if (foe == null) return false;
        golem.lookAt(foe); golem.getPathfinder().moveTo(foe, 1.4);
        if (tick % 3 == 0 && golem.getLocation().distance(foe.getLocation()) < 2.6) golem.attack(foe);
        return true;
    }
}
