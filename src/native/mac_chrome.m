// 11.0 W — the Mac window shell: the traffic lights inside the content.
//
// The SDK's hidden_inset titlebar drags only through its own canvas widgets;
// a page in a WKWebView that covers the titlebar has no way to say "this
// strip moves the window" (v10-1-plan §1, v11-0-plan §1). So the shell does
// it here, on its own windows, without touching the SDK:
//
//   - the content runs under a transparent titlebar (full-size content view,
//     title hidden; the traffic lights stay),
//   - a native strip covers the top 28 pt of the content view and takes the
//     mouse: a drag moves the window, a double-click does what the user's
//     "double-click a window's title bar" preference says,
//   - the strip is hidden in full screen, where the system hides the
//     titlebar, and the page is told so (data-chrome on <html>),
//   - the window's appearance follows the app's theme (light or dark
//     traffic lights, menus, sheets), set from the page through
//     chess.setChrome.
//
// The page leaves those 28 pt empty only when chess.setChrome answers
// inset:true, i.e. only when this ran: anywhere else (Windows, a browser,
// a build without this file) the layout is exactly what it was.
//
// Nothing here is compiled except on macOS (build.zig).

#import <AppKit/AppKit.h>
#import <CoreServices/CoreServices.h> // kAEOpenDocuments, keyDirectObject, typeFileURL (enum constants only)
#include <string.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

static const CGFloat ChessStripHeight = 28.0;
static char ChessConfiguredKey;
static BOOL ChessAnyConfigured = NO;

@interface ChessDragStrip : NSView
@end

@implementation ChessDragStrip
- (BOOL)isOpaque { return NO; }
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }
- (BOOL)mouseDownCanMoveWindow { return YES; }
- (void)mouseDown:(NSEvent *)event {
    NSWindow *window = self.window;
    if (!window) return;
    if (event.clickCount >= 2) {
        NSString *action = [[NSUserDefaults standardUserDefaults] stringForKey:@"AppleActionOnDoubleClick"];
        if (action == nil) action = @"Maximize";
        if ([action isEqualToString:@"Minimize"]) {
            [window performMiniaturize:nil];
        } else if (![action isEqualToString:@"None"]) {
            [window performZoom:nil];
        }
        return;
    }
    [window performWindowDragWithEvent:event];
}
@end

static WKWebView *ChessFindWebView(NSView *view) {
    if (view == nil) return nil;
    if ([view isKindOfClass:[WKWebView class]]) return (WKWebView *)view;
    for (NSView *sub in view.subviews) {
        WKWebView *found = ChessFindWebView(sub);
        if (found) return found;
    }
    return nil;
}

static void ChessTellPage(NSWindow *window, NSString *state) {
    WKWebView *web = ChessFindWebView(window.contentView);
    if (web == nil) return;
    NSString *js = [NSString stringWithFormat:@"document.documentElement.setAttribute('data-chrome','%@');", state];
    [web evaluateJavaScript:js completionHandler:nil];
}

static ChessDragStrip *ChessStripOf(NSWindow *window) {
    for (NSView *sub in window.contentView.subviews) {
        if ([sub isKindOfClass:[ChessDragStrip class]]) return (ChessDragStrip *)sub;
    }
    return nil;
}

/// The strip stays the topmost subview: the SDK may add or re-add its views
/// after this ran, and a view added later would sit over the strip.
static void ChessRaiseStrip(NSWindow *window) {
    ChessDragStrip *strip = ChessStripOf(window);
    NSView *content = window.contentView;
    if (strip == nil || content == nil) return;
    if (content.subviews.lastObject != strip) {
        [strip removeFromSuperview];
        [content addSubview:strip positioned:NSWindowAbove relativeTo:nil];
    }
}

