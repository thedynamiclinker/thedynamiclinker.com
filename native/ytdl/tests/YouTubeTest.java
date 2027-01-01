package org.rootenterprise.ytdl;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.EnumSet;

import static org.rootenterprise.ytdl.DownloadIssue.*;
import static org.rootenterprise.ytdl.DownloadIssue.Next.*;

public final class YouTubeTest {
    private static final String ID = "_Abc-1234Xy";
    private static final String WATCH = "https://www.youtube.com/watch?v=" + ID;
    private static final String HEADER = "# Netscape HTTP Cookie File\n";
    private static final String LOGIN_ROW = ".youtube.com\tTRUE\t/\tTRUE\t0\tLOGIN_INFO\tsynthetic-login\n";
    private static final String SID = "www.youtube.com\tFALSE\t/\tTRUE\t2001\tSAPISID\tsynthetic-id\n";
    private static final String VALID = HEADER + LOGIN_ROW + SID;

    private static void links() {
        for (String url : new String[] {
                WATCH, "https://youtu.be/" + ID + "?si=discard#fragment",
                "HTTPS://M.YOUTUBE.COM:443/watch?list=discard&v=" + ID + "&t=30",
                "https://music.youtube.com/watch?v=" + ID,
                "https://youtube.com/shorts/" + ID, "https://www.youtube.com/embed/" + ID,
                "https://youtube.com/live/" + ID + "?next=https://example.org"
        }) assert WATCH.equals(YouTube.video(url)) : url;

        for (String url : new String[] {
                "", "not a URL", "http://youtu.be/" + ID, "https://youtu.be:444/" + ID,
                "https://youtu.be.attacker.test/" + ID, "https://notyoutube.com/watch?v=" + ID,
                "https://evil.youtube.com/watch?v=" + ID, "https://youtu.be@attacker.test/" + ID,
                "https://attacker.test@youtu.be/" + ID, "https://www.y\u043eutube.com/watch?v=" + ID,
                "https://youtube.com/redirect?q=" + WATCH, "https://example.org/#" + WATCH,
                "https://youtu.be/" + ID + "/extra", "https://youtu.be/short", WATCH + "a",
                WATCH + "&v=" + ID, WATCH + "%0a", "https://youtube.com/watch?list=" + ID
        }) assert YouTube.video(url).isEmpty() : url;
    }

    private static String parse(String text) throws IOException {
        ByteArrayInputStream in = new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8));
        return new String(YouTube.session(in, 2000), StandardCharsets.US_ASCII);
    }

    private static void reject(String text) throws IOException {
        try {
            parse(text);
            throw new AssertionError("Accepted an invalid session");
        } catch (YouTube.InvalidSession expected) {
            assert !expected.getMessage().contains("synthetic");
        }
    }

    private static void sessions() throws IOException {
        assert parse(VALID).equals(VALID);
        String mixed = "\uFEFF# HTTP Cookie File\n# synthetic comment\n#HttpOnly_"
                + LOGIN_ROW.replace("TRUE\t0", "FALSE\t") + SID.replace("2001", "2001.99")
                + SID.replace("2001", "2000") + SID.replace("www.", "music.")
                + SID.replace("/", "/account") + SID.replace("synthetic-id", "");
        assert parse(mixed.replace("\n", "\r\n")).equals(VALID);
        for (String name : new String[] {"__Secure-1PAPISID", "__Secure-3PAPISID"}) {
            String alternate = VALID.replace("SAPISID", name);
            assert parse(alternate).equals(alternate);
        }
        reject("");
        reject(LOGIN_ROW + SID);
        reject(HEADER + LOGIN_ROW);
        reject(HEADER + SID);
        reject(VALID.replace("2001", "2000"));
        reject(VALID.replace("2001", "1999.9"));
        reject(VALID.replace("2001", "-1"));
        reject(VALID.replace("2001", "99999999999999999999"));
        reject(VALID.replace("www.youtube.com", "youtube.com")); // Host-only apex cannot serve www.
        reject(VALID + SID.replace("www.youtube.com", "google.com"));
        reject(VALID + "#HttpOnly_" + SID.replace("youtube.com", "youtube.com.evil.test"));
        reject(VALID + SID.replace("youtube.com", "notyoutube.com"));
        for (String invalid : new String[] {";extra=1", "\tmore", "\rHeader", " blank", "\u0000"})
            reject(VALID.replace("synthetic-id", "synthetic-id" + invalid));
        reject(VALID.replace("SAPISID", "SAPISID=value"));
        reject(VALID.replace("FALSE", "unknown"));
        char[] padding = new char[256 * 1024 - VALID.length() - 1];
        Arrays.fill(padding, 'x');
        String atLimit = VALID + "#" + new String(padding);
        assert parse(atLimit).equals(VALID);
        reject(atLimit + "x");
    }

    private static void issue(DownloadIssue expected, String reason) {
        DownloadIssue issue = classify("ERROR: [youtube] " + ID + ": " + reason + " ?token=synthetic");
        assert issue == expected : reason + " classified as " + issue;
        assert !issue.explain(true, true).contains("synthetic");
        assert !issue.explain(false, false).contains("YouTube");
    }

    private static void failures() {
        issue(VERIFY, "Sign in to confirm you’re not a bot");
        issue(LOGIN, "Sign in to watch");
        issue(PRIVATE, "Private video. Sign in if you've been granted access");
        issue(AGE, "Sign in to confirm your age");
        issue(MEMBER, "Join this channel to get access to members-only content");
        issue(CAPTCHA, "Sign in and complete the CAPTCHA");
        issue(DRM, "This video is DRM protected. Sign in");
        issue(REGION, "Not available in your country");
        issue(RATE, "HTTP Error 429: Too Many Requests");
        issue(RATE, "This content isn’t available, try again later");
        issue(MEDIA, "Unable to download video data: HTTP Error 403: Forbidden");
        issue(OTHER, "HTTP Error 403: Forbidden");
        issue(FORMATS, "Requested format is not available");
        issue(SPACE, "No space left on device");
        issue(LINK, "Unsupported URL");
        issue(NETWORK, "Connection timed out");
        issue(OTHER, "Video unavailable");

        EnumSet<DownloadIssue> eligible = EnumSet.of(VERIFY, LOGIN, PRIVATE, AGE, MEMBER);
        for (DownloadIssue failure : DownloadIssue.values()) {
            for (int state = 0; state < 16; state++) {
                boolean youtube = (state & 1) != 0, signed = (state & 2) != 0;
                boolean saved = (state & 4) != 0, refreshed = (state & 8) != 0;
                Next actual = failure.next(youtube, signed, saved, refreshed);
                if (youtube && failure == MEDIA && !refreshed) assert actual == REFRESH;
                else if (youtube && eligible.contains(failure) && saved && !signed) assert actual == SIGN_IN;
                else assert actual == STOP : failure + " unexpectedly retried in state " + state;
            }
        }
    }

    public static void main(String[] args) throws IOException {
        links();
        sessions();
        failures();
        System.out.println("YTDL URL scope, session filtering, error and retry tests passed");
    }
}
