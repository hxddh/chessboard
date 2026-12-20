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