static void ChessConfigure(NSWindow *window) {
    if (window == nil || objc_getAssociatedObject(window, &ChessConfiguredKey) != nil) {
        if (window) ChessRaiseStrip(window);
        return;
    }
    // only real document windows: not panels, sheets or the about box
    if ([window isKindOfClass:[NSPanel class]] || window.sheetParent != nil) return;
    if (!(window.styleMask & NSWindowStyleMaskTitled)) return;
    NSView *content = window.contentView;
    if (content == nil) return;
    // Only over a WKWebView: the page is told about full screen through it
    // (ChessTellPage), and a page that cannot be told would keep a stale
    // inset (Codex on #116 — the -Dweb-engine=chromium build hosts CEF). Not
    // there yet is not "never": nothing is marked, and the page's own
    // chess.setChrome, which can only come from a page that exists, runs
    // this again.
    if (ChessFindWebView(content) == nil) return;
    objc_setAssociatedObject(window, &ChessConfiguredKey, @YES, OBJC_ASSOCIATION_RETAIN_NONATOMIC);

    window.styleMask |= NSWindowStyleMaskFullSizeContentView;
    window.titlebarAppearsTransparent = YES;
    window.titleVisibility = NSWindowTitleHidden;

    NSRect bounds = content.bounds;
    ChessDragStrip *strip = [[ChessDragStrip alloc] initWithFrame:NSMakeRect(0, NSMaxY(bounds) - ChessStripHeight, NSWidth(bounds), ChessStripHeight)];
    strip.autoresizingMask = NSViewWidthSizable | (content.isFlipped ? NSViewMaxYMargin : NSViewMinYMargin);
    if (content.isFlipped) strip.frame = NSMakeRect(0, 0, NSWidth(bounds), ChessStripHeight);
    [content addSubview:strip positioned:NSWindowAbove relativeTo:nil];
    ChessAnyConfigured = YES;

    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    [nc addObserverForName:NSWindowDidEnterFullScreenNotification object:window queue:nil usingBlock:^(NSNotification *note) {
        NSWindow *w = note.object;
        ChessStripOf(w).hidden = YES;
        ChessTellPage(w, @"full");
    }];
    [nc addObserverForName:NSWindowDidExitFullScreenNotification object:window queue:nil usingBlock:^(NSNotification *note) {
        NSWindow *w = note.object;
        ChessDragStrip *s = ChessStripOf(w);
        s.hidden = NO;
        ChessRaiseStrip(w);
        ChessTellPage(w, @"inset");
    }];
}

/// Called once, before the runner creates any window (main.zig): every
/// titled window that becomes key or main is configured the first time.
// 24.0 (review-23.0 §2.1 P1): documents Finder asks us to open — a
// double-clicked .pgn, or 「打开方式」. The SDK's AppKit host does not take the
// kAEOpenDocuments event, so through 23.0 the app came to the front and opened
// nothing. The handler is installed when the app is about to finish launching
// (Apple's documented place to take over an Apple Event from NSApplication),
// keeps the file paths here, and the page takes them with chess.takeOpenFiles
// (bridge.zig) at launch and whenever the window comes back to the front.
static NSMutableArray<NSString *> *ChessOpenQueue;

@interface ChessOpenDocuments : NSObject
- (void)openDocuments:(NSAppleEventDescriptor *)event withReply:(NSAppleEventDescriptor *)reply;
@end

@implementation ChessOpenDocuments
- (void)openDocuments:(NSAppleEventDescriptor *)event withReply:(NSAppleEventDescriptor *)reply {
    (void)reply;
    NSAppleEventDescriptor *list = [event paramDescriptorForKeyword:keyDirectObject];
    NSInteger n = list.numberOfItems;
    BOOL queued = NO;
    for (NSInteger i = 1; i <= n; i++) {
        NSAppleEventDescriptor *item = [[list descriptorAtIndex:i] coerceToDescriptorType:typeFileURL];
        NSString *text = item ? [[NSString alloc] initWithData:item.data encoding:NSUTF8StringEncoding] : nil;
        NSURL *url = text ? [NSURL URLWithString:text] : nil;
        if (url.isFileURL && url.path.length) {
            @synchronized (ChessOpenQueue) {
                if (ChessOpenQueue.count < 8) { [ChessOpenQueue addObject:url.path]; queued = YES; }
            }
        }
    }
    // 25.1 (review-25.0 §2): the page takes the queue only while it is shown,
    // and a window in the Dock (miniaturized) or a hidden app (⌘H) shows a
    // hidden page — the document waited there, unopened, until the user
    // found the window. Bring it back, as a click on the Dock icon would.
    // (At launch there is no window yet, and nothing to bring back.)
    if (!queued) return;
    NSApplication *app = [NSApplication sharedApplication];
    if (app.isHidden) [app unhide:nil];
    for (NSWindow *window in app.windows) {
        if ((window.styleMask & NSWindowStyleMaskTitled) && window.isMiniaturized) [window deminiaturize:nil];
    }
    // 25.1 (review-25.1 §2): and a window the red button or ⌘W closed. The
    // macOS manifest declares close_policy "hide" (scripts/gen-manifest.mjs),
    // and the SDK's host answers that with orderOut: — neither hidden nor
    // miniaturized, just off the glass, its page hidden. The Dock icon brings
    // it back through the host's applicationShouldHandleReopen:, which an
    // open-documents event never sends; ask it the same question here, so
    // the host's own bookkeeping (its policy-hidden set, the frame it
    // reports) moves with the window. It answers for policy-hidden windows
    // only, and does nothing while one is on the glass.
    // review-25.2 §3: a document window, by ChessConfigure's rule — not
    // a panel (the About box, an alert) or a sheet, which are titled and
    // visible too, and kept the closed board window closed behind them
    BOOL onGlass = NO;
    for (NSWindow *window in app.windows) {
        if ([window isKindOfClass:[NSPanel class]] || window.sheetParent != nil) continue;
        if ((window.styleMask & NSWindowStyleMaskTitled) && window.isVisible) { onGlass = YES; break; }
    }
    id<NSApplicationDelegate> delegate = app.delegate;
    if (!onGlass && [delegate respondsToSelector:@selector(applicationShouldHandleReopen:hasVisibleWindows:)]) {
        [delegate applicationShouldHandleReopen:app hasVisibleWindows:NO];
    }
    // (activation is LaunchServices' own part of an open-documents event)
}
@end

