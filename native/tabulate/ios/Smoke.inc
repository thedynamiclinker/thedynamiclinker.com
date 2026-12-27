// Simulator builds only. Run the Record button through the actual message
// handler and the same native sample conversion as a live input tap.
- (void)saveResult:(NSString *)result {
    NSString *path = [NSHomeDirectory() stringByAppendingPathComponent:@"Documents/smoke.txt"];
    [result writeToFile:path atomically:YES encoding:NSUTF8StringEncoding error:nil];
}

- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation {
    if (![NSProcessInfo.processInfo.arguments containsObject:@"--smoke"]) return;
    [view evaluateJavaScript:@"if (!window.webkit.messageHandlers.tabulatePlan) throw new Error('Account module did not load');document.getElementById('record').click()" completionHandler:^(id value, NSError *error) {
        if (error) [self saveResult:error.localizedDescription];
    }];
}

- (void)smokeTake {
    AVAudioFormat *format = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:48000 channels:1];
    AVAudioPCMBuffer *buffer = [[AVAudioPCMBuffer alloc] initWithPCMFormat:format frameCapacity:2400];
    buffer.frameLength = buffer.frameCapacity;
    [self send:@"start" value:@48000];
    for (NSNumber *hz in @[@110, @147, @196]) {
        for (int b = 0; b < 10; ++b) {
            for (int i = 0; i < 2400; ++i) {
                double t = (b * 2400 + i) / 48000.0;
                buffer.floatChannelData[0][i] = b < 8 ? 0.45 * exp(-4 * t) * sin(2 * M_PI * hz.doubleValue * t) : 0;
            }
            [self send:@"pcm" value:EncodePCM(buffer)];
        }
    }
    [self send:@"stop" value:@""];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        [self.page evaluateJavaScript:@"[document.querySelectorAll('#score .tone').length,document.getElementById('status').textContent]"
                    completionHandler:^(NSArray *items, NSError *error) {
            if (error) [self saveResult:error.localizedDescription];
            else [self saveResult:[NSString stringWithFormat:@"%@ notes, %@", items.firstObject, items.lastObject]];
        }];
    });
}
