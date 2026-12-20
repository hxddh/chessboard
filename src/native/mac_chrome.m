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

static void ChessTellInactive(NSWindow *window, BOOL inactive) {
    WKWebView *web = ChessFindWebView(window.contentView);
    if (web == nil) return;
    NSString *js = inactive
        ? @"document.documentElement.setAttribute('data-inactive','');"
        : @"document.documentElement.removeAttribute('data-inactive');";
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
    [nc addObserverForName:NSWindowDidBecomeMainNotification object:window queue:nil usingBlock:^(NSNotification *note) {
        ChessTellInactive((NSWindow *)note.object, NO);
    }];
    [nc addObserverForName:NSWindowDidResignMainNotification object:window queue:nil usingBlock:^(NSNotification *note) {
        ChessTellInactive((NSWindow *)note.object, YES);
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
- (void)openLink:(NSAppleEventDescriptor *)event withReply:(NSAppleEventDescriptor *)reply;
@end

static void ChessBringBack(void);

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
    if (queued) ChessBringBack();
}

// 30.0: a chessboard: link (the browser, a script, `open chessboard://…`):
// kAEGetURL, which the SDK's host does not take either. Queued as its text
// with the documents; bridge.zig tells the two apart by the scheme and
// checks the link (linkAllowed), the page checks what it asks for.
- (void)openLink:(NSAppleEventDescriptor *)event withReply:(NSAppleEventDescriptor *)reply {
    (void)reply;
    NSString *link = [[event paramDescriptorForKeyword:keyDirectObject] stringValue];
    if (link.length == 0 || link.length > 2048) return;
    if ([link rangeOfString:@"chessboard:" options:(NSAnchoredSearch | NSCaseInsensitiveSearch)].location == NSNotFound) return;
    BOOL queued = NO;
    @synchronized (ChessOpenQueue) {
        if (ChessOpenQueue.count < 8) { [ChessOpenQueue addObject:link]; queued = YES; }
    }
    if (queued) ChessBringBack();
}
@end

static void ChessBringBack(void) {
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
    // a link is text (ASCII by linkAllowed); fileSystemRepresentation is for paths
    BOOL link = [path rangeOfString:@"chessboard:" options:(NSAnchoredSearch | NSCaseInsensitiveSearch)].location != NSNotFound;
    const char *utf8 = link ? path.UTF8String : path.fileSystemRepresentation;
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
        [[NSAppleEventManager sharedAppleEventManager] setEventHandler:ChessOpenHandler
                                                         andSelector:@selector(openLink:withReply:)
                                                       forEventClass:kInternetEventClass
                                                          andEventID:kAEGetURL];
    }];
    void (^configure)(NSNotification *) = ^(NSNotification *note) {
        if ([note.object isKindOfClass:[NSWindow class]]) ChessConfigure((NSWindow *)note.object);
    };
    [nc addObserverForName:NSWindowDidBecomeKeyNotification object:nil queue:nil usingBlock:configure];
    [nc addObserverForName:NSWindowDidBecomeMainNotification object:nil queue:nil usingBlock:configure];
}

