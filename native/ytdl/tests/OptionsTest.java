package org.rootenterprise.ytdl;

import java.nio.charset.StandardCharsets;
import java.util.List;

public final class OptionsTest {
    public static void main(String[] args) {
        String url = "https://youtu.be/abc?t=1&list=PL";
        assert Options.firstLink("Watch ▶ (" + url + ").").equals(url);
        assert Options.firstLink("file:///tmp/test").isEmpty();
        assert Options.firstLink("https://user:x@www.example.com").isEmpty();
        assert Options.firstLink("http://www.example.com").isEmpty();
        Options y = new Options(url, Options.Mode.VIDEO, "Road_Trip", "", true);
        assert y.fileName("Tom & Jerry (Live!) + [Mix] #2?", "mp4").equals("road-trip-tom-and-jerry-live-mix-2.mp4");
        assert y.fileName("It’s “夏天”", "mkv").equals("road-trip-its-夏天.mkv");
        assert !y.arguments("ffmpeg", "qjs").contains("-f");
        Options yy = new Options(url, Options.Mode.MP3, "", "My Title.mp3", false);
        assert yy.fileName("Other Title", "mp3").equals("My Title.mp3");
        assert yy.arguments("ffmpeg", "qjs").contains("--extract-audio");
        assert yy.arguments("ffmpeg", "qjs").contains("mp3");
        Options best = new Options(url, Options.Mode.BEST, "", "../--exec=oops", false);
        List<String> command = best.arguments("ffmpeg", "qjs");
        assert command.contains("bv*+ba/b") && command.contains("--no-playlist");
        assert !command.toString().contains("oops") && !best.fileName("", "mp4").contains("/");
        assert command.get(command.size() - 1).equals(url) && command.get(command.size() - 2).equals("--");
        Options original = new Options(url, Options.Mode.VIDEO, "", "", false);
        assert original.fileName("...", "mp4").equals("download.mp4");
        assert original.fileName(String.join("", java.util.Collections.nCopies(80, "玉")), "mp4").getBytes(StandardCharsets.UTF_8).length <= 184;
        System.out.println("YTDL presets, links and filenames passed");
    }
}
