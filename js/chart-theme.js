// Dark versions of the PP434 charts. The specs stay as they are: in dark mode every colour in a spec and in the
// project theme is moved to the dark ground by one rule. Its lightness is mirrored between paper and ink (in OKLab),
// its hue and chroma are kept, and greys take the site's warm dark greys. So marks that stand out on white stand out
// on dark, light tints become dark tints, and colour ramps keep their order. Light mode is untouched.
(function () {
    "use strict";

    const root = document.documentElement;
    const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const LIGHT = { paper: "#ffffff", ink: "#16191d" };
    const DARK = { paper: "#171614", ink: "#eceae5" };

    function toLinear(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    function toByte(x) {
        x = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
        return Math.round(Math.min(1, Math.max(0, x)) * 255);
    }
    function parse(value) {
        const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(value);
        if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
        let h = value.slice(1);
        if (h.length === 3) h = h.replace(/./g, "$&$&");
        return [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16); });
    }
    function lab(value) {
        const c = parse(value).map(toLinear);
        const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
        const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
        const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
        return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
    }
    function linearRgb(L, a, b) {
        const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
        const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
        const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
        return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
            -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
    }

    const lp = lab(LIGHT.paper), lk = lab(LIGHT.ink), dp = lab(DARK.paper), dk = lab(DARK.ink);
    function linear(value) { return parse(value).map(toLinear); }
    function luminance(c) {
        const v = c.map(function (x) { return Math.min(1, Math.max(0, x)); });
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    }
    function contrast(c1, c2) {
        const l1 = luminance(c1), l2 = luminance(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    // out of gamut: less chroma, same lightness and hue
    function fit(L, a, b) {
        let rgb = linearRgb(L, a, b);
        for (let k = 1; k > 0 && rgb.some(function (v) { return v < -1e-4 || v > 1 + 1e-4; }); k -= 0.05) rgb = linearRgb(L, a * k, b * k);
        return rgb;
    }
    const DARK_PAPER = linear(DARK.paper);
    const memo = new Map();

    function color(value) {
        const key = String(value).toLowerCase();
        if (memo.has(key)) return memo.get(key);
        const [L, A, B] = lab(key);
        const t = Math.min(1.15, Math.max(0, (lp[0] - L) / (lp[0] - lk[0])));
        const L2 = Math.min(0.985, dp[0] + t * (dk[0] - dp[0]));
        const tone = Math.min(1, Math.max(0, (Math.hypot(A, B) - 0.02) / 0.04));   // 0 for greys, 1 for clear colours
        const u = Math.min(1, t);
        let a = tone * A + (1 - tone) * (dp[1] + u * (dk[1] - dp[1]));
        let b = tone * B + (1 - tone) * (dp[2] + u * (dk[2] - dp[2]));
        let rgb = fit(L2, a, b);
        // never less legible than on white: anything that reached 4.5:1 there reaches it here (text-size contrast)
        const target = Math.min(4.5, contrast(linear(key), [1, 1, 1]));
        for (let L3 = L2; target > 1.5 && L3 < 0.985 && contrast(rgb, DARK_PAPER) < target; ) {
            L3 += 0.005;
            rgb = fit(L3, a, b);
        }
        const out = "#" + rgb.map(function (v) { return toByte(v).toString(16).padStart(2, "0"); }).join("");
        memo.set(key, out);
        return out;
    }

    const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
    const QUOTED = /(['"])(#[0-9a-f]{6}|#[0-9a-f]{3})\1/gi;

    function spec(value) {
        if (typeof value === "string") {
            if (HEX.test(value)) return color(value);
            const lower = value.toLowerCase();
            if (lower === "white") return color("#ffffff");
            if (lower === "black") return color("#000000");
            return value.replace(QUOTED, function (all, q, hex) { return q + color(hex) + q; });   // colours in expressions
        }
        if (Array.isArray(value)) return value.map(spec);
        if (value && typeof value === "object") {
            const out = {};
            Object.keys(value).forEach(function (key) { out[key] = spec(value[key]); });
            // a named Vega scheme becomes the same ramp, converted stop by stop
            if (typeof value.scheme === "string" && window.vega && window.vega.scheme(value.scheme)) {
                const scheme = window.vega.scheme(value.scheme);
                const stops = typeof scheme === "function"
                    ? Array.from({ length: 9 }, function (_, i) { return scheme(i / 8); })
                    : scheme;
                out.range = stops.map(color);
                delete out.scheme;
            }
            return out;
        }
        return value;
    }

    function config(theme) {
        const out = spec(theme || {});
        out.title = Object.assign({ color: color("#16191d"), subtitleColor: color("#3d434b") }, out.title);
        out.header = Object.assign({ labelColor: color("#16191d"), titleColor: color("#3d434b") }, out.header);
        return out;
    }

    function dark() {
        if (!root.classList.contains("themed")) return false;
        return root.dataset.theme ? root.dataset.theme === "dark" : darkQuery.matches;
    }

    window.chartTheme = { dark: dark, spec: spec, config: config, color: color };
})();
