/*
 * 12.0 N — the Windows window's own chrome: the title bar follows the
 * page's theme (dark for 木 and 夜, light for 日 and 纸), and on Windows 11
 * the window's backdrop is Mica, which the system draws in the title bar.
 *
 * Through 11.0 the title bar was the system's default, a white or grey band
 * over a dark board in two of the four themes. The SDK's Windows host has
 * no call for either attribute, so, like the Mac's mac_chrome.m, this is the
 * app's own native code (registered as an SDK difference, B15).
 *
 * dwmapi is loaded at run time rather than linked: both attributes are newer
 * than the oldest Windows the app starts on, and a failed call (Windows 10
 * has no system backdrop; builds before 20H1 number the dark-mode attribute
 * 19, not 20) is simply skipped.
 *
 * Called from chrome.zig (chess.setChrome) on the Windows platform only.
 */
#include <windows.h>

typedef HRESULT (WINAPI *DwmSetWindowAttributeFn)(HWND, DWORD, LPCVOID, DWORD);

enum {
    CHESS_DWMWA_USE_IMMERSIVE_DARK_MODE_OLD = 19,
    CHESS_DWMWA_USE_IMMERSIVE_DARK_MODE = 20,
    CHESS_DWMWA_BORDER_COLOR = 34,
    CHESS_DWMWA_CAPTION_COLOR = 35,
    CHESS_DWMWA_TEXT_COLOR = 36,
    CHESS_DWMWA_SYSTEMBACKDROP_TYPE = 38,
    CHESS_DWMSBT_MAINWINDOW = 2, /* Mica */
};

static int chess_win_custom_chrome = 0;

int chess_win_chrome_custom_active(void) {
    return chess_win_custom_chrome;
}

static COLORREF chess_rgb_to_colorref(int rgb) {
    return (COLORREF)(((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff));
}

static DwmSetWindowAttributeFn chess_dwm_set(void) {
    static DwmSetWindowAttributeFn fn = NULL;
    static int tried = 0;
    if (!tried) {
        tried = 1;
        HMODULE dwm = LoadLibraryW(L"dwmapi.dll");
        if (dwm) fn = (DwmSetWindowAttributeFn)(void *)GetProcAddress(dwm, "DwmSetWindowAttribute");
    }
    return fn;
}

/* ------------------------------------------------------------------------
 * 35.0: what the title bar's colours stopped short of — the menu bar under
 * it, the window's icon, and where the window opens.
 *
 * The menu bar is an HMENU, which Windows draws light whatever the immersive
 * dark mode says: a white band between a dark caption and a dark board. The
 * theme draws it through two messages of its own (WM_UAHDRAWMENU and
 * WM_UAHDRAWMENUITEM — not in the SDK headers, unchanged since Vista, and
 * what Notepad++ and other Win32 apps answer for the same reason). The
 * window's procedure is wrapped to answer them in the page's colours; where
 * the theme does not send them (high contrast, classic) nothing is drawn here
 * and the menu is the system's. The drop-downs are asked of uxtheme by the
 * ordinals Windows' own apps use, from 1903 on, where those ordinals mean
 * this; earlier they stay light.
 * ------------------------------------------------------------------------ */
#define CHESS_WM_UAHDRAWMENU 0x0091
#define CHESS_WM_UAHDRAWMENUITEM 0x0092
#define CHESS_ICON_ID 1 /* chessboard.rc */
#define CHESS_PROC_PROP L"dev.hxddh.chessboard.proc"

typedef struct { HMENU hmenu; HDC hdc; DWORD flags; } ChessUahMenu;
typedef struct { int position; DWORD metrics[8]; DWORD popup[5]; } ChessUahMenuItem;
typedef struct { DRAWITEMSTRUCT dis; ChessUahMenu um; ChessUahMenuItem umi; } ChessUahDrawItem;

static int chess_menu_on = 0;
static COLORREF chess_menu_bg, chess_menu_fg;

static COLORREF chess_blend(COLORREF a, COLORREF b, int pct) {
    int r = (GetRValue(a) * (100 - pct) + GetRValue(b) * pct) / 100;
    int g = (GetGValue(a) * (100 - pct) + GetGValue(b) * pct) / 100;
    int l = (GetBValue(a) * (100 - pct) + GetBValue(b) * pct) / 100;
    return RGB(r, g, l);
}

static void chess_fill(HDC dc, const RECT *r, COLORREF c) {
    HBRUSH b = CreateSolidBrush(c);
    if (!b) return;
    FillRect(dc, r, b);
    DeleteObject(b);
}

static BOOL chess_high_contrast(void) {
    HIGHCONTRASTW hc = { sizeof hc, 0, NULL };
    return SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof hc, &hc, 0) && (hc.dwFlags & HCF_HIGHCONTRASTON);
}

