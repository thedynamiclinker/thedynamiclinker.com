#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <AVFoundation/AVFoundation.h>
#import <math.h>
#import "AudioAgent.inc"

// AVAudioEngine supplies native-rate float samples. Preserve the first channel
// of a stereo interface, including units that put a dry signal on one side.
static NSString *EncodePCM(AVAudioPCMBuffer *buffer) {
    NSMutableData *data = [NSMutableData dataWithLength:buffer.frameLength * sizeof(int16_t)];
    int16_t *out = data.mutableBytes;
    const float *in = buffer.floatChannelData[0];
    NSUInteger stride = buffer.stride;
    for (NSUInteger i = 0; i < buffer.frameLength; ++i) {
        out[i] = (int16_t)lrintf(32767 * fminf(1, fmaxf(-1, in[i * stride])));
    }
    return [data base64EncodedStringWithOptions:0];
}

@protocol AccountHandler <WKScriptMessageHandler>
- (instancetype)initWithPresenter:(UIViewController *)presenter;
@end

// WKUserContentController owns its script handlers.
@interface TabulateBridge : NSObject <WKScriptMessageHandler>
@property (nonatomic, weak) id<WKScriptMessageHandler> target;
@end
@implementation TabulateBridge
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    [self.target userContentController:controller didReceiveScriptMessage:message];
}
@end

// One private directory per export. The share sheet keeps the file alive until
// the receiving app has finished reading it, including on an iPad popover.
@interface TabulateAudioExport : NSObject
@property (nonatomic, strong) NSURL *directory, *file;
@property (nonatomic, strong) NSOutputStream *stream;
@property (nonatomic, copy) NSString *instructions;
@property (nonatomic, strong) AudioAgent *agent;
@property (nonatomic) NSUInteger size;
@property (nonatomic) BOOL busy;
@end

@implementation TabulateAudioExport
- (BOOL)writeBlock:(NSData *)block {
    const uint8_t *bytes = block.bytes;
    NSUInteger offset = 0;
    while (offset < block.length) {
        NSInteger count = [self.stream write:bytes + offset maxLength:block.length - offset];
        if (count <= 0) return NO;
        offset += (NSUInteger)count;
    }
    return YES;
}

