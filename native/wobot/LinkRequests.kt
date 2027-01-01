package io.github.colonelpanic8.freefall

import java.net.URI
import java.util.Locale

/** Local shortcuts only for an exact, user-submitted request. Never parse screen text or model output here. */
internal object LinkRequests {
    const val CEO = "https://ld0.org/yhwh/android/mobile/"
    const val UPDATES = "yhwh-cloud-updates://suite/"
    private val apps = mapOf(
        "abc house" to "abc-house", "a b c house" to "abc-house",
        "ancestral" to "ancestral", "wobot" to "wobot", "tabulate" to "tabulate",
        "yhwh mobile" to "yhwh-mobile", "yhwh cloud" to "yhwh-cloud",
        "yhwh alarm" to "alarm", "yhwh weather" to "weather", "we board" to "weboard",
        "nostalgia" to "nostalgia", "optimal" to "optimal", "ytdl" to "ytdl",
        "touchris 2" to "touchris-2", "dos" to "loom",
        "yhwh health" to "yhwh-journal", "yhwh helth" to "yhwh-helth", "yhwh health original" to "yhwh-health",
    )
    private val navigate = Regex("""(?i)(?:please +)?(?:open|visit|go to|follow|tap|click(?: on)?|download) +(?:the +link +)?(\S+)""")
    private val download = Regex("""(?:install|download|update) (.+?)(?: from (?:ld0\.org|the ceo page|my website))?""")

    fun resolve(input: String?): String? {
        val text = input?.trim()?.takeIf { it.length in 1..4096 } ?: return null
        val normal = text.lowercase(Locale.ROOT).removePrefix("please ").removeSuffix(".")
        when (normal) {
            "open ceo", "open the ceo page", "open ceo page", "open my app store",
            "open ld0 downloads", "open the ceo link", "open ceo downloads" -> return CEO
            "open update all", "update all", "update all apps" -> return UPDATES
        }
        val name = download.matchEntire(normal)?.groupValues?.get(1)
        if (name != null && name in apps) return "https://ld0.org/yhwh/android/${apps.getValue(name)}.apk"
        val target = navigate.matchEntire(text)?.groupValues?.get(1) ?: return null
        val url = if ("://" in target) target else "https://$target"
        val uri = runCatching { URI(url) }.getOrNull() ?: return null
        val host = uri.host ?: return null
        if (uri.scheme.lowercase(Locale.ROOT) !in setOf("http", "https") || uri.rawUserInfo != null ||
            '.' !in host || uri.port !in -1..65535 || target.any { it.isWhitespace() || it.isISOControl() }) return null
        return uri.toASCIIString().replaceFirst(uri.scheme, uri.scheme.lowercase(Locale.ROOT))
    }
}
