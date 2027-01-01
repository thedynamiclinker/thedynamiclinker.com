package io.github.colonelpanic8.freefall

fun main() {
    val ceo = "https://ld0.org/yhwh/android/mobile/"
    check(LinkRequests.resolve("Open the CEO page.") == ceo)
    check(LinkRequests.resolve("Please install ABC House from ld0.org") == "https://ld0.org/yhwh/android/abc-house.apk")
    check(LinkRequests.resolve("download Ancestral") == "https://ld0.org/yhwh/android/ancestral.apk")
    check(LinkRequests.resolve("update all") == LinkRequests.UPDATES)
    check(LinkRequests.resolve("click on EXAMPLE.com/path?X=Y#yes") == "https://EXAMPLE.com/path?X=Y#yes")
    check(LinkRequests.resolve("Open https://example.com/a%20b") == "https://example.com/a%20b")
    for (input in listOf("don't open the CEO page", "open https://a.com and buy it", "open javascript:alert(1)",
        "open intent://unsafe", "open file:///storage/test", "open content://foo.com/doc", "open the blue button",
        "open https://ld0.org@evil.com/", "install Wobot from another website", "open https://a.com\nthen go",
        "analyze https://example.com", "https://example.com", "open https://bad host", "do not install ABC House")) {
        check(LinkRequests.resolve(input) == null) { input }
    }
    println("Link shortcut tests passed")
}
