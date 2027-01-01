package io.github.colonelpanic8.freefall.recording

fun main() {
    for (prefix in listOf("", "Wobot ", "Wobot, ", "WOBoT, please ")) {
        for (target in listOf("recording", "screen recording", "the recording", "recording my screen")) {
            check(recordingCommand("  ${prefix}start $target! ") == true)
            check(recordingCommand("${prefix}stop $target.") == false)
        }
    }
    check(recordingCommand("Please start a recording") == true)
    check(recordingCommand("Stop recording now!") == false)
    for (message in listOf(
        null, "", "recording", "start", "stop", "Should I start recording?", "don't stop recording",
        "start recording soon", "start recording?", "Start recording and then stop recording",
        "Start voice recording", "Wobot would say start recording", "do not start screen recording",
        "stop recording the dog", "“start recording”", "robot start recording", "stop reviewing",
    )) check(recordingCommand(message) == null)
    for (message in listOf("pause", "Pause.", " Wobot, pause! ", "Please pause", "pause, please")) {
        check(pauseCommand(message))
        check(recordingCommand(message) == null)
    }
    for (message in listOf(
        null, "", "pause?", "unpause", "don't pause", "please don't pause", "pause the video",
        "pause recording", "pause the music", "I often say pause", "say pause", "“pause”",
        "stop recording", "pause and resume", "start recording", "resume",
    )) check(!pauseCommand(message))
    println("PASS explicit pause and recording commands and rejection of other text")
}