- (BOOL)accept:(NSString *)command {
    // Only an explicit share request includes text. Keep the exact edit
    // instructions and reply format alongside this one temporary file.
    BOOL upload = [command hasPrefix:@"agentAudio:"];
    if (upload || [command hasPrefix:@"shareAudio:"]) {
        if (self.file) return NO;
        NSString *payload = [command substringFromIndex:11];
        NSData *json = [payload dataUsingEncoding:NSUTF8StringEncoding];
        if (!json) return NO;
        NSDictionary *request = [NSJSONSerialization JSONObjectWithData:json options:0 error:NULL];
        if (![request isKindOfClass:NSDictionary.class]) return NO;
        NSString *suffix = request[@"ext"], *text = request[@"text"];
        NSArray *types = @[@"wav", @"mp3", @"m4a", @"ogg", @"webm", @"aac", @"flac", @"mp4", @"caf", @"aif"];
        if (![suffix isKindOfClass:NSString.class] || ![types containsObject:suffix] ||
            ![text isKindOfClass:NSString.class] || text.length > 74000 ||
            ![text stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length) return NO;
        self.instructions = text;
        if (upload) {
            self.agent = [[AudioAgent alloc] initWithRequest:request];
            if (!self.agent) return NO;
        }
        command = [@"audio:open:" stringByAppendingString:suffix];
    }
    if ([command hasPrefix:@"audio:open:"] && command.length <= 15 && !self.file) {
        NSString *suffix = [command substringFromIndex:11];
        NSArray *types = @[@"wav", @"m4a", @"mp3", @"ogg", @"flac", @"aac", @"mp4", @"webm", @"caf", @"aif", @"bin"];
        if (![types containsObject:suffix]) return NO;
        NSURL *temp = [NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES];
        NSURL *folder = [temp URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
        if (![NSFileManager.defaultManager createDirectoryAtURL:folder withIntermediateDirectories:NO
                                                     attributes:nil error:NULL]) return NO;
        self.directory = folder;
        self.file = [[folder URLByAppendingPathComponent:@"Tabulate"] URLByAppendingPathExtension:suffix];
        self.stream = [NSOutputStream outputStreamWithURL:self.file append:NO];
        [self.stream open];
        if (self.stream.streamStatus != NSStreamStatusOpen) return NO;
        if (!self.agent) return YES;
        NSDictionary *mime = @{@"wav":@"audio/wav", @"mp3":@"audio/mpeg", @"m4a":@"audio/mp4",
                               @"ogg":@"audio/ogg", @"webm":@"audio/webm", @"aac":@"audio/aac",
                               @"flac":@"audio/flac", @"mp4":@"audio/mp4", @"caf":@"audio/x-caf", @"aif":@"audio/aiff"};
        NSString *header = [NSString stringWithFormat:
            @"--%@\r\nContent-Disposition: form-data; name=\"instructions\"\r\n"
             "Content-Type: text/plain; charset=utf-8\r\n\r\n%@\r\n"
             "--%@\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"audio.%@\"\r\n"
             "Content-Type: %@\r\n\r\n",
            self.agent.boundary, self.instructions, self.agent.boundary, suffix, mime[suffix]];
        self.instructions = nil;
        return [self writeBlock:[header dataUsingEncoding:NSUTF8StringEncoding]];
    }
    if (!self.stream) return NO;
    if ([command isEqualToString:@"audio:finish"] && self.size > 0) {
        if (self.agent) {
            NSString *end = [NSString stringWithFormat:@"\r\n--%@--\r\n", self.agent.boundary];
            if (![self writeBlock:[end dataUsingEncoding:NSUTF8StringEncoding]]) return NO;
        }
        [self.stream close];
        BOOL ok = self.stream.streamStatus == NSStreamStatusClosed && !self.stream.streamError;
        self.stream = nil;
        return ok;
    }
    if (![command hasPrefix:@"audio:data:"] || command.length > 11 + 65536) return NO;
    NSString *payload = [command substringFromIndex:11];
    NSData *chunk = [[NSData alloc] initWithBase64EncodedString:payload options:0];
    NSUInteger maxBytes = (self.agent ? 24 : 250) * 1024 * 1024;
    if (!chunk.length || chunk.length > 49152 || self.size + chunk.length > maxBytes ||
        ![[chunk base64EncodedStringWithOptions:0] isEqualToString:payload]) return NO;
    if (![self writeBlock:chunk]) return NO;
    self.size += chunk.length;
    return YES;
}

- (void)dealloc {
    [_agent cancel];
    [_stream close];
    if (_directory) [NSFileManager.defaultManager removeItemAtURL:_directory error:NULL];
}
@end

@interface TabulateView : UIViewController <WKNavigationDelegate, WKScriptMessageHandler>
@property (nonatomic, strong) WKWebView *page;
@property (nonatomic, strong) NSURL *index;
@property (nonatomic, strong) AVAudioEngine *engine;
@property (nonatomic, strong) TabulateAudioExport *exporting;
@property (nonatomic, assign) NSUInteger generation;
@property (nonatomic, assign) BOOL pending, sessionActive, tapped, received;
- (void)stop;
#if TARGET_OS_SIMULATOR
- (void)smokeTake;
#endif
@end

@implementation TabulateView

- (UIStatusBarStyle)preferredStatusBarStyle {
    if (@available(iOS 13, *)) return UIStatusBarStyleDarkContent;
    return UIStatusBarStyleDefault;
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:245/255. green:240/255. blue:228/255. alpha:1];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.allowsInlineMediaPlayback = YES;
    config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
    TabulateBridge *bridge = [TabulateBridge new];
    bridge.target = self;
    [config.userContentController addScriptMessageHandler:bridge name:@"tabulate"];
    if (@available(iOS 15.0, *)) {
        NSURL *url = [NSBundle.mainBundle.privateFrameworksURL URLByAppendingPathComponent:@"TabulateAccount.framework"];
        NSBundle *bundle = [NSBundle bundleWithURL:url];
        if ([bundle loadAndReturnError:nil]) {
            Class handler = NSClassFromString(@"TabulateAccount");
            id<AccountHandler> account = [(id<AccountHandler>)[handler alloc] initWithPresenter:self];
            if (account) [config.userContentController addScriptMessageHandler:account name:@"tabulatePlan"];
        }
    }
    self.page = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.page.navigationDelegate = self;
    self.page.opaque = NO;
    self.page.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    self.page.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:self.page];
    UILayoutGuide *area = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [self.page.leadingAnchor constraintEqualToAnchor:area.leadingAnchor],
        [self.page.trailingAnchor constraintEqualToAnchor:area.trailingAnchor],
        [self.page.topAnchor constraintEqualToAnchor:area.topAnchor],
        [self.page.bottomAnchor constraintEqualToAnchor:area.bottomAnchor]
    ]];
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    [center addObserver:self selector:@selector(interrupted:) name:AVAudioSessionInterruptionNotification object:nil];
    [center addObserver:self selector:@selector(interrupted:) name:AVAudioSessionRouteChangeNotification object:nil];
    [center addObserver:self selector:@selector(interrupted:) name:AVAudioEngineConfigurationChangeNotification object:nil];
    [center addObserver:self selector:@selector(interrupted:) name:AVAudioSessionMediaServicesWereResetNotification object:nil];
    self.index = [NSBundle.mainBundle URLForResource:@"index" withExtension:@"html" subdirectory:@"web"];
    [self.page loadFileURL:self.index allowingReadAccessToURL:self.index.URLByDeletingLastPathComponent];
}

