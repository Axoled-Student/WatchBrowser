#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef void (^WatchBridgeReply)(id _Nullable value, NSString * _Nullable error);

NSObject * _Nullable MakeWebContainer(
    NSURL *startURL,
    NSString *bridgeScript,
    void (^onStatus)(NSString * _Nullable error),
    void (^onLoading)(BOOL isLoading),
    void (^onTerminate)(void),
    void (^onMessage)(NSString *method, NSDictionary *arguments, WatchBridgeReply reply)
);

void RevealWebContainer(NSObject *container);
void WakeWebContainer(NSObject *container, void (^completion)(BOOL needsReload));
void SendWebEvent(NSObject *container, NSString *script);

NS_ASSUME_NONNULL_END