/* The menu bar in window coordinates (what a window DC draws in). */
static BOOL chess_menu_rect(HWND hwnd, RECT *out) {
    MENUBARINFO info = { sizeof info };
    RECT w;
    if (!GetMenuBarInfo(hwnd, OBJID_MENU, 0, &info) || !GetWindowRect(hwnd, &w)) return FALSE;
    *out = info.rcBar;
    OffsetRect(out, -w.left, -w.top);
    return TRUE;
}

/* The one light line Windows leaves between the menu bar and the page. */
static void chess_menu_underline(HWND hwnd) {
    RECT r;
    if (!GetMenu(hwnd) || IsIconic(hwnd) || !chess_menu_rect(hwnd, &r)) return;
    RECT line = { r.left, r.bottom, r.right, r.bottom + 1 };
    HDC dc = GetWindowDC(hwnd);
    if (!dc) return;
    chess_fill(dc, &line, chess_menu_bg);
    ReleaseDC(hwnd, dc);
}

/* The system's menu font at this window's scale. */
static HFONT chess_menu_font(HWND hwnd) {
    typedef UINT (WINAPI *DpiFn)(HWND);
    typedef BOOL (WINAPI *MetricsFn)(UINT, UINT, PVOID, UINT, UINT);
    static HFONT font = NULL;
    static UINT font_dpi = 0;
    HMODULE user = GetModuleHandleW(L"user32.dll");
    DpiFn dpi_of = user ? (DpiFn)(void *)GetProcAddress(user, "GetDpiForWindow") : NULL;
    MetricsFn metrics = user ? (MetricsFn)(void *)GetProcAddress(user, "SystemParametersInfoForDpi") : NULL;
    UINT dpi = dpi_of ? dpi_of(hwnd) : 96;
    if (font && dpi == font_dpi) return font;
    NONCLIENTMETRICSW m = { sizeof m };
    if (!(metrics && metrics(SPI_GETNONCLIENTMETRICS, sizeof m, &m, 0, dpi)) &&
        !SystemParametersInfoW(SPI_GETNONCLIENTMETRICS, sizeof m, &m, 0)) return font;
    HFONT made = CreateFontIndirectW(&m.lfMenuFont);
    if (!made) return font;
    if (font) DeleteObject(font);
    font = made;
    font_dpi = dpi;
    return font;
}

static void chess_menu_item(HWND hwnd, const ChessUahDrawItem *d) {
    WCHAR text[128] = { 0 };
    MENUITEMINFOW mi = { sizeof mi };
    mi.fMask = MIIM_STRING;
    mi.dwTypeData = text;
    mi.cch = (UINT)(sizeof text / sizeof text[0]) - 1;
    if (!GetMenuItemInfoW(d->um.hmenu, (UINT)d->umi.position, TRUE, &mi)) return;
    UINT st = d->dis.itemState;
    COLORREF bg = chess_menu_bg, fg = chess_menu_fg;
    if (st & (ODS_HOTLIGHT | ODS_SELECTED)) bg = chess_blend(bg, fg, st & ODS_SELECTED ? 20 : 12);
    if (st & (ODS_GRAYED | ODS_DISABLED | ODS_INACTIVE)) fg = chess_blend(fg, bg, 40);
    RECT r = d->dis.rcItem;
    chess_fill(d->um.hdc, &r, bg);
    HFONT font = chess_menu_font(hwnd);
    HGDIOBJ was = font ? SelectObject(d->um.hdc, font) : NULL;
    int mode = SetBkMode(d->um.hdc, TRANSPARENT);
    COLORREF old = SetTextColor(d->um.hdc, fg);
    DrawTextW(d->um.hdc, text, -1, &r, DT_CENTER | DT_VCENTER | DT_SINGLELINE | (st & ODS_NOACCEL ? DT_HIDEPREFIX : 0));
    SetTextColor(d->um.hdc, old);
    SetBkMode(d->um.hdc, mode);
    if (was) SelectObject(d->um.hdc, was);
}

