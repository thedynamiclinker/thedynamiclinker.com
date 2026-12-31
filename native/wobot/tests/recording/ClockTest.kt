package io.github.colonelpanic8.freefall.recording

// Run from native/wobot with the Android SDK and AndroidX Core classes.jar on the compile path.
// kotlinc -cp "$ANDROID_JAR:$CORE_JAR" recording/RecordingWriter.kt tests/recording/ClockTest.kt -d /tmp/clock.jar
// kotlin -cp /tmp/clock.jar io.github.colonelpanic8.freefall.recording.ClockTestKt
fun main() {
    val epoch = 9_000_000_000L
    for (first in longArrayOf(epoch + 30_000, 0, epoch + 50_000_000)) {
        val clock = RecordingClock(epoch)
        // First delivery is 30 ms after start. Subsequent delivery varies,
        // while the projection itself stays at 30 fps.
        check(clock.video(first, epoch + 30_000) == 30_000L)
        check(clock.video(first + 33_333, epoch + 112_000) == 63_333L)
        check(clock.video(first + 66_666, epoch + 114_000) == 96_666L)
        // A duplicate timestamp or reset must not break MP4 sample ordering.
        check(clock.video(first + 66_666, epoch + 115_000) == 96_667L)
        check(clock.video(0, epoch + 180_000) == 180_000L)
        check(clock.video(33_333, epoch + 215_000) == 213_333L)
        // Split a 20 ms mixer block over two differently sized codec buffers.
        check(clock.audio(epoch + 30_000, 0, 384) == 30_000L)
        check(clock.audio(epoch + 30_000, 384, 576) == 38_000L)
        check(clock.audioEnd == 50_000L)
        check(clock.audio(epoch + 49_000, 0, 960) == 50_000L)
        check(clock.audio(epoch + 90_000, 0, 960) == 90_000L)
    }
    val clock = RecordingClock(epoch)
    check(clock.video(epoch + 1_000, epoch + 50_000) == 1_000L)
    check(clock.audio(epoch - 1, 0, 960) == 0L)
    repeat(180_000) { i ->
        val at = epoch + (i + 1) * 20_000L
        check(clock.audio(at, 0, 960) == at - epoch)
    }
    check(clock.audioEnd == 3_600_020_000L)
    println("PASS projection clocks, delivery jitter, resets, split buffers and one hour of A/V timing")
}