static ChessOpenDocuments *ChessOpenHandler;

/// The next document Finder asked us to open, as UTF-8 into `buf`: its length,
/// 0 when there is none, -1 for one too long for `cap` (dropped).
int chess_mac_take_open_path(char *buf, int cap) {
    if (!ChessOpenQueue) return 0;
    NSString *path = nil;
    @synchronized (ChessOpenQueue) {
        if (ChessOpenQueue.count == 0) return 0;
        path = ChessOpenQueue.firstObject;
        [ChessOpenQueue removeObjectAtIndex:0];
    }
    const char *utf8 = path.fileSystemRepresentation;
    size_t len = utf8 ? strlen(utf8) : 0;
    if (len == 0 || len >= (size_t)cap) return -1;
    memcpy(buf, utf8, len);
    return (int)len;
}

void chess_mac_chrome_init(void) {
    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    ChessOpenQueue = [NSMutableArray array];
    ChessOpenHandler = [ChessOpenDocuments new];
    [nc addObserverForName:NSApplicationWillFinishLaunchingNotification object:nil queue:nil usingBlock:^(NSNotification *note) {
        (void)note;
        [[NSAppleEventManager sharedAppleEventManager] setEventHandler:ChessOpenHandler
                                                         andSelector:@selector(openDocuments:withReply:)
                                                       forEventClass:kCoreEventClass
                                                          andEventID:kAEOpenDocuments];
    }];
    void (^configure)(NSNotification *) = ^(NSNotification *note) {
        if ([note.object isKindOfClass:[NSWindow class]]) ChessConfigure((NSWindow *)note.object);
    };
    [nc addObserverForName:NSWindowDidBecomeKeyNotification object:nil queue:nil usingBlock:configure];
    [nc addObserverForName:NSWindowDidBecomeMainNotification object:nil queue:nil usingBlock:configure];
}

// 26.0 D — the COOP/COEP experiment (-Dcross-origin-isolation, off unless a
// build asks; main.zig calls chess_mac_cross_origin_isolation before the
// runner opens its window).
//
// The SDK's zero:// handler (NativeSdkAssetSchemeHandler in its
// appkit_host.m) answers with a bare NSURLResponse, which carries no headers
// at all. Rather than fork that 800 KB file for two headers, its
// webView:startURLSchemeTask: is wrapped here: the SDK's method runs as it
// is, handed a stand-in task that turns the response it is given into an
// NSHTTPURLResponse (status 200, the same type and length) with
// Cross-Origin-Opener-Policy: same-origin and Cross-Origin-Embedder-Policy:
// require-corp, and passes everything else to WebKit's task unchanged.
// Whether the page then reports crossOriginIsolated is what the CI
// automation run writes down (scripts/automation-scenarios.mjs); nothing
// depends on it.

@interface ChessIsolatingTask : NSObject <WKURLSchemeTask>
@property (nonatomic, strong) id<WKURLSchemeTask> inner;
@end

@implementation ChessIsolatingTask
- (NSURLRequest *)request { return self.inner.request; }
- (void)didReceiveResponse:(NSURLResponse *)response {
    NSURLResponse *out = response;
    if (response != nil && response.URL != nil && ![response isKindOfClass:[NSHTTPURLResponse class]]) {
        NSMutableDictionary<NSString *, NSString *> *headers = [NSMutableDictionary dictionary];
        NSString *type = response.MIMEType.length ? response.MIMEType : @"application/octet-stream";
        if (response.textEncodingName.length) type = [type stringByAppendingFormat:@"; charset=%@", response.textEncodingName];
        headers[@"Content-Type"] = type;
        if (response.expectedContentLength >= 0) headers[@"Content-Length"] = [NSString stringWithFormat:@"%lld", (long long)response.expectedContentLength];
        headers[@"Cross-Origin-Opener-Policy"] = @"same-origin";
        headers[@"Cross-Origin-Embedder-Policy"] = @"require-corp";
        NSHTTPURLResponse *http = [[NSHTTPURLResponse alloc] initWithURL:response.URL statusCode:200 HTTPVersion:@"HTTP/1.1" headerFields:headers];
        if (http != nil) out = http;
    }
    [self.inner didReceiveResponse:out];
}
- (void)didReceiveData:(NSData *)data { [self.inner didReceiveData:data]; }
- (void)didFinish { [self.inner didFinish]; }
- (void)didFailWithError:(NSError *)error { [self.inner didFailWithError:error]; }
@end