static LRESULT CALLBACK chess_window_proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    WNDPROC next = (WNDPROC)(void *)GetPropW(hwnd, CHESS_PROC_PROP);
    if (!next) return DefWindowProcW(hwnd, msg, wp, lp);
    if (chess_menu_on && lp && msg == CHESS_WM_UAHDRAWMENU) {
        RECT r;
        if (chess_menu_rect(hwnd, &r)) { chess_fill(((const ChessUahMenu *)lp)->hdc, &r, chess_menu_bg); return 0; }
    }
    if (chess_menu_on && lp && msg == CHESS_WM_UAHDRAWMENUITEM) {
        chess_menu_item(hwnd, (const ChessUahDrawItem *)lp);
        return 0;
    }
    if (msg == WM_NCDESTROY) {
        RemovePropW(hwnd, CHESS_PROC_PROP);
        SetWindowLongPtrW(hwnd, GWLP_WNDPROC, (LONG_PTR)next);
    }
    LRESULT out = CallWindowProcW(next, hwnd, msg, wp, lp);
    if (chess_menu_on && (msg == WM_NCPAINT || msg == WM_NCACTIVATE)) chess_menu_underline(hwnd);
    return out;
}

/* Open inside the desktop: the page asks for its own size, and on a 1366 x 768
   or a scaled laptop screen that ran under the taskbar. Shrunk to the work
   area where it is too big, and moved so that all of it shows. */
static void chess_fit_to_desktop(HWND hwnd) {
    MONITORINFO mon = { sizeof mon };
    RECT r;
    if (!GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mon) || !GetWindowRect(hwnd, &r)) return;
    const RECT *a = &mon.rcWork;
    int w = r.right - r.left, h = r.bottom - r.top, aw = a->right - a->left, ah = a->bottom - a->top;
    int nw = w > aw ? aw : w, nh = h > ah ? ah : h;
    int x = r.left, y = r.top;
    if (nw != w || nh != h || x < a->left || y < a->top || x + nw > a->right || y + nh > a->bottom) {
        x = a->left + (aw - nw) / 2;
        y = a->top + (ah - nh) / 2;
        SetWindowPos(hwnd, NULL, x, y, nw, nh, SWP_NOZORDER | SWP_NOACTIVATE);
    }
}

/* Called by the host for each window it makes, before the window is shown
   (webview2_host.cpp createNativeWindow, B21 in docs/sdk-fork-notes.md). */
void chess_win_window_created(HWND hwnd) {
    if ((GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CAPTION) != WS_CAPTION) return;
    HINSTANCE self = GetModuleHandleW(NULL);
    HICON big = (HICON)LoadImageW(self, MAKEINTRESOURCEW(CHESS_ICON_ID), IMAGE_ICON, GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON), LR_SHARED);
    HICON small_icon = (HICON)LoadImageW(self, MAKEINTRESOURCEW(CHESS_ICON_ID), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED);
    if (big) SendMessageW(hwnd, WM_SETICON, ICON_BIG, (LPARAM)big);
    if (small_icon) SendMessageW(hwnd, WM_SETICON, ICON_SMALL, (LPARAM)small_icon);
    chess_fit_to_desktop(hwnd);
    LONG_PTR proc = GetWindowLongPtrW(hwnd, GWLP_WNDPROC);
    if (proc && SetPropW(hwnd, CHESS_PROC_PROP, (HANDLE)proc))
        SetWindowLongPtrW(hwnd, GWLP_WNDPROC, (LONG_PTR)chess_window_proc);
}

