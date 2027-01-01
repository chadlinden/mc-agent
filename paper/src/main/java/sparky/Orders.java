package sparky;

import java.util.Locale;

/** Turns what a player says into something Sparky can do. */
final class Orders {
    enum Kind { HELP, FOLLOW, STAY, FIGHT, PEACE, FORTIFY, MINE, MINE_REPORT, MINE_STOP, MINE_START, VENICE, GARDEN, AZUMAYA, OFFICE, BRIDGE, PHOTO, CREATE, CITY, YES, NO, STOP, RESUME, UNDO, REPAIR, LIST, VISIT, UNKNOWN }

    /** "-y" on an order means: don't ask, just do it. Phones turn -- into a long dash. */
    static final java.util.regex.Pattern SURE = java.util.regex.Pattern.compile("(?i)(?:^|\\s)[-\u2013\u2014]{1,2} ?y(?:es)?(?=[\\s.!\"]|$)");
    /** "build my book" or "read my prompt file": the order itself is written down somewhere with more room than chat. */
    static final java.util.regex.Pattern LONGER = java.util.regex.Pattern.compile("(?i)\\b(?:build|read|make|do|use|follow|from|generate|create|run|check)\\b.*\\b(?:my|the|this) (?:long |text )?(book|prompt|file)(?: file)?(?: (?:here|at\\b.*|please|now))?[.!]?$");
    static Kind kind(String action) { return switch (action) { case "known" -> Kind.CREATE; case "picture" -> Kind.PHOTO; default -> Kind.valueOf(action.toUpperCase(Locale.ROOT)); }; }
    static Kind parse(String said) {
        String t = said.toLowerCase(Locale.ROOT).replaceAll("[’']", "").replaceAll("[^a-z ]", " ").replaceAll("\\b(hey|hi|please|spark(?:y|ey|ie)?|can you|could you|now|ok|okay|alright|all right|um|uh)\\b", " ").replaceAll("\\s+", " ").trim();
        if (said.toLowerCase(Locale.ROOT).matches(".*what (can|do|could) you do.*") || t.matches("(help|commands|list commands|what)")) return Kind.HELP;
        if (t.matches("(stop|pause|quit) (the )?(mine|mining|digging)")) return Kind.MINE_STOP;
        if (t.matches("(start|resume|keep|restart|open) (the )?(mine|mining|digging)")) return Kind.MINE_START;
        if (t.matches("(hows|how is|whats in|check on|check) (the |our |my )?(mine|mining|crew)( going| doing)?|what (did|has|have) (the |our )?(mine|crew|they) (find|found)")) return Kind.MINE_REPORT;
        if (whole(t)) return Kind.CITY;
        if (t.matches(".*\\b(establish|found|set up|settle|build|make|start|create)\\b.*\\b(mine|mining|mineshaft)\\b.*")) return Kind.MINE;
        if (t.matches(".*\\b(take|snap|get|grab|shoot)\\b.*\\b(picture|pictures|photo|photos|screenshot|snapshot|pic)\\b.*|(picture|photo|screenshot)")) return Kind.PHOTO;
        if (t.matches("(yes|yeah|yep|do it|go ahead|go for it|build it|start)")) return Kind.YES;
        if (t.matches("(no|nope|never ?mind|cancel|forget it|dont)")) return Kind.NO;
        if (t.matches("(stop|pause|quit) (building|the build|work|working)")) return Kind.STOP;
        if (t.matches("(keep (going|building)|continue|resume|finish( it| building| the \\w+)?)")) return Kind.RESUME;
        if (t.matches("(undo|undo (it|that|the last one|the \\w+)|put it back|put the land back|take it (down|back))")) return Kind.UNDO;
        if (t.matches("(repair|fix|check) (it|that|the \\w+|venice)")) return Kind.REPAIR;
        if (t.matches("(what have you built|what did you build|where (is|are|was) .*|list( builds)?|builds)")) return Kind.LIST;
        if (t.matches("(take|bring|teleport) (me|us) (there|to .*)")) return Kind.VISIT;
        if (t.matches("(dont|do not|stop|no) (fight|fighting|attack|attacking)( .*)?|be peaceful|peace")) return Kind.PEACE;
        if (t.matches(".*\\bfortify\\b.*|.*\\b(build|make|put)\\b.*\\bwall\\b.*")) return Kind.FORTIFY;
        if (t.matches(".*\\bvenice\\b.*")) return Kind.VENICE;
        if (t.matches("(follow( me| us)?|come( here| on| with me| to me)?|lets go|here)")) return Kind.FOLLOW;
        if (t.matches("(stay|stop|wait)( here| there| put)?|stop following( me)?")) return Kind.STAY;
        if (t.matches("(fight|attack|defend|protect)( me| us| them| it)?|help me")) return Kind.FIGHT;
        String thing = thing(said); if (thing == null) return Kind.UNKNOWN;
        if (thing.matches("(\\w+ )?(zen|japanese) garden")) return Kind.GARDEN;
        if (thing.matches("(.* )?(azumaya|pavilion)")) return Kind.AZUMAYA;
        if (thing.matches("((big|tall|modern|glass) )*office( building| tower| block)?")) return Kind.OFFICE;
        if (thing.matches("(.* )?bridge( .*)?")) return Kind.BRIDGE;
        return Kind.CREATE;
    }
    /** True for a whole place rather than one thing: a city, a campus, or a long list of parts to join up. */
    private static boolean whole(String t) {
        if (!t.matches(".*\\b(build|make|give|create|design|want|generate|construct|need|plan|establish|found|set up)\\b.*") || t.matches(".*\\b(what|where|undo|take me|picture|photo)\\b.*")) return false;
        boolean list = t.length() > 70 && t.matches(".*\\b(with|and|connect|connected|plus)\\b.*"); if (list) return true;
        if (t.matches(".*\\b(venice|bridge|wall|mining|mine|garden)\\b.*")) return false;
        return t.matches(".*\\b(city|town|village|metropolis|colony|campus|academy|kingdom|district|neighbou?rhood|airport|spaceport|seaport|harbou?r|theme park|amusement park|university|resort|complex|settlement|suburb|downtown)\\b.*");
    }
    private static final java.util.regex.Pattern WANT = java.util.regex.Pattern.compile("(?:^|.* )(?:build|make|give|create|design|add|put|place|get|want|like|generate|construct|draw|spawn|need|show|erect|produce)(?: (?:me|us|up|in|to have))*(?: (?:a|an|the|another|some|one))? (.+?)(?: (?:(?:right |over |up )?(?:here|there)|in front of (?:me|us)|next to (?:me|us|it|that)|by (?:me|us|it)|at))*$");
    /** What a player asks him to build, such as "water tower", or null. */
    static String thing(String said) {
        String t = said.toLowerCase(Locale.ROOT).replaceAll("[’']", "").replaceAll("[^a-z ]", " ").replaceAll("\\b(hey|please|spark(?:y|ey|ie)?|can you|could you|now|ok|okay|alright|all right|um|uh|then|and then)\\b", " ").replaceAll("\\s+", " ").trim();
        var m = WANT.matcher(t); String x; if (m.matches()) x = m.group(1).trim(); else { var bare = java.util.regex.Pattern.compile("(?:a|an|some|another) (.{3,60})").matcher(t); if (!bare.matches()) return null; x = bare.group(1).trim(); }
        return x.isEmpty() || x.length() > 80 || x.matches("(it|that|this|something|anything|one|here|there)") ? null : x;
    }
    /** Reads "at 100 -200" or "at 100 70 -200" as x and z. */
    static int[] place(String said) {
        var m = java.util.regex.Pattern.compile("(-?\\d{1,7})[ ,]+(-?\\d{1,7})(?:[ ,]+(-?\\d{1,7}))?").matcher(said); if (!m.find()) return null;
        return new int[] {Integer.parseInt(m.group(1)), Integer.parseInt(m.group(3) == null ? m.group(2) : m.group(3))};
    }
    private Orders() { }
}
