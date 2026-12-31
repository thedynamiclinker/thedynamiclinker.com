package io.github.colonelpanic8.freefall.speech

import java.util.Locale

fun main() {
    val base = ReplyVoice("system", Locale.US, 300, 100, true, false)
    val hd = base.copy(name = "natural", quality = 500, latency = 300)
    val other = hd.copy(name = "UK", locale = Locale.UK)
    val invalid = listOf(
        hd.copy(name = "cloud", requiresNetwork = true), hd.copy(name = "pack", installed = false),
        hd.copy(name = "German", locale = Locale.GERMANY),
    )
    check(rankVoices(invalid, Locale.US, "cloud").isEmpty())
    val voices = invalid + listOf(base, hd, other)
    check(rankVoices(voices, Locale.US, base.name) == listOf(hd, base, other))
    check(rankVoices(voices.reversed(), Locale.UK, base.name).first() == other)
    check(rankVoices(listOf(hd, base.copy(quality = 500)), Locale.US, base.name).first() == hd)
    check(rankVoices(listOf(base.copy(locale = Locale.forLanguageTag("zh-Hans"))),
        Locale.forLanguageTag("zh-Hant"), null).isEmpty())
    check(spokenReply("  ## Directions\n- Tap **Home**\n- Use [Maps](https://example.com/)\n\nReady?")
        == "Directions. Tap Home. Use Maps. Ready?")
    check(spokenReply("It’s -2.5 °C.\n\nAre you sure?\n\nYes!") == "It’s -2.5 °C. Are you sure? Yes!")
    check(spokenReply("Keep x_y, 2 * 3 * 4, and `a_b`.") == "Keep x_y, 2 * 3 * 4, and a_b.")
    check(spokenReply("This line\nwraps.\n1. Open **Settings**\n2. Tap *Voice*")
        == "This line wraps. 1. Open Settings. 2. Tap Voice")
    check(spokenReply("你好！\n\n下次见。") == "你好！ 下次见。")
    check(spokenReply("Run this\n```bash\nls -a\n```\nThen check [Docs](https://example.org/page_(info)).")
        == "Run this. ls -a. Then check Docs.")
    check(spokenReply("   \t \n").isEmpty())
    println("Voice ranking and spoken replies passed")
}