static void chess_menu_theme(int dark, int bg_rgb, int fg_rgb) {
    typedef int (WINAPI *SetModeFn)(int);
    typedef void (WINAPI *FlushFn)(void);
    typedef LONG (WINAPI *VersionFn)(OSVERSIONINFOW *);
    static SetModeFn set_mode = NULL;
    static FlushFn flush = NULL;
    static int tried = 0;
    if (!tried) {
        tried = 1;
        OSVERSIONINFOW v = { sizeof v };
        HMODULE nt = GetModuleHandleW(L"ntdll.dll");
        VersionFn version = nt ? (VersionFn)(void *)GetProcAddress(nt, "RtlGetVersion") : NULL;
        if (version && version(&v) == 0 && v.dwMajorVersion >= 10 && v.dwBuildNumber >= 18362) {
            HMODULE ux = LoadLibraryW(L"uxtheme.dll");
            if (ux) {
                set_mode = (SetModeFn)(void *)GetProcAddress(ux, MAKEINTRESOURCEA(135)); /* SetPreferredAppMode */
                flush = (FlushFn)(void *)GetProcAddress(ux, MAKEINTRESOURCEA(136)); /* FlushMenuThemes */
            }
        }
    }
    chess_menu_on = bg_rgb >= 0 && fg_rgb >= 0 && !chess_high_contrast();
    if (chess_menu_on) {
        chess_menu_bg = chess_rgb_to_colorref(bg_rgb);
        chess_menu_fg = chess_rgb_to_colorref(fg_rgb);
    }
    if (set_mode) set_mode(dark ? 2 : 3); /* ForceDark, ForceLight */
    if (flush) flush();
}

/* The first window of ours that carries a menu bar. */
static BOOL CALLBACK chess_menu_window(HWND hwnd, LPARAM lp) {
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid != GetCurrentProcessId() || !GetMenu(hwnd)) return TRUE;
    *(HWND *)lp = hwnd;
    return FALSE;
}

/*
 * The menu bar in another language while it stands: `menu` is the bar's
 * position, `item` the entry's in it (separators count, as in app.zon) or -1
 * for the bar's own word. The shortcut after the tab is kept. Returns 1 when
 * the words changed. menus.zig walks the manifest and calls this for each.
 */
int chess_win_relabel_menu(int menu, int item, const char *utf8, size_t len) {
    HWND hwnd = NULL;
    EnumWindows(chess_menu_window, (LPARAM)&hwnd);
    HMENU bar = hwnd ? GetMenu(hwnd) : NULL;
    HMENU at = item < 0 ? bar : bar ? GetSubMenu(bar, menu) : NULL;
    UINT pos = (UINT)(item < 0 ? menu : item);
    WCHAR old[160] = { 0 }, text[160] = { 0 };
    int n = at ? MultiByteToWideChar(CP_UTF8, 0, utf8, (int)len, text, 100) : 0;
    if (n <= 0) return 0;
    MENUITEMINFOW mi = { sizeof mi };
    mi.fMask = MIIM_STRING;
    mi.dwTypeData = old;
    mi.cch = (UINT)(sizeof old / sizeof old[0]) - 1;
    if (!GetMenuItemInfoW(at, pos, TRUE, &mi)) return 0;
    for (const WCHAR *p = old; *p; p++) {
        if (*p != L'\t') continue;
        lstrcpynW(text + n, p, (int)(sizeof text / sizeof text[0]) - n);
        break;
    }
    mi.dwTypeData = text;
    return SetMenuItemInfoW(at, pos, TRUE, &mi) ? 1 : 0;
}

/* …then the bar measured and drawn again, and the window's own name. */
void chess_win_menu_done(const char *title, size_t len) {
    HWND hwnd = NULL;
    WCHAR text[128] = { 0 };
    EnumWindows(chess_menu_window, (LPARAM)&hwnd);
    if (!hwnd) return;
    if (MultiByteToWideChar(CP_UTF8, 0, title, (int)len, text, 127) > 0) SetWindowTextW(hwnd, text);
    DrawMenuBar(hwnd);
}

typedef struct {
    DwmSetWindowAttributeFn set;
    BOOL dark;
    int bg_rgb;
    int fg_rgb;
    int border_rgb;
    int windows;
    int mica;
} ChessChromeWalk;

