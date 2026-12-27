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

// Test both the real WebKit file origin and the native-to-page sample count.
// Reading after the save completes ensures the buffer came from IndexedDB.
- (void)checkSmokeRecording:(NSUInteger)attempts {
    NSString *script =
        @"(function(){var count=document.querySelectorAll('#score .tone').length;"
         "var saved=document.getElementById('original').getAttribute('data-saved');"
         "if(count===3 && saved==='yes' && !window.smokeAudio){"
         " window.smokeAudio='checking';"
         " var item=JSON.parse(localStorage.getItem('tabulate.v1')).takes[0];"
         " Originals.read(item.audioId).then(function(b){"
         "   window.smokeAudio=b && b.byteLength===144044 && new DataView(b).getUint32(24,true)===48000"
         "     ?'checking account':'Unexpected WAV';"
         "   if(window.smokeAudio!=='checking account')return;"
         "   window.addEventListener('plan-result',function(e){"
         "     var reply=e.detail;"
         "     if(reply.type!=='status'||typeof reply.apiConnected!=='boolean')return;"
         "     setTimeout(function(){"
         "       var submit=document.getElementById('planRequest'), key=document.getElementById('audioKey');"
         "       var state=submit && key && key.type==='password' && submit.disabled===!reply.apiConnected"
         "         && key.hidden===reply.apiConnected && document.getElementById('fixEffort');"
         "       window.smokeAudio=state?'ok':'Smart fix did not reflect API key status';"
         "     },0);"
         "   });"
         "   document.getElementById('ask').click();"
         " },function(e){window.smokeAudio=String(e);});"
         "}"
         "return [count,saved||'missing',window.smokeAudio||'waiting',document.getElementById('status').textContent];})()";
    [self.page evaluateJavaScript:script completionHandler:^(NSArray *items, NSError *error) {
        if (error) [self saveResult:error.localizedDescription];
        else if (items.count == 4 && [items[0] integerValue] == 3 &&
                 [items[1] isEqualToString:@"yes"] && [items[2] isEqualToString:@"ok"]) {
            [self saveResult:@"3 notes, original WAV saved at 48 kHz, Smart fix API status verified."];
        } else if (!attempts || (items.count == 4 && [items[1] isEqualToString:@"failed"])) {
            [self saveResult:[NSString stringWithFormat:@"Audio smoke test failed %@", items]];
        } else {
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 4), dispatch_get_main_queue(), ^{
                [self checkSmokeRecording:attempts - 1];
            });
        }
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
    [self checkSmokeRecording:40];
}
