#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef void (^WatchBridgeReply)(id _Nullable value, NSString * _Nullable error);

NSObject * _Nullable MakeWebContainer(
    NSURL *startURL,
    NSString *bridgeScript,
    void (^onStatus)(NSString * _Nullable error),
    void (^onLoading)(BOOL isLoading),
    void (^onMessage)(NSString *method, NSDictionary *arguments, WatchBridgeReply reply)
);

void RevealWebContainer(NSObject *webView);
void SendWebEvent(NSObject *webView, NSString *script);

NS_ASSUME_NONNULL_END