/* Every top-level window of this process with a caption. */
static BOOL CALLBACK chess_chrome_each(HWND hwnd, LPARAM lp) {
    ChessChromeWalk *w = (ChessChromeWalk *)lp;
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    /* not only the visible ones: at boot the host may not have shown its
       window yet when the page first asks */
    if (pid != GetCurrentProcessId()) return TRUE;
    if ((GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CAPTION) != WS_CAPTION) return TRUE;
    BOOL dark = w->dark;
    if (FAILED(w->set(hwnd, CHESS_DWMWA_USE_IMMERSIVE_DARK_MODE, &dark, sizeof dark)))
        w->set(hwnd, CHESS_DWMWA_USE_IMMERSIVE_DARK_MODE_OLD, &dark, sizeof dark);
    /* 29.0 M1: Windows 11 DWM caption, title text, and window border tint from
       the active theme (silently skipped on Windows 10). */
    if (w->bg_rgb >= 0) {
        COLORREF caption = chess_rgb_to_colorref(w->bg_rgb);
        w->set(hwnd, CHESS_DWMWA_CAPTION_COLOR, &caption, sizeof caption);
    }
    if (w->fg_rgb >= 0) {
        COLORREF text = chess_rgb_to_colorref(w->fg_rgb);
        w->set(hwnd, CHESS_DWMWA_TEXT_COLOR, &text, sizeof text);
    }
    if (w->border_rgb >= 0) {
        COLORREF border = chess_rgb_to_colorref(w->border_rgb);
        w->set(hwnd, CHESS_DWMWA_BORDER_COLOR, &border, sizeof border);
    }
    int backdrop = CHESS_DWMSBT_MAINWINDOW;
    if (SUCCEEDED(w->set(hwnd, CHESS_DWMWA_SYSTEMBACKDROP_TYPE, &backdrop, sizeof backdrop))) w->mica++;
    /* Windows 10 does not repaint the frame for the attribute by itself */
    SetWindowPos(hwnd, NULL, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    w->windows++;
    return TRUE;
}

/*
 * Returns how many windows took the theme, with 0x100 added when Mica took
 * too — the Zig side reports both to the page's self-test, nothing else.
 */
int chess_win_chrome_set(int dark, int bg_rgb, int fg_rgb, int border_rgb) {
    chess_menu_theme(dark, bg_rgb, fg_rgb);
    DwmSetWindowAttributeFn set = chess_dwm_set();
    if (!set) return 0;
    chess_win_custom_chrome = 1;
    ChessChromeWalk w = { set, dark ? TRUE : FALSE, bg_rgb, fg_rgb, border_rgb, 0, 0 };
    EnumWindows(chess_chrome_each, (LPARAM)&w);
    return w.windows + (w.mica ? 0x100 : 0);
}

/*
 * 22.0 F5 / 23.0: the language for a first launch that has no saved choice
 * yet: 0 Chinese, 1 English, 2 Japanese. Walks the user's preferred UI
 * languages in order, the way the page's detectLang (lang-ids.js) walks
 * navigator.languages — WebView2 derives that list from the same preference —
 * and takes the first one of ours; none of ours is English, as on the page.
 * 22.0 looked at the first language only, so ["fr", "ja"] gave an English
 * menu bar over a Japanese page (review-22.0 §3.1-1).
 *
 * GetUserPreferredUILanguages is looked up at run time like dwmapi above, so
 * the header's _WIN32_WINNT does not matter; without it, the single default
 * UI language is the answer, as in 22.0.
 */
typedef BOOL (WINAPI *ChessPreferredUiLangsFn)(DWORD, PULONG, PZZWSTR, PULONG);
#define CHESS_MUI_LANGUAGE_NAME 0x8

static int chess_lang_code_of(const WCHAR *tag) {
    /* "zh-CN", "zh-Hant-TW", "ja-JP", "en-US" … : the primary subtag decides.
     * v25.4 (review-25.3 §4): stop at the terminator — a one-letter entry
     * ("x\0") had tag[2] read past its end (the next entry's first letter, or
     * past the list's double NUL when it was the last). */
    if (!tag || tag[0] == 0 || tag[1] == 0) return -1;
    WCHAR a = tag[0] | 0x20, b = tag[1] | 0x20, c = tag[2];
    if (c != 0 && c != L'-' && c != L'_') return -1;
    if (a == L'z' && b == L'h') return 0;
    if (a == L'e' && b == L'n') return 1;
    if (a == L'j' && b == L'a') return 2;
    return -1;
}

int chess_win_ui_language(void) {
    HMODULE k32 = GetModuleHandleW(L"kernel32.dll");
    ChessPreferredUiLangsFn get = k32 ? (ChessPreferredUiLangsFn)(void *)GetProcAddress(k32, "GetUserPreferredUILanguages") : NULL;
    if (get) {
        WCHAR buf[512];
        ULONG count = 0, len = (ULONG)(sizeof buf / sizeof buf[0]);
        if (get(CHESS_MUI_LANGUAGE_NAME, &count, buf, &len)) {
            for (const WCHAR *p = buf; p < buf + len && *p; p += lstrlenW(p) + 1) {
                int code = chess_lang_code_of(p);
                if (code >= 0) return code;
            }
            return 1;
        }
    }
    switch (PRIMARYLANGID(GetUserDefaultUILanguage())) {
        case LANG_CHINESE: return 0;
        case LANG_JAPANESE: return 2;
        default: return 1;
    }
}

/*
 * 25.0 (review-24.0 P5, owner 2026-11-19): one instance. A double-clicked
 * .pgn while the app is open started a second process, which then shared the
 * first one's appdata and WebView2 profile — last writer wins on the library.
 * Now the second launch leaves its paths in the open queue (main.zig) and
 * goes; the first picks them up when the page next asks (host.js polls).
 *
 * Returns 1 when this process is the one instance, 0 when another holds it.
 * The handle is kept for the process's life: the mutex goes with the process.
 */
static HANDLE chess_instance;
int chess_win_claim_instance(void) {
    chess_instance = CreateMutexW(NULL, FALSE, L"Local\\dev.hxddh.chessboard.instance");
    if (!chess_instance) return 1; /* cannot tell: behave as before, run */
    return GetLastError() == ERROR_ALREADY_EXISTS ? 0 : 1;
}

/* The launch that is about to go hands the foreground on: the one instance
   raises its window when it takes the queue, which Windows would otherwise
   refuse to a process the user did not just click. */
void chess_win_allow_foreground(void) {
    AllowSetForegroundWindow(ASFW_ANY);
}

static BOOL CALLBACK chess_raise_each(HWND hwnd, LPARAM lp) {
    (void)lp;
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid != GetCurrentProcessId()) return TRUE;
    if ((GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CAPTION) != WS_CAPTION || !IsWindowVisible(hwnd)) return TRUE;
    if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
    SetForegroundWindow(hwnd);
    return FALSE;
}

