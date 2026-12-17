#import "WebContainer.h"
#import <CoreGraphics/CoreGraphics.h>
#import <dlfcn.h>
#import <objc/runtime.h>

@interface NSObject (PrivateWebKit)
- (instancetype)initWithFrame:(CGRect)frame configuration:(id)configuration;
- (instancetype)initWithSource:(NSString *)source injectionTime:(NSInteger)time forMainFrameOnly:(BOOL)only;
- (id)userContentController;
- (void)addUserScript:(id)script;
- (void)addScriptMessageHandlerWithReply:(id)handler contentWorld:(id)world name:(NSString *)name;
+ (id)pageWorld;
- (void)setNavigationDelegate:(id)delegate;
- (id)scrollView;
- (void)setOpaque:(BOOL)opaque;
- (void)setBackgroundColor:(id)color;
- (void)setUnderPageBackgroundColor:(id)color;
- (void)setAlpha:(CGFloat)alpha;
+ (id)blackColor;
- (void)setContentInsetAdjustmentBehavior:(NSInteger)behavior;
- (void)setBouncesZoom:(BOOL)bouncesZoom;
- (void)setMinimumZoomScale:(CGFloat)scale;
- (void)setMaximumZoomScale:(CGFloat)scale;
- (void)setZoomScale:(CGFloat)scale;
- (id)pinchGestureRecognizer;
- (NSArray *)subviews;
- (NSArray *)gestureRecognizers;
- (NSUInteger)numberOfTapsRequired;
- (void)setEnabled:(BOOL)enabled;
- (NSURLRequest *)request;
- (NSURLResponse *)response;
- (id)targetFrame;
- (id)frameInfo;
- (BOOL)isMainFrame;
- (BOOL)isForMainFrame;
- (id)body;
- (id)loadRequest:(NSURLRequest *)request;
- (void)evaluateJavaScript:(NSString *)script completionHandler:(void (^ _Nullable)(id, NSError *))handler;
@end

static void DisableDoubleTapAndZoomGestures(id view) {
    if (!view) return;
    if ([view respondsToSelector:@selector(gestureRecognizers)]) {
        for (id recognizer in [view gestureRecognizers]) {
            if (![recognizer respondsToSelector:@selector(setEnabled:)]) continue;
            BOOL isMultiTap = [recognizer respondsToSelector:@selector(numberOfTapsRequired)] &&
                              [recognizer numberOfTapsRequired] >= 2;
            NSString *className = NSStringFromClass([recognizer class]);
            BOOL isZoomGesture = [className containsString:@"DoubleTap"] ||
                                 [className containsString:@"Pinch"] ||
                                 [className containsString:@"Zoom"];
            if (isMultiTap || isZoomGesture) {
                [recognizer setEnabled:NO];
            }
        }
    }
    if ([view respondsToSelector:@selector(subviews)]) {
        for (id child in [view subviews]) {
            DisableDoubleTapAndZoomGestures(child);
        }
    }
}

static void ApplyDarkBackground(id webView) {
    if (!webView) return;
    Class colorClass = NSClassFromString(@"UIColor");
    id black = [colorClass respondsToSelector:@selector(blackColor)] ? [colorClass blackColor] : nil;
    if ([webView respondsToSelector:@selector(setOpaque:)]) {
        [webView setOpaque:NO];
    }
    if (black) {
        if ([webView respondsToSelector:@selector(setBackgroundColor:)]) {
            [webView setBackgroundColor:black];
        }
        if ([webView respondsToSelector:@selector(setUnderPageBackgroundColor:)]) {
            [webView setUnderPageBackgroundColor:black];
        }
        id scrollView = [webView respondsToSelector:@selector(scrollView)] ? [webView scrollView] : nil;
        if (scrollView && [scrollView respondsToSelector:@selector(setBackgroundColor:)]) {
            [scrollView setBackgroundColor:black];
        }
    }
}

