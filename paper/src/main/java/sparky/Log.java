package sparky;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.logging.*;

/** One file that follows every order from the words a player typed to the finished build, with every error on the way. */
final class Log {
    final Path folder; private final Path file; private volatile String order = "-";
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"), ID = DateTimeFormatter.ofPattern("MMdd-HHmmss");
    Log(Path folder) throws IOException {
        this.folder = Files.createDirectories(folder).toAbsolutePath(); file = this.folder.resolve("sparky.log");
        if (Files.exists(file) && Files.size(file) > 5_000_000) Files.move(file, this.folder.resolve("sparky.old.log"), StandardCopyOption.REPLACE_EXISTING);
    }
    /** A new order has come in. While he works, everything still belongs to the order he's working on. */
    void heard(boolean busy) { if (!busy) order = LocalDateTime.now().format(ID); }
    void back(String to) { order = to; }
    String order() { return order; }
    /** The helper programs add lines to the same file, so each line is opened, added and closed. */
    synchronized void add(String what, String text) {
        try { Files.writeString(file, LocalDateTime.now().format(TIME) + " #" + order + " " + String.format("%-10s", what) + " " + text.replaceAll("\\s*\\R\\s*", " | ") + "\n", StandardCharsets.UTF_8, StandardOpenOption.CREATE, StandardOpenOption.APPEND); } catch (IOException ignored) { /* a log must never stop the work */ }
    }
    /** Copies the plugin's own warnings and errors here, with where they came from. */
    Handler errors() {
        return new Handler() {
            @Override public void publish(LogRecord r) {
                if (r.getLevel().intValue() < Level.WARNING.intValue()) return; StringWriter w = new StringWriter(); if (r.getThrown() != null) r.getThrown().printStackTrace(new PrintWriter(w)); add("ERROR", r.getMessage() + (r.getThrown() == null ? "" : " | " + w));
            }
            @Override public void flush() { }
            @Override public void close() { }
        };
    }
}
