//! 11.0 W — chess.setChrome: the page tells the shell its theme is dark or
//! light, and the shell answers whether the Mac's inset window shell is on
//! (src/native/mac_chrome.m). 12.0 N: on Windows the title bar takes the
//! theme too, with Mica on Windows 11 (src/native/win_chrome.c), and the
//! answer is still "not inset" — the page keeps its layout. Elsewhere a no-op.

const std = @import("std");
const builtin = @import("builtin");
const runner = @import("runner");
const native_sdk = @import("native_sdk");

const jsonBoolField = @import("bridge.zig").jsonBoolField;
const jsonStringField = @import("bridge.zig").jsonStringField;

extern fn chess_mac_chrome_set(dark: c_int, bg_rgb: c_int) c_int;
extern fn chess_win_chrome_set(dark: c_int, bg_rgb: c_int, fg_rgb: c_int, border_rgb: c_int) c_int;
extern fn chess_mac_haptic(kind: c_int) c_int;

/// The answer's "chrome" value: inset (the strip is there), full (full
/// screen: the system hid the titlebar) or none.
pub fn chromeState(code: c_int) []const u8 {
    return switch (code) {
        1 => "inset",
        2 => "full",
        else => "none",
    };
}

/// Parse a `#RRGGBB` string into 0x00RRGGBB, or -1 if absent / malformed.
pub fn parseHexRgb(raw: []const u8) c_int {
    if (raw.len != 7 or raw[0] != '#') return -1;
    const val = std.fmt.parseUnsigned(u32, raw[1..], 16) catch return -1;
    return @intCast(val & 0xffffff);
}

fn optionalRgb(payload: []const u8, key: []const u8) c_int {
    var buf: [16]u8 = undefined;
    const raw = jsonStringField(payload, key, &buf) orelse return -1;
    return parseHexRgb(raw);
}

/// Map a haptic kind name onto mac_chrome.m's NSHapticFeedbackPattern switch.
pub fn hapticKindCode(kind: []const u8) c_int {
    if (std.mem.eql(u8, kind, "level")) return 1;
    if (std.mem.eql(u8, kind, "generic")) return 2;
    return 0;
}

fn hostOs() []const u8 {
    if (comptime runner.mac_shell) return "mac";
    if (comptime runner.win_shell) return "win";
    return "other";
}

pub fn setChrome(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    _ = context;
    const payload = invocation.request.payload;
    const dark = jsonBoolField(payload, "dark") orelse return error.InvalidRequest;
    const bg_rgb = optionalRgb(payload, "bg");
    const fg_rgb = optionalRgb(payload, "fg");
    const border_rgb = optionalRgb(payload, "border");
    var code: c_int = 0;
    var win: c_int = 0;
    if (comptime runner.mac_shell) code = chess_mac_chrome_set(@intFromBool(dark), bg_rgb);
    if (comptime runner.win_shell) win = chess_win_chrome_set(@intFromBool(dark), bg_rgb, fg_rgb, border_rgb);
    // 12.0 N / 29.0 M1: report chrome state, Windows DWM/Mica counts, haptic
    // availability, and host OS for native dialog button order & styling.
    return std.fmt.bufPrint(output, "{{\"ok\":true,\"chrome\":\"{s}\",\"titlebar\":{d},\"mica\":{s},\"haptic\":{s},\"os\":\"{s}\"}}}", .{
        chromeState(code),
        win & 0xff,
        if ((win & 0x100) != 0) "true" else "false",
        if (runner.mac_shell) "true" else "false",
        hostOs(),
    }) catch return error.HandlerFailed;
}

/// 12.0 N / 29.0 M1 — chess.haptic: tiered trackpad feedback (align / level /
/// generic) on macOS. Elsewhere answers felt:false.
pub fn haptic(context: *anyopaque, invocation: native_sdk.bridge.Invocation, output: []u8) anyerror![]const u8 {
    _ = context;
    var kind_buf: [16]u8 = undefined;
    const kind_raw = jsonStringField(invocation.request.payload, "kind", &kind_buf) orelse "align";
    const kind = hapticKindCode(kind_raw);
    var felt: c_int = 0;
    if (comptime runner.mac_shell) felt = chess_mac_haptic(kind);
    return std.fmt.bufPrint(output, "{{\"ok\":true,\"felt\":{s}}}", .{if (felt != 0) "true" else "false"}) catch return error.HandlerFailed;
}

test "chess.setChrome answers none, inset or full" {
    try std.testing.expectEqualStrings("none", chromeState(0));
    try std.testing.expectEqualStrings("inset", chromeState(1));
    try std.testing.expectEqualStrings("full", chromeState(2));
    try std.testing.expectEqualStrings("none", chromeState(7));
}

test "parseHexRgb and hapticKindCode validate theme colors and haptic tiers" {
    try std.testing.expectEqual(@as(c_int, 0x261d16), parseHexRgb("#261d16"));
    try std.testing.expectEqual(@as(c_int, 0xFFFFFF), parseHexRgb("#FFFFFF"));
    try std.testing.expectEqual(@as(c_int, -1), parseHexRgb("261d16"));
    try std.testing.expectEqual(@as(c_int, -1), parseHexRgb("#fff"));
    try std.testing.expectEqual(@as(c_int, -1), parseHexRgb("#zzzzzz"));
    try std.testing.expectEqual(@as(c_int, 0), hapticKindCode("align"));
    try std.testing.expectEqual(@as(c_int, 1), hapticKindCode("level"));
    try std.testing.expectEqual(@as(c_int, 2), hapticKindCode("generic"));
    try std.testing.expectEqual(@as(c_int, 0), hapticKindCode("other"));
}