/// chess.setChrome: the window's appearance from the app's theme (dark or
/// light), its backgroundColor from the surface RGB (no white/black flash on
/// launch or resize), and whether the inset shell is on — the page leaves the
/// strip's 28 pt empty only when it is. Runs on the main thread (bridge handlers do).
int chess_mac_chrome_set(int dark, int bg_rgb) {
    NSApplication *app = [NSApplication sharedApplication];
    app.appearance = [NSAppearance appearanceNamed:(dark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua)];
    NSColor *bgColor = nil;
    if (bg_rgb >= 0) {
        CGFloat r = ((bg_rgb >> 16) & 0xff) / 255.0;
        CGFloat g = ((bg_rgb >> 8) & 0xff) / 255.0;
        CGFloat b = (bg_rgb & 0xff) / 255.0;
        bgColor = [NSColor colorWithSRGBRed:r green:g blue:b alpha:1.0];
    }
    for (NSWindow *window in app.windows) {
        ChessConfigure(window);
        if (bgColor && ![window isKindOfClass:[NSPanel class]] && window.sheetParent == nil && (window.styleMask & NSWindowStyleMaskTitled)) {
            window.backgroundColor = bgColor;
        }
    }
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

/// 12.0 N / 29.0 M1: tiered Force Touch trackpad feedback:
/// 0 = Alignment (quiet move drop), 1 = LevelChange (capture / check / solve),
/// 2 = Generic (refused drag rebound). Silently no-ops without Force Touch.
int chess_mac_haptic(int kind) {
    NSHapticFeedbackPattern pattern = NSHapticFeedbackPatternAlignment;
    if (kind == 1) pattern = NSHapticFeedbackPatternLevelChange;
    else if (kind == 2) pattern = NSHapticFeedbackPatternGeneric;
    [[NSHapticFeedbackManager defaultPerformer] performFeedbackPattern:pattern
                                                      performanceTime:NSHapticFeedbackPerformanceTimeNow];
    return 1;
}

static NSString *ChessStringFromBytes(const char *bytes, size_t len) {
    if (!bytes || len == 0) return @"";
    return [[NSString alloc] initWithBytes:bytes length:len encoding:NSUTF8StringEncoding] ?: @"";
}

/// 29.0 M1: update document window titles immediately on language switch.
void chess_mac_set_window_title(const char *title, size_t len) {
    NSString *text = ChessStringFromBytes(title, len);
    if (text.length == 0) return;
    for (NSWindow *window in [NSApplication sharedApplication].windows) {
        if ([window isKindOfClass:[NSPanel class]] || window.sheetParent != nil) continue;
        if (window.styleMask & NSWindowStyleMaskTitled) window.title = text;
    }
}

/// 29.0 M1: relabel a top-level menu in [NSApp mainMenu] identified by one of
/// its submenu items' command string (stored by SDK appkit_host.m in
/// item.representedObject).
int chess_mac_relabel_top_menu(const char *anchor_cmd, size_t anchor_len, const char *title, size_t title_len) {
    NSMenu *mainMenu = [NSApplication sharedApplication].mainMenu;
    if (!mainMenu) return 0;
    NSString *anchor = ChessStringFromBytes(anchor_cmd, anchor_len);
    NSString *label = ChessStringFromBytes(title, title_len);
    if (anchor.length == 0 || label.length == 0) return 0;
    for (NSMenuItem *top in mainMenu.itemArray) {
        NSMenu *sub = top.submenu;
        if (!sub) continue;
        for (NSMenuItem *item in sub.itemArray) {
            if ([item.representedObject isKindOfClass:[NSString class]] &&
                [(NSString *)item.representedObject isEqualToString:anchor]) {
                top.title = label;
                sub.title = label;
                return 1;
            }
        }
    }
    return 0;
}

/// 29.0 M1: relabel a command menu item in [NSApp mainMenu] in place.
int chess_mac_relabel_menu_item(const char *cmd, size_t cmd_len, const char *label, size_t label_len) {
    NSMenu *mainMenu = [NSApplication sharedApplication].mainMenu;
    if (!mainMenu) return 0;
    NSString *target = ChessStringFromBytes(cmd, cmd_len);
    NSString *text = ChessStringFromBytes(label, label_len);
    if (target.length == 0 || text.length == 0) return 0;
    int hits = 0;
    for (NSMenuItem *top in mainMenu.itemArray) {
        NSMenu *sub = top.submenu;
        if (!sub) continue;
        for (NSMenuItem *item in sub.itemArray) {
            if ([item.representedObject isKindOfClass:[NSString class]] &&
                [(NSString *)item.representedObject isEqualToString:target]) {
                item.title = text;
                hits++;
            }
        }
    }
    return hits;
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
