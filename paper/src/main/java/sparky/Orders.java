package sparky;

import java.util.Locale;

/** Turns what a player says into something Sparky can do. */
final class Orders {
    enum Kind { HELP, FOLLOW, STAY, FIGHT, PEACE, FORTIFY, VENICE, OTHER_CITY, YES, NO, STOP, RESUME, UNDO, REPAIR, LIST, VISIT, UNKNOWN }

    static Kind parse(String said) {
        String t = said.toLowerCase(Locale.ROOT).replaceAll("[’']", "").replaceAll("[^a-z ]", " ").replaceAll("\\b(hey|hi|please|sparky|can you|could you|now|ok|okay)\\b", " ").replaceAll("\\s+", " ").trim();
        if (said.toLowerCase(Locale.ROOT).matches(".*what (can|do|could) you do.*") || t.matches("(help|commands|list commands|what)")) return Kind.HELP;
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
        if (t.matches(".*\\b(build|make)\\b.*\\bcity\\b.*")) return Kind.OTHER_CITY;
        if (t.matches("(follow( me| us)?|come( here| on| with me| to me)?|lets go|here)")) return Kind.FOLLOW;
        if (t.matches("(stay|stop|wait)( here| there| put)?|stop following( me)?")) return Kind.STAY;
        if (t.matches("(fight|attack|defend|protect)( me| us| them| it)?|help me")) return Kind.FIGHT;
        return Kind.UNKNOWN;
    }
    private Orders() { }
}