- (BOOL)isLocal:(NSURL *)url {
    return url.isFileURL && [url.path isEqualToString:self.index.path];
}

- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
        decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    BOOL allowed = action.targetFrame.isMainFrame && [self isLocal:action.request.URL];
    decisionHandler(allowed ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    [self releaseInput];
    self.exporting = nil;
    [view loadFileURL:self.index allowingReadAccessToURL:self.index.URLByDeletingLastPathComponent];
}

- (void)send:(NSString *)event value:(id)value {
    NSData *json = [NSJSONSerialization dataWithJSONObject:@[event, value] options:0 error:nil];
    NSString *args = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
    NSString *script = [NSString stringWithFormat:@"window.tabulateInput.apply(window,%@)", args];
    [self.page evaluateJavaScript:script completionHandler:nil];
}

- (void)releaseInput {
    ++_generation; // Invalidate pending permission requests and queued audio.
    self.pending = NO;
    if (self.tapped) [self.engine.inputNode removeTapOnBus:0];
    self.tapped = NO;
    [self.engine stop];
    self.engine = nil;
    if (self.sessionActive) {
        AVAudioSession *session = AVAudioSession.sharedInstance;
        [session setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:nil];
        [session setCategory:AVAudioSessionCategoryPlayback mode:AVAudioSessionModeDefault
                     options:AVAudioSessionCategoryOptionMixWithOthers error:nil];
        self.sessionActive = NO;
        UIApplication.sharedApplication.idleTimerDisabled = NO;
    }
}

- (void)stop {
    if (!self.pending && !self.engine) return;
    [self releaseInput];
    [self send:@"stop" value:@""];
}

- (void)fail:(NSString *)message {
    [self releaseInput];
    [self send:@"error" value:message ?: @"Could not start the microphone."];
}

- (void)interrupted:(NSNotification *)notification {
    if ([notification.name isEqualToString:AVAudioSessionInterruptionNotification] &&
        [notification.userInfo[AVAudioSessionInterruptionTypeKey] unsignedIntegerValue] != AVAudioSessionInterruptionTypeBegan) return;
    if ([notification.name isEqualToString:AVAudioSessionRouteChangeNotification]) {
        NSUInteger reason = [notification.userInfo[AVAudioSessionRouteChangeReasonKey] unsignedIntegerValue];
        if (reason != AVAudioSessionRouteChangeReasonOldDeviceUnavailable &&
            reason != AVAudioSessionRouteChangeReasonNewDeviceAvailable) return;
    }
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!self.engine) return;
        if ([notification.name isEqualToString:AVAudioEngineConfigurationChangeNotification] &&
            notification.object != self.engine) return;
        [self fail:@"Recording interrupted. Check your input and tap Record again."];
    });
}