static void DisableWebViewZoom(id webView) {
    if (!webView) return;
    id scrollView = [webView respondsToSelector:@selector(scrollView)] ? [webView scrollView] : nil;
    if (scrollView) {
        if ([scrollView respondsToSelector:@selector(setBouncesZoom:)]) {
            [scrollView setBouncesZoom:NO];
        }
        if ([scrollView respondsToSelector:@selector(setMinimumZoomScale:)]) {
            [scrollView setMinimumZoomScale:1.0];
        }
        if ([scrollView respondsToSelector:@selector(setMaximumZoomScale:)]) {
            [scrollView setMaximumZoomScale:1.0];
        }
        if ([scrollView respondsToSelector:@selector(setZoomScale:)]) {
            [scrollView setZoomScale:1.0];
        }
        if ([scrollView respondsToSelector:@selector(pinchGestureRecognizer)]) {
            id pinch = [scrollView pinchGestureRecognizer];
            if ([pinch respondsToSelector:@selector(setEnabled:)]) {
                [pinch setEnabled:NO];
            }
        }
    }
    DisableDoubleTapAndZoomGestures(webView);
}

static NSString * const NoZoomUserScript =
    @"(() => {"
     "  const apply = () => {"
     "    let meta = document.querySelector('meta[name=\"viewport\"]');"
     "    const lock = 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover';"
     "    if (!meta) {"
     "      meta = document.createElement('meta');"
     "      meta.name = 'viewport';"
     "      (document.head || document.documentElement).appendChild(meta);"
     "    }"
     "    meta.setAttribute('content', lock);"
     "    if (document.documentElement) document.documentElement.style.touchAction = 'manipulation';"
     "    if (document.body) document.body.style.touchAction = 'manipulation';"
     "  };"
     "  apply();"
     "  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {"
     "    document.addEventListener(type, e => e.preventDefault(), { passive: false });"
     "  }"
     "})();";

static NSNumber *EffectivePort(NSURL *url) {
    if (url.port) return url.port;
    return [url.scheme.lowercaseString isEqualToString:@"http"] ? @80 : @443;
}

static BOOL SameOrigin(NSURL *left, NSURL *right) {
    NSString *leftScheme = left.scheme.lowercaseString;
    NSString *rightScheme = right.scheme.lowercaseString;
    BOOL validScheme = [leftScheme isEqualToString:@"https"] || [leftScheme isEqualToString:@"http"];
    return validScheme &&
           [leftScheme isEqualToString:rightScheme] &&
           [left.host.lowercaseString isEqualToString:right.host.lowercaseString] &&
           [EffectivePort(left) isEqualToNumber:EffectivePort(right)];
}

@interface WebContainerDelegate : NSObject
@property(nonatomic, strong) NSURL *startURL;
@property(nonatomic, copy) void (^onStatus)(NSString *);
@property(nonatomic, copy) void (^onLoading)(BOOL);
@property(nonatomic, copy) void (^onMessage)(NSString *, NSDictionary *, WatchBridgeReply);
@end

@implementation WebContainerDelegate
- (void)webView:(id)webView decidePolicyForNavigationAction:(id)action decisionHandler:(void (^)(NSInteger))decision {
    id frame = [action targetFrame];
    decision(frame != nil && SameOrigin([[action request] URL], self.startURL) ? 1 : 0);
}

- (void)webView:(id)webView decidePolicyForNavigationResponse:(id)navigation decisionHandler:(void (^)(NSInteger))decision {
    NSURLResponse *response = [navigation response];
    BOOL allowed = SameOrigin(response.URL, self.startURL);
    if ([navigation isForMainFrame] && !allowed) {
        if (self.onLoading) self.onLoading(NO);
        self.onStatus(@"此網頁重新導向至其他網站。");
    }
    decision(allowed ? 1 : 0);
}

- (void)webView:(id)webView didStartProvisionalNavigation:(id)navigation {
    ApplyDarkBackground(webView);
    if ([webView respondsToSelector:@selector(setAlpha:)]) {
        [webView setAlpha:0.0];
    }
    if (self.onLoading) self.onLoading(YES);
}

- (void)webView:(id)webView didFinishNavigation:(id)navigation {
    DisableWebViewZoom(webView);
    ApplyDarkBackground(webView);
    if ([webView respondsToSelector:@selector(setAlpha:)]) {
        [webView setAlpha:1.0];
    }
    if (self.onLoading) self.onLoading(NO);
    self.onStatus(nil);
}

- (void)webView:(id)webView didFailProvisionalNavigation:(id)navigation withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled || ![error.domain isEqualToString:NSURLErrorDomain]) {
        if (self.onLoading) self.onLoading(NO);
        self.onStatus(@"無法載入網頁。");
    }
}

