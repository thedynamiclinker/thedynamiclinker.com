package io.github.colonelpanic8.freefall.speech

import java.util.Locale

/** A small, testable view of the information supplied by the device's speech engine. */
internal data class ReplyVoice(
    val name: String,
    val locale: Locale,
    val quality: Int,
    val latency: Int,
    val installed: Boolean,
    val requiresNetwork: Boolean,
)

private val natural = Regex("natural|neural|enhanced|premium|studio", RegexOption.IGNORE_CASE)

internal fun rankVoices(voices: Collection<ReplyVoice>, target: Locale, current: String?): List<ReplyVoice> =
    voices.filter {
        it.installed && !it.requiresNetwork && it.locale.language == target.language &&
            (it.locale.script.isEmpty() || target.script.isEmpty() || it.locale.script == target.script)
    }.sortedWith(
        compareByDescending<ReplyVoice> { it.locale.country == target.country }
            .thenByDescending { it.quality }
            .thenByDescending { natural.containsMatchIn(it.name) }
            .thenByDescending { it.name == current }
            .thenBy { it.latency }
            .thenBy { it.name },
    )

// Keep the transcript intact. Only the spoken copy loses presentation markup.
private val marker = Regex("""^(?:#{1,6}|[-*+•]|>)\s+""")
private val numbered = Regex("""^\d+[.)]\s+""")
private val fence = Regex("""(?:```|~~~)[^`~]*""")
private val link = Regex("""!?\[([^\]]+)]\(https?://(?:[^\s()]++|\([^\s()]*\))++\)""")
private val emphasis = Regex("""(?<![\p{L}\p{N}])([*]{1,2}|_{1,2}|`)(\S(?:.*?\S)?)\1(?![\p{L}\p{N}])""")
private val spaces = Regex("""\s+""")

internal fun spokenReply(raw: String): String = buildString {
    var pause = false
    for (line in raw.lineSequence()) {
        val trimmed = line.trim()
        if (fence.matches(trimmed)) {
            pause = true
            continue
        }
        val item = marker.containsMatchIn(trimmed) || numbered.containsMatchIn(trimmed)
        val clean = trimmed.replace(marker, "").replace(link, "$1").replace(emphasis, "$2").replace(spaces, " ").trim()
        if (clean.isEmpty()) {
            pause = true
            continue
        }
        if (isNotEmpty()) {
            if ((pause || item) && last() !in ".,!?:;…。！？、，：；") append('.')
            append(' ')
        }
        append(clean)
        pause = item
    }
}