- (void)capture:(NSUInteger)token {
    AVAudioSession *session = AVAudioSession.sharedInstance;
    NSError *error = nil;
    self.sessionActive = YES;
    if (![session setCategory:AVAudioSessionCategoryPlayAndRecord mode:AVAudioSessionModeMeasurement
                       options:AVAudioSessionCategoryOptionDefaultToSpeaker error:&error] ||
        ![session setActive:YES error:&error]) {
        [self fail:error.localizedDescription];
        return;
    }
    for (AVAudioSessionPortDescription *input in session.availableInputs) {
        if ([input.portType isEqualToString:AVAudioSessionPortUSBAudio]) {
            if (![session setPreferredInput:input error:&error]) {
                [self fail:error.localizedDescription];
                return;
            }
            break;
        }
    }
    self.engine = [AVAudioEngine new];
    AVAudioInputNode *input = self.engine.inputNode;
    AVAudioFormat *hardware = [input inputFormatForBus:0];
    AVAudioFormat *format = [input outputFormatForBus:0];
    if (!hardware.channelCount || hardware.sampleRate <= 0 || !format.channelCount ||
        format.sampleRate <= 0 || format.commonFormat != AVAudioPCMFormatFloat32) {
        [self fail:@"No microphone available. Check your audio input."];
        return;
    }

    // Reject sustained overload instead of accumulating audio in memory.
    dispatch_semaphore_t slots = dispatch_semaphore_create(12);
    __block BOOL overloaded = NO;
    __weak TabulateView *weakSelf = self;
    self.received = NO;
    [input installTapOnBus:0 bufferSize:2048 format:nil block:^(AVAudioPCMBuffer *buffer, AVAudioTime *when) {
        @autoreleasepool {
            if (overloaded || !buffer.frameLength) return;
            if (dispatch_semaphore_wait(slots, DISPATCH_TIME_NOW) != 0) {
                overloaded = YES;
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (weakSelf.generation == token) [weakSelf fail:@"Audio fell behind. Please try a shorter take."];
                });
                return;
            }
            NSString *pcm = EncodePCM(buffer);
            dispatch_async(dispatch_get_main_queue(), ^{
                TabulateView *view = weakSelf;
                if (view.generation != token) {
                    dispatch_semaphore_signal(slots);
                    return;
                }
                view.received = YES;
                // Base64 contains only letters, digits, +, / and =.
                NSString *script = [NSString stringWithFormat:@"window.tabulateInput('pcm','%@')", pcm];
                [view.page evaluateJavaScript:script completionHandler:^(id result, NSError *jsError) {
                    dispatch_semaphore_signal(slots);
                    if (jsError && view.generation == token) [view fail:@"Could not process the audio. Try again."];
                }];
            });
        }
    }];
    self.tapped = YES;
    [self.engine prepare];
    if (![self.engine startAndReturnError:&error]) {
        [self fail:error.localizedDescription];
        return;
    }
    self.pending = NO;
    UIApplication.sharedApplication.idleTimerDisabled = YES;
    [self send:@"start" value:@(format.sampleRate)];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (self.generation == token && !self.received) [self fail:@"No audio received. Check your input."];
    });
}