- (void)webView:(id)webView didFailNavigation:(id)navigation withError:(NSError *)error {
    if (self.onLoading) self.onLoading(NO);
    self.onStatus(@"無法載入網頁。");
}

- (void)webViewWebContentProcessDidTerminate:(id)webView {
    if (self.onLoading) self.onLoading(NO);
    self.onStatus(@"網頁內容已停止執行。");
}

- (void)userContentController:(id)controller didReceiveScriptMessage:(id)message replyHandler:(WatchBridgeReply)reply {
    id frame = [message frameInfo];
    if (![frame isMainFrame] || !SameOrigin([[frame request] URL], self.startURL)) {
        reply(nil, @"此網站無法使用手錶功能。");
        return;
    }
    id body = [message body];
    if (![body isKindOfClass:NSDictionary.class] ||
        ![body[@"method"] isKindOfClass:NSString.class] ||
        ![body[@"arguments"] isKindOfClass:NSDictionary.class]) {
        reply(nil, @"手錶功能請求不正確。");
        return;
    }
    self.onMessage(body[@"method"], body[@"arguments"], reply);
}
@end

NSObject *MakeWebContainer(NSURL *startURL, NSString *bridgeScript,
                           void (^onStatus)(NSString *),
                           void (^onLoading)(BOOL),
                           void (^onMessage)(NSString *, NSDictionary *, WatchBridgeReply)) {
    static void *webKit;
    if (!webKit) {
        webKit = dlopen("/System/Library/Frameworks/WebKit.framework/WebKit", RTLD_NOW | RTLD_LOCAL);
    }
    Class viewClass = NSClassFromString(@"UIView");
    Class webClass = NSClassFromString(@"WKWebView");
    Class configuration = NSClassFromString(@"WKWebViewConfiguration");
    Class scriptClass = NSClassFromString(@"WKUserScript");
    Class worldClass = NSClassFromString(@"WKContentWorld");
    if (!webKit || !viewClass || ![webClass isSubclassOfClass:viewClass] ||
        !configuration || !scriptClass || !worldClass) {
        if (onLoading) onLoading(NO);
        onStatus(@"此手錶無法使用網頁引擎。");
        return nil;
    }

    id config = [configuration new];
    id controller = [config userContentController];
    if (![controller respondsToSelector:@selector(addScriptMessageHandlerWithReply:contentWorld:name:)]) {
        if (onLoading) onLoading(NO);
        onStatus(@"此網頁引擎版本不支援手錶功能。");
        return nil;
    }
    WebContainerDelegate *delegate = [WebContainerDelegate new];
    delegate.startURL = startURL;
    delegate.onStatus = onStatus;
    delegate.onLoading = onLoading;
    delegate.onMessage = onMessage;
    id script = [[scriptClass alloc] initWithSource:bridgeScript injectionTime:0 forMainFrameOnly:YES];
    [controller addUserScript:script];
    id noZoomScript = [[scriptClass alloc] initWithSource:NoZoomUserScript injectionTime:1 forMainFrameOnly:NO];
    [controller addUserScript:noZoomScript];
    [controller addScriptMessageHandlerWithReply:delegate contentWorld:[worldClass pageWorld] name:@"watchBridge"];

    NSObject *webView = [[webClass alloc] initWithFrame:CGRectZero configuration:config];
    if (!webView) {
        if (onLoading) onLoading(NO);
        onStatus(@"無法開啟網頁檢視。");
        return nil;
    }
    id scrollView = [webView scrollView];
    if ([scrollView respondsToSelector:@selector(setContentInsetAdjustmentBehavior:)]) {
        [scrollView setContentInsetAdjustmentBehavior:2];
    }
    ApplyDarkBackground(webView);
    if ([webView respondsToSelector:@selector(setAlpha:)]) {
        [webView setAlpha:0.0];
    }
    DisableWebViewZoom(webView);
    [webView setNavigationDelegate:delegate];
    if (onLoading) onLoading(YES);
    [webView loadRequest:[NSURLRequest requestWithURL:startURL]];
    return webView;
}

void RevealWebContainer(NSObject *webView) {
    if (!webView) return;
    ApplyDarkBackground(webView);
    if ([webView respondsToSelector:@selector(setAlpha:)]) {
        [webView setAlpha:1.0];
    }
}

void SendWebEvent(NSObject *webView, NSString *script) {
    [webView evaluateJavaScript:script completionHandler:nil];
}