/* The one instance, when a later launch left something in the queue. */
void chess_win_raise(void) {
    EnumWindows(chess_raise_each, 0);
}

/* 25.1 (review-25.0 §2): the launch that is about to go brings the one
   instance's window back itself, restored if it was minimized. The raise
   above only came when the one instance took the queue, and a minimized
   window's page is hidden and does not ask: the file waited, and nothing on
   screen moved, until the user found the window. This process was started
   by the user's own click, so the foreground is still its to hand over.
   Only a window of this very executable (its full path), never another app
   that happens to share the name; not an owned dialog. */
/* 30.0: long-path sized. At MAX_PATH (260) an install below a deep folder
   (or one long-path aware Windows let through) failed the query, and a later
   launch woke nothing; QueryFullProcessImageNameW can return up to 32,767. */
#define CHESS_EXE_PATH_MAX 32768
static WCHAR chess_self_exe[CHESS_EXE_PATH_MAX];
static WCHAR chess_other_exe[CHESS_EXE_PATH_MAX];

static BOOL CALLBACK chess_wake_each(HWND hwnd, LPARAM lp) {
    (void)lp;
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == 0 || pid == GetCurrentProcessId()) return TRUE;
    if ((GetWindowLongPtrW(hwnd, GWL_STYLE) & WS_CAPTION) != WS_CAPTION || !IsWindowVisible(hwnd)) return TRUE;
    if (GetWindow(hwnd, GW_OWNER)) return TRUE;
    HANDLE proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!proc) return TRUE;
    DWORD n = CHESS_EXE_PATH_MAX;
    BOOL same = QueryFullProcessImageNameW(proc, 0, chess_other_exe, &n) && lstrcmpiW(chess_other_exe, chess_self_exe) == 0;
    CloseHandle(proc);
    if (!same) return TRUE;
    if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
    SetForegroundWindow(hwnd);
    return FALSE;
}

void chess_win_wake_instance(void) {
    DWORD n = CHESS_EXE_PATH_MAX;
    if (!QueryFullProcessImageNameW(GetCurrentProcess(), 0, chess_self_exe, &n)) return;
    EnumWindows(chess_wake_each, 0);
}