- (void)start {
    if (self.pending || self.engine) return;
#if TARGET_OS_SIMULATOR
    if ([NSProcessInfo.processInfo.arguments containsObject:@"--smoke"]) {
        [self smokeTake];
        return;
    }
#endif
    self.pending = YES;
    NSUInteger token = ++_generation;
    [AVAudioSession.sharedInstance requestRecordPermission:^(BOOL granted) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (self.generation != token) return;
            if (!granted) {
                [self fail:@"Allow microphone access for Tabulate in Settings, or open an audio file."];
                return;
            }
            if (UIApplication.sharedApplication.applicationState == UIApplicationStateBackground) {
                [self stop];
                return;
            }
            // A device can be removed between validating its format and installing the tap.
            @try { [self capture:token]; }
            @catch (NSException *exception) { [self fail:@"Audio input changed. Check the connection and try again."]; }
        });
    }];
}

- (void)shareAudio:(TabulateAudioExport *)job {
    if (self.presentedViewController || !self.view.window ||
        UIApplication.sharedApplication.applicationState == UIApplicationStateBackground) {
        self.exporting = nil;
        [self send:@"error" value:@"Return to Tabulate to export audio."];
        return;
    }
    if (job.agent) {
        NSString *amount = [NSByteCountFormatter stringFromByteCount:(int64_t)job.size countStyle:NSByteCountFormatterCountStyleFile];
        NSURL *target = job.agent.target;
        NSString *host = target.port ? [NSString stringWithFormat:@"%@:%@", target.host, target.port] : target.host;
        NSString *note = [NSString stringWithFormat:
            @"Send %@ of audio and your edit instructions to %@? This external service may charge you. You can review its reply before applying changes.",
            amount, host];
        UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Send audio to your agent?"
                                                                       message:note preferredStyle:UIAlertControllerStyleAlert];
        __weak TabulateView *weakView = self;
        __weak TabulateAudioExport *weakJob = job;
        [alert addAction:[UIAlertAction actionWithTitle:@"Cancel" style:UIAlertActionStyleCancel handler:^(UIAlertAction *action) {
            TabulateView *view = weakView;
            if (!weakJob || view.exporting != weakJob) return;
            view.exporting = nil;
            [view send:@"audioCancel" value:@"Upload cancelled."];
        }]];
        [alert addAction:[UIAlertAction actionWithTitle:@"Send audio" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
            TabulateAudioExport *current = weakJob;
            if (!current || weakView.exporting != current) return;
            [current.agent post:current.file completion:^(NSString *json) {
                TabulateView *view = weakView;
                if (!weakJob || view.exporting != weakJob) return;
                view.exporting = nil;
                if (json) [view send:@"audioPlan" value:json];
                else [view send:@"error" value:@"No usable edit plan. Check your public HTTPS endpoint, access and response format."];
            }];
        }]];
        [self presentViewController:alert animated:YES completion:nil];
        return;
    }
    NSArray *toShare = job.instructions ? @[job.file, job.instructions] : @[job.file];
    UIActivityViewController *sheet = [[UIActivityViewController alloc] initWithActivityItems:toShare
                                                                        applicationActivities:nil];
    sheet.popoverPresentationController.sourceView = self.view;
    sheet.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(self.view.bounds),
                                                                CGRectGetMidY(self.view.bounds), 1, 1);
    __weak TabulateView *weakSelf = self;
    sheet.completionWithItemsHandler = ^(UIActivityType t, BOOL done, NSArray *items, NSError *error) {
        TabulateView *view = weakSelf;
        if (view.exporting != job) return;
        view.exporting = nil;
        if (error) [view send:@"error" value:@"Could not export the audio."];
        else if (done) [view send:@"saved" value:job.instructions ?
                         @"Share sheet closed. Check the selected app for the file and instructions." : @"Exported audio."];
        else [view send:@"audioCancel" value:job.instructions ? @"Sharing cancelled." : @""];
    };
    [self presentViewController:sheet animated:YES completion:nil];
}

