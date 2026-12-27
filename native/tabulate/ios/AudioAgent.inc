// A separate transport for the user's own audio endpoint. It has no access
// to the account bridge, shared credentials, cookies or response caches.
#import <netdb.h>
#import <arpa/inet.h>
#import <string.h>

static BOOL PublicIPv4(const uint8_t *a) {
    if (!a[0] || a[0] == 10 || a[0] == 127 || a[0] >= 224) return NO;
    if (a[0] == 100 && a[1] >= 64 && a[1] <= 127) return NO;
    if (a[0] == 169 && a[1] == 254) return NO;
    if (a[0] == 172 && a[1] >= 16 && a[1] <= 31) return NO;
    if (a[0] == 192 && (a[1] == 168 || (a[1] == 0 && (a[2] == 0 || a[2] == 2)) ||
                         (a[1] == 88 && a[2] == 99))) return NO;
    if (a[0] == 198 && (a[1] == 18 || a[1] == 19 || (a[1] == 51 && a[2] == 100))) return NO;
    if (a[0] == 203 && a[1] == 0 && a[2] == 113) return NO;
    return YES;
}

static BOOL PublicAddress(const struct sockaddr *addr) {
    if (!addr) return NO;
    if (addr->sa_family == AF_INET) return PublicIPv4((const uint8_t *)&((const struct sockaddr_in *)addr)->sin_addr);
    if (addr->sa_family != AF_INET6) return NO;
    const struct in6_addr *ipv6 = &((const struct sockaddr_in6 *)addr)->sin6_addr;
    const uint8_t *a = ipv6->s6_addr;
    const uint8_t nat64[12] = {0, 0x64, 0xff, 0x9b};
    if (IN6_IS_ADDR_V4MAPPED(ipv6) || !memcmp(a, nat64, 12)) return PublicIPv4(a + 12);
    if ((a[0] & 0xe0) != 0x20) return NO;
    if (a[0] == 0x20 && (a[1] == 2 || (a[1] == 1 && (a[2] < 2 || (a[2] == 0x0d && a[3] == 0xb8))))) return NO;
    if (a[0] == 0x3f && a[1] == 0xff && a[2] < 16) return NO;
    return YES;
}

static BOOL PublicHost(NSString *host) {
    struct addrinfo hints = {0}, *addresses = NULL;
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_family = AF_UNSPEC;
    if (getaddrinfo(host.UTF8String, NULL, &hints, &addresses) != 0 || !addresses) return NO;
    BOOL ok = YES;
    for (struct addrinfo *p = addresses; p; p = p->ai_next) {
        if (!PublicAddress(p->ai_addr)) { ok = NO; break; }
    }
    freeaddrinfo(addresses);
    return ok;
}

