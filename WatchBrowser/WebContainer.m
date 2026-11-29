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
- (void)setContentInsetAdjustmentBehavior:(NSInteger)behavior;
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

static BOOL SameOrigin(NSURL *left, NSURL *right) {
    return [left.scheme.lowercaseString isEqualToString:@"https"] &&
           [right.scheme.lowercaseString isEqualToString:@"https"] &&
           [left.host.lowercaseString isEqualToString:right.host.lowercaseString] &&
           [(left.port ?: @443) isEqualToNumber:(right.port ?: @443)];
}

@interface WebContainerDelegate : NSObject
@property(nonatomic, strong) NSURL *startURL;
@property(nonatomic, copy) void (^onStatus)(NSString *);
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
        self.onStatus(@"The page redirected to a different origin.");
    }
    decision(allowed ? 1 : 0);
}

- (void)webView:(id)webView didFinishNavigation:(id)navigation {
    self.onStatus(nil);
}

- (void)webView:(id)webView didFailProvisionalNavigation:(id)navigation withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled || ![error.domain isEqualToString:NSURLErrorDomain]) {
        self.onStatus(error.localizedDescription);
    }
}

- (void)webView:(id)webView didFailNavigation:(id)navigation withError:(NSError *)error {
    self.onStatus(error.localizedDescription);
}

- (void)webViewWebContentProcessDidTerminate:(id)webView {
    self.onStatus(@"The WebKit content process stopped.");
}

- (void)userContentController:(id)controller didReceiveScriptMessage:(id)message replyHandler:(WatchBridgeReply)reply {
    id frame = [message frameInfo];
    if (![frame isMainFrame] || !SameOrigin([[frame request] URL], self.startURL)) {
        reply(nil, @"WatchBridge is unavailable to this origin.");
        return;
    }
    id body = [message body];
    if (![body isKindOfClass:NSDictionary.class] ||
        ![body[@"method"] isKindOfClass:NSString.class] ||
        ![body[@"arguments"] isKindOfClass:NSDictionary.class]) {
        reply(nil, @"Invalid WatchBridge request.");
        return;
    }
    self.onMessage(body[@"method"], body[@"arguments"], reply);
}
@end

NSObject *MakeWebContainer(NSURL *startURL, NSString *bridgeScript,
                           void (^onStatus)(NSString *),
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
        onStatus(@"WebKit is unavailable on this watch.");
        return nil;
    }

    id config = [configuration new];
    id controller = [config userContentController];
    if (![controller respondsToSelector:@selector(addScriptMessageHandlerWithReply:contentWorld:name:)]) {
        onStatus(@"This version of WebKit does not support WatchBridge.");
        return nil;
    }
    WebContainerDelegate *delegate = [WebContainerDelegate new];
    delegate.startURL = startURL;
    delegate.onStatus = onStatus;
    delegate.onMessage = onMessage;
    id script = [[scriptClass alloc] initWithSource:bridgeScript injectionTime:0 forMainFrameOnly:YES];
    [controller addUserScript:script];
    [controller addScriptMessageHandlerWithReply:delegate contentWorld:[worldClass pageWorld] name:@"watchBridge"];

    NSObject *webView = [[webClass alloc] initWithFrame:CGRectZero configuration:config];
    if (!webView) {
        onStatus(@"WebKit could not create a view.");
        return nil;
    }
    id scrollView = [webView scrollView];
    if ([scrollView respondsToSelector:@selector(setContentInsetAdjustmentBehavior:)]) {
        [scrollView setContentInsetAdjustmentBehavior:2];
    }
    [webView setNavigationDelegate:delegate];
    [webView loadRequest:[NSURLRequest requestWithURL:startURL]];
    return webView;
}

void SendWebEvent(NSObject *webView, NSString *script) {
    [webView evaluateJavaScript:script completionHandler:nil];
}