typedef void (*ChessStartTaskFn)(id, SEL, WKWebView *, id<WKURLSchemeTask>);
static ChessStartTaskFn ChessSdkStartTask = NULL;

static void ChessStartTaskIsolated(id receiver, SEL cmd, WKWebView *webView, id<WKURLSchemeTask> task) {
    ChessIsolatingTask *wrapped = [ChessIsolatingTask new];
    wrapped.inner = task;
    ChessSdkStartTask(receiver, cmd, webView, wrapped);
}

/// 1 when the SDK's handler was found and wrapped (or already was), 0 when
/// this SDK has no such class or method — the page then loads as before.
int chess_mac_cross_origin_isolation(void) {
    if (ChessSdkStartTask != NULL) return 1;
    Class handler = objc_getClass("NativeSdkAssetSchemeHandler");
    if (handler == Nil) return 0;
    Method start = class_getInstanceMethod(handler, @selector(webView:startURLSchemeTask:));
    if (start == NULL) return 0;
    ChessSdkStartTask = (ChessStartTaskFn)method_setImplementation(start, (IMP)ChessStartTaskIsolated);
    return 1;
}

/// chess.setChrome: the window's appearance from the app's theme (dark or
/// light), and whether the inset shell is on — the page leaves the strip's
/// 28 pt empty only when it is. Runs on the main thread (bridge handlers do).
int chess_mac_chrome_set(int dark) {
    NSApplication *app = [NSApplication sharedApplication];
    app.appearance = [NSAppearance appearanceNamed:(dark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua)];
    for (NSWindow *window in app.windows) ChessConfigure(window);
    if (!ChessAnyConfigured) return 0;
    // The answer is for the page that asked, not for any window that happens
    // to be full screen (Codex on #116): the page asking is in the key window
    // (a theme change is a click in it) or, at launch before anything is key,
    // the main one; failing both, the first window that carries a strip. The
    // full-screen observers tell each page about its own window afterwards.
    NSWindow *asking = app.keyWindow ?: app.mainWindow;
    if (!asking || !ChessStripOf(asking)) {
        asking = nil;
        for (NSWindow *window in app.windows) {
            if (ChessStripOf(window)) { asking = window; break; }
        }
    }
    return (asking && (asking.styleMask & NSWindowStyleMaskFullScreen)) ? 2 : 1;
}

/// 12.0 N: one light tap of a Force Touch trackpad — a piece set down by
/// dragging it. NSHapticFeedbackManager plays it only while a finger is on
/// such a trackpad, and silently does nothing anywhere else (a mouse, an
/// older trackpad), which is what a drop made with them should feel like.
int chess_mac_haptic(void) {
    [[NSHapticFeedbackManager defaultPerformer] performFeedbackPattern:NSHapticFeedbackPatternAlignment
                                                      performanceTime:NSHapticFeedbackPerformanceTimeNow];
    return 1;
}

/// 22.0 F5 / 23.0: the language for a first launch that has no saved choice
/// yet: 0 Chinese, 1 English, 2 Japanese. Walks the user's preferred
/// languages in order — WKWebView's navigator.languages is the same list —
/// the way the page's detectLang (lang-ids.js) does, and takes the first one
/// of ours; none of ours is English, as on the page. 22.0 looked at the first
/// language only, so ["fr", "ja"] gave an English menu bar over a Japanese
/// page (review-22.0 §3.1-1).
int chess_mac_ui_language(void) {
    for (NSString *tag in [NSLocale preferredLanguages]) {
        NSString *base = [[tag lowercaseString] componentsSeparatedByCharactersInSet:
            [NSCharacterSet characterSetWithCharactersInString:@"-_"]].firstObject;
        if ([base isEqualToString:@"zh"]) return 0;
        if ([base isEqualToString:@"en"]) return 1;
        if ([base isEqualToString:@"ja"]) return 2;
    }
    return 1;
}