static NSURL *AgentTarget(NSString *value) {
    if (![value isKindOfClass:NSString.class] || value.length > 2048 ||
        [value rangeOfCharacterFromSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].location != NSNotFound ||
        [value rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location != NSNotFound ||
        [value containsString:@"\\"]) return nil;
    NSURLComponents *url = [NSURLComponents componentsWithString:value];
    NSString *host = url.host.lowercaseString;
    if (![url.scheme.lowercaseString isEqualToString:@"https"] || !host.length || host.length > 253 ||
        url.user || url.password || url.query || url.fragment || ![url.percentEncodedHost.lowercaseString isEqualToString:host] ||
        (url.port && (url.port.integerValue < 1 || url.port.integerValue > 65535))) return nil;
    NSArray<NSString *> *labels = [host componentsSeparatedByString:@"."];
    NSCharacterSet *invalid = [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyz0123456789-"].invertedSet;
    if (labels.count < 2 || [@[@"localhost",@"local",@"internal",@"lan",@"home",@"localdomain",@"invalid",@"test",@"onion"] containsObject:labels.lastObject]) return nil;
    for (NSString *s in labels) {
        if (!s.length || s.length > 63 || [s hasPrefix:@"-"] || [s hasSuffix:@"-"] ||
            [s rangeOfCharacterFromSet:invalid].location != NSNotFound) return nil;
    }
    NSCharacterSet *notLetters = [NSCharacterSet characterSetWithCharactersInString:@"abcdefghijklmnopqrstuvwxyz"].invertedSet;
    if (labels.lastObject.length < 2 || [labels.lastObject rangeOfCharacterFromSet:notLetters].location != NSNotFound ||
        ![host isEqualToString:url.URL.host.lowercaseString]) return nil;
    return url.URL;
}

static const NSUInteger AgentMaxJSON = 32000;
static const NSUInteger AgentMaxWAV = 8 * 1024 * 1024;

@interface AudioAgent : NSObject <NSURLSessionDataDelegate>
@property (nonatomic, strong) NSURL *target;
@property (nonatomic, copy) NSString *token, *boundary;
@property (nonatomic, strong) NSURLSession *session;
@property (nonatomic, strong) NSMutableData *reply;
@property (nonatomic, assign) NSUInteger replyLimit;
@property (nonatomic, copy) void (^completion)(NSString *);
- (instancetype)initWithRequest:(NSDictionary *)request;
- (void)post:(NSURL *)file completion:(void (^)(NSString *))completion;
- (void)cancel;
@end

@implementation AudioAgent
- (instancetype)initWithRequest:(NSDictionary *)request {
    if ((self = [super init])) {
        _target = AgentTarget(request[@"url"]);
        _token = [request[@"token"] copy] ?: @"";
        NSCharacterSet *invalid = [NSCharacterSet characterSetWithRange:NSMakeRange(33,94)].invertedSet;
        if (!_target || ![_token isKindOfClass:NSString.class] || _token.length > 2048 ||
            [_token rangeOfCharacterFromSet:invalid].location != NSNotFound) return nil;
        _boundary = NSUUID.UUID.UUIDString;
    }
    return self;
}

- (void)cancel {
    self.completion = nil;
    self.token = nil;
    self.reply = nil;
    [self.session invalidateAndCancel];
    self.session = nil;
}

- (void)end:(NSString *)result {
    void (^done)(NSString *) = self.completion;
    [self cancel];
    if (done) done(result);
}

- (void)post:(NSURL *)file completion:(void (^)(NSString *))completion {
    self.completion = completion;
    __weak AudioAgent *weak = self;
    NSString *host = self.target.host;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 90LL * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        [weak end:nil];
    });
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        BOOL valid = PublicHost(host);
        dispatch_async(dispatch_get_main_queue(), ^{
            AudioAgent *agent = weak;
            if (!agent.completion) return;
            if (!valid) { [agent end:nil]; return; }
            NSURLSessionConfiguration *config = NSURLSessionConfiguration.ephemeralSessionConfiguration;
            config.URLCache = nil;
            config.URLCredentialStorage = nil;
            config.HTTPCookieStorage = nil;
            config.HTTPShouldSetCookies = NO;
            config.timeoutIntervalForRequest = 30;
            config.timeoutIntervalForResource = 80;
            agent.session = [NSURLSession sessionWithConfiguration:config delegate:agent delegateQueue:NSOperationQueue.mainQueue];
            NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:agent.target];
            req.HTTPMethod = @"POST";
            req.HTTPShouldHandleCookies = NO;
            [req setValue:[@"multipart/form-data; boundary=" stringByAppendingString:agent.boundary] forHTTPHeaderField:@"Content-Type"];
            [req setValue:@"audio/wav, application/json" forHTTPHeaderField:@"Accept"];
            if (agent.token.length) [req setValue:[@"Bearer " stringByAppendingString:agent.token] forHTTPHeaderField:@"Authorization"];
            agent.token = nil;
            [[agent.session uploadTaskWithRequest:req fromFile:file] resume];
        });
    });
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
    completionHandler:(void (^)(NSURLRequest *))completionHandler {
    completionHandler(nil);
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task
    didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))done {
    NSInteger code = [response isKindOfClass:NSHTTPURLResponse.class] ? ((NSHTTPURLResponse *)response).statusCode : 0;
    self.replyLimit = [response.MIMEType.lowercaseString isEqualToString:@"audio/wav"] ? AgentMaxWAV : AgentMaxJSON;
    if (!self.completion || code < 200 || code >= 300 || response.expectedContentLength > (int64_t)self.replyLimit) {
        self.reply = nil;
        done(NSURLSessionResponseCancel);
        return;
    }
    self.reply = [NSMutableData data];
    done(NSURLSessionResponseAllow);
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    if (!self.reply || data.length > self.replyLimit - self.reply.length) {
        self.reply = nil;
        [task cancel];
    } else {
        [self.reply appendData:data];
    }
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    NSData *data = self.reply;
    self.reply = nil;
    if (error || !data.length || !self.completion) { [self end:nil]; return; }
    if (self.replyLimit == AgentMaxWAV) {
        const uint8_t *bytes = data.bytes;
        if (data.length < 12 || memcmp(bytes, "RIFF", 4) || memcmp(bytes + 8, "WAVE", 4)) {
            [self end:nil];
            return;
        }
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
            NSString *file = [@"data:audio/wav;base64," stringByAppendingString:[data base64EncodedStringWithOptions:0]];
            dispatch_async(dispatch_get_main_queue(), ^{ [self end:file]; });
        });
        return;
    }
    NSString *json = nil;
    if ([[NSJSONSerialization JSONObjectWithData:data options:0 error:NULL] isKindOfClass:NSDictionary.class])
        json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    [self end:json];
}
@end