- (void)audioCommand:(NSString *)command {
    if ([command isEqualToString:@"audio:abort"]) {
        self.exporting = nil;
        return;
    }
    BOOL withText = [command hasPrefix:@"shareAudio:"] || [command hasPrefix:@"agentAudio:"];
    if ((withText || [command hasPrefix:@"audio:open:"]) && !self.exporting) self.exporting = [TabulateAudioExport new];
    TabulateAudioExport *job = self.exporting;
    if (!job || job.busy || command.length > (withText ? 148000 : 11 + 65536)) {
        self.exporting = nil;
        [self send:@"error" value:@"Could not prepare the audio. Try exporting again."];
        return;
    }
    job.busy = YES;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        BOOL ok = [job accept:command];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (self.exporting != job) return;
            if (!ok) {
                self.exporting = nil;
                [self send:@"error" value:[command hasPrefix:@"agentAudio:"] ?
                    @"Check the public HTTPS address, access token and audio format." :
                    @"Could not prepare the audio. Check free space or try a shorter recording."];
            } else if (job.stream) {
                job.busy = NO;
                [self send:@"audioReady" value:@""];
            } else {
                [self shareAudio:job];
            }
        });
    });
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.isMainFrame || ![self isLocal:message.frameInfo.request.URL] ||
        ![message.body isKindOfClass:NSString.class]) return;
    NSString *command = message.body;
    if ([command isEqualToString:@"start"]) [self start];
    else if ([command isEqualToString:@"stop"]) [self stop];
    else if ([command hasPrefix:@"audio:"] || [command hasPrefix:@"shareAudio:"] ||
             [command hasPrefix:@"agentAudio:"]) [self audioCommand:command];
    else if ([command hasPrefix:@"xml:"] && command.length > 4 && !self.presentedViewController) {
        NSURL *dir = [NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES];
        NSURL *url = [dir URLByAppendingPathComponent:@"Tabulate.musicxml"];
        if (![[command substringFromIndex:4] writeToURL:url atomically:YES encoding:NSUTF8StringEncoding error:nil]) {
            [self send:@"error" value:@"Could not prepare the MusicXML file."];
            return;
        }
        UIActivityViewController *sheet = [[UIActivityViewController alloc] initWithActivityItems:@[url] applicationActivities:nil];
        sheet.popoverPresentationController.sourceView = self.view;
        sheet.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(self.view.bounds),
                                                                    CGRectGetMidY(self.view.bounds), 1, 1);
        sheet.completionWithItemsHandler = ^(UIActivityType t, BOOL done, NSArray *items, NSError *error) {
            [[NSFileManager defaultManager] removeItemAtURL:url error:nil];
            if (error) [self send:@"error" value:@"Could not export MusicXML."];
        };
        [self presentViewController:sheet animated:YES completion:nil];
    }
    else if ([command hasPrefix:@"share:"] && command.length > 6 && !self.presentedViewController) {
        UIActivityViewController *sheet = [[UIActivityViewController alloc]
            initWithActivityItems:@[[command substringFromIndex:6]] applicationActivities:nil];
        sheet.popoverPresentationController.sourceView = self.view;
        sheet.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(self.view.bounds),
                                                                    CGRectGetMidY(self.view.bounds), 1, 1);
        [self presentViewController:sheet animated:YES completion:nil];
    }
}

#if TARGET_OS_SIMULATOR
#import "Smoke.inc"
#endif

@end

static void ShowTabulate(UIWindow *window) {
    window.rootViewController = [TabulateView new];
    [window makeKeyAndVisible];
}

API_AVAILABLE(ios(13.0))
@interface TabulateScene : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end
@implementation TabulateScene
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    ShowTabulate(self.window);
}
- (void)sceneDidEnterBackground:(UIScene *)scene {
    [(TabulateView *)self.window.rootViewController stop];
}
- (void)sceneDidDisconnect:(UIScene *)scene {
    [(TabulateView *)self.window.rootViewController stop];
}
@end

@interface TabulateApp : UIResponder <UIApplicationDelegate>
@property (nonatomic, strong) UIWindow *window;
@end
@implementation TabulateApp
- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)options {
    if (@available(iOS 13, *)) return YES;
    self.window = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds];
    ShowTabulate(self.window);
    return YES;
}
- (void)applicationDidEnterBackground:(UIApplication *)application {
    [(TabulateView *)self.window.rootViewController stop];
}
@end

int main(int argc, char **argv) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass(TabulateApp.class));
    }
}
