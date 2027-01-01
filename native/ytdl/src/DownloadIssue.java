package org.rootenterprise.ytdl;

import java.util.Locale;

/** Do not display raw extractor output. It can contain signed URLs and private data. */
enum DownloadIssue {
    VERIFY("YouTube wants to verify that you’re human. This can happen on public videos too.", true),
    LOGIN("YouTube asked you to sign in.", true),
    AGE("YouTube needs an account that meets the age requirement.", true),
    PRIVATE("This video is private. Use an account the owner invited.", true),
    MEMBER("This video needs an account with the right membership.", true),
    SESSION("Your saved YouTube session isn’t working. Reconnect YouTube.", true),
    CAPTCHA("YouTube needs a verification step. Open the video in YouTube to check."),
    DRM("This video uses DRM. YTDL can’t save it."),
    REGION("The video isn’t available in your region."),
    RATE("Too many requests. Wait a while before trying again."),
    MEDIA("The site refused the media file (HTTP 403). Try again later."),
    FORMATS("The site didn’t offer a usable download format. Try again later."),
    SPACE("Free up some space and try again."),
    LINK("This link is unsupported. Try the direct video link."),
    NETWORK("Check your connection and try again."),
    OTHER("Couldn’t get this video. Check the link and try again.");

    final String message;
    final boolean account;
    DownloadIssue(String message) { this(message, false); }
    DownloadIssue(String message, boolean account) { this.message = message; this.account = account; }

    static DownloadIssue classify(String line) {
        String e = line.toLowerCase(Locale.ROOT).replace('’', '\'');
        if (e.contains("space left")) return SPACE;
        if (e.contains("unsupported url")) return LINK;
        if (e.contains("drm protected") || e.contains("drm-protected") || e.contains("protected by drm")
                || e.contains("has drm") || e.contains("is drm") || e.contains("digital rights management")) return DRM;
        if (e.contains("429:") || e.contains("too many requests") || e.contains("rate-limit")
                || e.contains("rate limit") || e.contains("this content isn't available, try again later")) return RATE;
        if (e.contains("your country") || e.contains("your region") || e.contains("geo-restricted")) return REGION;
        if (e.contains("captcha")) return CAPTCHA;
        if (e.contains("not a bot") || e.contains("confirm you're human")) return VERIFY;
        if (e.contains("private video") || e.contains("video is private")) return PRIVATE;
        if (e.contains("confirm your age") || e.contains("verify your age") || e.contains("age-restricted")
                || e.contains("age confirmation")) return AGE;
        if (e.contains("members-only") || e.contains("members only") || e.contains("join this channel")
                || e.contains("channel's members") || e.contains("premium only")) return MEMBER;
        if (e.contains("sign in") || e.contains("login required") || e.contains("login details are needed")) return LOGIN;
        if (e.contains("http error 403") && e.contains("unable to download video data")) return MEDIA;
        if (e.contains("requested format") || e.contains("no video formats") || e.contains("no formats")) return FORMATS;
        if (e.contains("network") || e.contains("timed out") || e.contains("resolve")
                || e.contains("connection") || e.contains("name or service not known")) return NETWORK;
        return OTHER;
    }

    String explain(boolean youtube, boolean signed) {
        if (!youtube && (account || this == CAPTCHA)) return "The site requires sign-in or verification for this video.";
        if (signed && (this == LOGIN || this == VERIFY))
            return "YouTube still asks for verification. Check the video in YouTube or reconnect your account.";
        return message;
    }

    enum Next { STOP, REFRESH, SIGN_IN }
    Next next(boolean youtube, boolean signed, boolean saved, boolean refreshed) {
        if (!youtube) return Next.STOP;
        if (this == MEDIA && !refreshed) return Next.REFRESH;
        if (account && this != SESSION && !signed && saved) return Next.SIGN_IN;
        return Next.STOP;
    }
}
