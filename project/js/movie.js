/* The film at the top of the project page.
   One camera over England: the 1991 valuation, thirty years of prices, every council, every small area,
   and at last two streets. Each step on the left names its scene in data-beat; the reader's scroll moves
   the film between scenes. Every frame is drawn from project/data/movie.json, which the pipeline rebuilds
   with the data. Needs d3 (project/vendor). */
(function () {
    "use strict";

    const film = document.querySelector(".movie");
    if (!film || !window.d3) return;
    const d3 = window.d3;

    const stage = film.querySelector(".movie-stage");
    const canvas = stage.querySelector("canvas");
    const ctx = canvas.getContext("2d");
    const yearEl = stage.querySelector(".movie-year");
    const labelLayer = stage.querySelector(".movie-labels");
    const legendEl = stage.querySelector(".movie-legend");
    const figureEl = stage.querySelector(".movie-figure");
    const photos = Array.from(stage.querySelectorAll(".movie-photo"));
    let beats = Array.from(film.querySelectorAll(".movie-beat"));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const clamp = function (v, a, b) { return Math.max(a === undefined ? 0 : a, Math.min(b === undefined ? 1 : b, v)); };
    const lerp = function (a, b, t) { return a + (b - a) * t; };
    const ease = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

    // ---- colour on the night stage --------------------------------------------------------------------
    const BG = "#0b1320", LAND = "#142034";
    const lowRamp = d3.interpolateRgbBasis(["#25344f", "#3f86d6", "#b8dfff"]);
    const highRamp = d3.interpolateRgbBasis(["#25344f", "#dd8a32", "#ffd889"]);
    const heatRamp = d3.interpolateRgbBasis(["#23325a", "#3d3d82", "#8a4884", "#d1675a", "#ffab62", "#ffe1ae"]);
    const LOW = 0.0011, HIGH = 0.02;
    let NEUTRAL = 0.0064, THETA = 0;

    function rateT(r) {
        const l = Math.log(r), n = Math.log(NEUTRAL);
        return l < n ? -clamp((n - l) / (n - Math.log(LOW))) : clamp((l - n) / (Math.log(HIGH) - n));
    }
    function rateColor(r) { const t = rateT(r); return t < 0 ? lowRamp(-t) : highRamp(t); }
    function heatColor(m) { return heatRamp(clamp((m - 1) / 6)); }
    function rgbOf(c) { const o = d3.rgb(c); return [o.r, o.g, o.b]; }
    function mixRGB(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
    function css(rgb, alpha) {
        return "rgba(" + Math.round(rgb[0]) + "," + Math.round(rgb[1]) + "," + Math.round(rgb[2]) + "," + alpha.toFixed(3) + ")";
    }

    // ---- data -------------------------------------------------------------------------------------------
    let ready = false;
    let months = [], series = [], regions = [], councils = [], england = null, median = null;
    const byLad = new Map();
    const A = {};                      // the small areas, in typed arrays
    const HOME_RGB = [255, 232, 196];  // the warm light of homes at night

    function pathOf(rings) {
        const path = new Path2D();
        rings.forEach(function (ring) {
            path.moveTo(ring[0][0], ring[0][1]);
            for (let i = 1; i < ring.length; i++) path.lineTo(ring[i][0], ring[i][1]);
            path.closePath();
        });
        return path;
    }
    // council outlines are built the first time a scene draws them, not while the opening loads
    function outlineOf(c) { return c.path || (c.path = pathOf(c.rings)); }

    function boundsOf(rings) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        rings.forEach(function (ring) {
            ring.forEach(function (p) {
                if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
                if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
            });
        });
        return [x0, y0, x1, y1];
    }

    function prepare(data) {
        NEUTRAL = data.neutral_rate;
        THETA = data.theta_today || 0;
        months = data.prices.months;
        series = data.prices.series;
        england = { path: pathOf(data.england), bounds: boundsOf(data.england) };
        councils = data.councils.map(function (c, i) {
            c.index = i;
            c.bounds = boundsOf(c.rings);
            c.rateRGB = rgbOf(rateColor(c.rate));
            if (c.press === null) c.press = c.rate;   // no Band D ÷ price for this council: show its actual rate
            c.pressRGB = rgbOf(rateColor(c.press));
            byLad.set(c.lad, c);
            return c;
        });
        regions = data.regions.map(function (r) {
            r.path = pathOf(r.rings);
            r.bounds = boundsOf(r.rings);
            r.series = series.find(function (s) { return s.code === r.code; });
            return r;
        });
        median = data.median;

        const n = data.areas.lad.length;
        A.n = n;
        A.x = Float64Array.from(data.areas.x);
        A.y = Float64Array.from(data.areas.y);
        A.lad = Int16Array.from(data.areas.lad);
        A.value = Float64Array.from(data.areas.value);
        A.rate = Float64Array.from(data.areas.rate);
        A.r = new Float32Array(n);
        A.delay = new Float32Array(n);
        A.rgb = new Float32Array(n * 3);
        A.sx = new Float32Array(n);
        A.sy = new Float32Array(n);
        const homes = data.areas.homes;
        // 256 shades of the rate scale, computed once; each area then looks its colour up
        const SHADES = 256, lut = new Uint8Array(SHADES * 3);
        for (let k = 0; k < SHADES; k++) {
            const t = k / (SHADES - 1) * 2 - 1;
            const c = rgbOf(t < 0 ? lowRamp(-t) : highRamp(t));
            lut[k * 3] = c[0]; lut[k * 3 + 1] = c[1]; lut[k * 3 + 2] = c[2];
        }
        for (let i = 0; i < n; i++) {
            A.r[i] = 0.55 + Math.sqrt(homes[i]) / 48;
            // areas leave the map in a wave from the north-west, so the flight reads as a movement, not a jump
            A.delay[i] = 0.32 * clamp((656000 - A.y[i]) / 650000 * 0.6 + ((i * 2654435761) % 1000) / 1000 * 0.4);
            const k = Math.round((rateT(A.rate[i]) + 1) / 2 * (SHADES - 1)) * 3;
            A.rgb[i * 3] = lut[k]; A.rgb[i * 3 + 1] = lut[k + 1]; A.rgb[i * 3 + 2] = lut[k + 2];
        }
        A.byLad = new Map();
        for (let i = 0; i < n; i++) {
            const lad = councils[A.lad[i]].lad;
            if (!A.byLad.has(lad)) A.byLad.set(lad, []);
            A.byLad.get(lad).push(i);
        }
    }

    // ---- stage geometry ----------------------------------------------------------------------------------
    let W = 0, H = 0, DPR = 1, plot = null, camEngland = [0, 0, 1], narrow = false, stack = false;
    const scaleX = d3.scaleLog().domain([60000, 4000000]);
    const scaleY = d3.scaleLog().domain([0.0006, 0.026]);

    function fit(b, margin) {
        const bw = b[2] - b[0], bh = b[3] - b[1];
        const w = Math.max(bw, bh * W / H) * margin;
        return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, w];
    }

    function layout(size) {
        const rect = size || stage.getBoundingClientRect();
        const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
        const dpr = size ? size.dpr : Math.min(2, window.devicePixelRatio || 1);
        if (!size && w === W && h === H && dpr === DPR) { request(); return; }
        W = w; H = h; DPR = dpr;
        canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
        narrow = W < 620;
        stack = narrow && H > W * 0.75;          // a small stage held upright: charts go below the map, not beside it
        plot = narrow
            ? { x0: 46, x1: W - 16, y0: 64, y1: H - 40 }
            : { x0: 92, x1: W - 56, y0: 104, y1: H - 74 };
        scaleX.range([plot.x0, plot.x1]);
        scaleY.range([plot.y1, plot.y0]);
        councils.forEach(function (c) {
            c.sx = scaleX(clamp(c.value, 60000, 4000000));
            c.sy = scaleY(clamp(c.rate, 0.0006, 0.026));
        });
        for (let i = 0; i < A.n; i++) {
            A.sx[i] = scaleX(clamp(A.value[i], 60000, 4000000));
            A.sy[i] = scaleY(clamp(A.rate[i], 0.0006, 0.026));
        }
        // England, a little smaller than the stage so the year and the legend have room
        const b = england.bounds;
        camEngland = fit(b, narrow ? 1.1 : 1.16);
        if (!stack) camEngland[0] -= camEngland[2] * 0.06;
        if (!size) request();
    }

    function camFor(spec) {
        if (!spec || spec === "england") return camEngland;
        if (spec === "england-title") return [camEngland[0], camEngland[1] - camEngland[2] * 0.035, camEngland[2] * 1.07];
        if (spec === "england-close") {
            // between Burnley and Westminster, closer in: the pull-back from here reveals the country around them
            const a = byLad.get("E07000117"), b = byLad.get("E09000033");
            if (a && b) return [(a.x + b.x) / 2, (a.y + b.y) / 2, camEngland[2] * 0.62];
            return camEngland;
        }
        if (spec === "england-left") {
            // England on the left, the price race on the right; on a phone the race sits below the map
            if (stack) return [camEngland[0], camEngland[1] - camEngland[2] * 0.12, camEngland[2] * 1.18];
            const w = camEngland[2] * 1.42;
            return [camEngland[0] + w * 0.2, camEngland[1], w];
        }
        const council = byLad.get(spec.slice(4));
        if (!council) return camEngland;
        const zoom = spec.indexOf("lad:E09") === 0 ? 7 : 5.2;
        return fit(council.bounds, zoom);
    }

    // ---- scenes --------------------------------------------------------------------------------------------
    const BASE = {
        cam: "england", night: 0, dots: 0, dotRate: 0, regions: 0, cut: 0, inset: 0, councils: 0, press: 0,
        outline: 0.3, morph: 0, axes: 0, median: 0, flat: 0, focus: [], photo: 0, stamp: "", legend: "", figure: "",
        cities: 0, ladder: 0,
        alt: "", layout: "night", model: 0, split: 0, collapse: 0
    };
    const monthIndex = function (m) { return Math.max(0, months.indexOf(m)); };
    function sceneTable() {
        const last = months.length - 1;
        return {
            title: { cam: "england-close", night: 1, dots: 0.1, outline: 0, cities: 0, split: 1, layout: "title" },
            night: { cam: "england", night: 1, dots: 1, outline: 0.22, cities: 1, split: 0, layout: "night" },
            valued: { night: 1, dots: 0.22, outline: 0.5, stamp: "1 April 1991", cities: 0, ladder: 1 },
            p1995: { ladder: 0, cam: "england-left", night: 0, dots: 0, outline: 0.18, regions: 1, cut: 0, inset: 1, stamp: "year", legend: "heat", figure: "Figure 1", layout: "time" },
            p2007: { cut: monthIndex("2007-04") },
            pnow: { cut: last },
            claim: { regions: 0.3, inset: 0.2, stamp: "", legend: "" },
            councils: { cam: "england", regions: 0, inset: 0, councils: 1, outline: 0.42, legend: "rate", figure: "Figure 2", layout: "map" },
            burnley: { cam: "lad:E07000117", focus: ["E07000117"] },
            westminster: { cam: "lad:E09000033", focus: ["E09000033"] },
            press: { cam: "england", press: 1, focus: ["E07000117", "E09000033"], legend: "press" },
            yours: { press: 0, focus: [], legend: "rate", interactive: true },
            areas: { councils: 0.12, outline: 0.32, dots: 1, dotRate: 1, figure: "Figure 3", legend: "rate" },
            stairs: { councils: 0, outline: 0, morph: 1, axes: 1, median: 1, layout: "chart" },
            pair: { focus: ["E07000117", "E09000033"] },
            collapse: { collapse: 1, focus: ["E07000117", "E09000033"], median: 0.35 },
            flat: { flat: 1, focus: [], collapse: 0, median: 1 },
            model: { model: 1, focus: [], legend: "", layout: "photo", figure: "" },
            "street-burnley": { photo: 1, focus: ["E07000117"], legend: "", layout: "photo" },
            "street-westminster": { photo: 2, focus: ["E09000033"] },
            outro: { photo: 0, focus: [], dots: 0, councils: 0, outline: 0, morph: 0, axes: 0, median: 0, flat: 0, legend: "", figure: "", layout: "photo" }
        };
    }
    let STATES = [];
    function buildStates() {
        const table = sceneTable();
        let current = Object.assign({}, BASE);
        STATES = beats.map(function (beat) {
            const own = table[beat.dataset.beat] || {};
            current = Object.assign({}, current, { interactive: false }, own, { alt: beat.dataset.alt || current.alt });
            return current;
        });
    }

    // where the reader is: s = index of the latest step that has started + how far it has come in
    // each step's card drives the film: a scene is complete by the time its card reaches the reading position
    // (40% down a wide screen; just below the stage on a phone)
    let cards = [];
    function position() {
        const vh = window.innerHeight;
        const stacked = stage.getBoundingClientRect().width > window.innerWidth * 0.9;
        const from = stacked ? 1.0 : 0.9, span = stacked ? 0.36 : 0.5;
        let s = 0;
        for (let i = 0; i < cards.length; i++) {
            const top = cards[i].getBoundingClientRect().top;
            const stretch = Number(beats[i].dataset.span) || 1;
            // a longer scene starts while its card is still below the screen, and ends where any scene ends
            const p = clamp(((from + span * (stretch - 1)) * vh - top) / (span * vh * stretch));
            if (p > 0) s = i + Math.min(p, 0.99999); else break;   // a finished step stays the current step
        }
        return s;
    }

    function stateAt(s) {
        const j = Math.min(STATES.length - 1, Math.floor(s));
        const p = s - j;
        const to = STATES[j];
        const from = STATES[Math.max(0, j - 1)];
        const raw = j === 0 ? 1 : clamp(p / 0.85);
        const q = reduce ? (raw > 0.5 ? 1 : 0) : ease(raw);
        const st = { j: j, q: q, from: from, to: to };
        ["night", "dots", "dotRate", "regions", "inset", "councils", "press", "outline", "morph", "axes", "median", "flat", "cities", "ladder", "model", "split", "collapse"]
            .forEach(function (k) { st[k] = lerp(from[k], to[k], q); });
        st.cut = lerp(from.cut, to.cut, reduce ? q : raw);
        // the models turn for as long as their step is on screen
        st.orbit = reduce ? -4 : modelOrbit();
        const c0 = camFor(from.cam), c1 = camFor(to.cam);
        st.cam = (c0[0] === c1[0] && c0[1] === c1[1] && c0[2] === c1[2]) ? c1 : d3.interpolateZoom(c0, c1)(q);
        st.focusIn = to.focus; st.focusOut = from.focus.filter(function (f) { return to.focus.indexOf(f) < 0; });
        st.focusQ = q;
        st.photoFrom = from.photo; st.photoTo = to.photo;
        st.stamp = q > 0.5 ? to.stamp : from.stamp;
        st.legend = q > 0.5 ? to.legend : from.legend;
        st.figure = q > 0.5 ? to.figure : from.figure;
        st.alt = to.alt;
        st.layout = q > 0.5 ? to.layout : from.layout;
        st.interactive = to.interactive && q > 0.98;
        return st;
    }

    // ---- the reader's own council ----------------------------------------------------------------------
    let chosen = null, chosenCam = null, flight = null;
    function flyTo(lad) {
        const council = byLad.get(lad);
        if (!council) return;
        chosen = lad;
        // the same council stays picked out further down: lit on figure 6's map of the reform
        if (window.ProjectCharts) window.ProjectCharts.setSignal("chart-6", "council", lad);
        const target = fit(council.bounds, lad.indexOf("E09") === 0 ? 7 : 5.2);
        const start = chosenCam || (lastState ? lastState.cam : camEngland);
        const path = d3.interpolateZoom(start, target);
        if (flight) flight.stop();
        if (reduce) { chosenCam = target; draw(); return; }
        const duration = Math.min(2600, Math.max(900, path.duration * 0.9));
        flight = d3.timer(function (elapsed) {
            const t = clamp(elapsed / duration);
            chosenCam = path(ease(t));
            draw();
            if (t >= 1) flight.stop();
        });
        showChosen(council);
    }

    function showChosen(council) {
        const out = film.querySelector(".movie-result");
        if (!out) return;
        const pct = function (v) { return (100 * v).toFixed(2) + "%"; };
        const gbp = function (v) { return "£" + Math.round(v).toLocaleString("en-GB"); };
        const relative = council.rate / NEUTRAL;
        out.innerHTML = "";
        const table = document.createElement("table");
        table.className = "facts";
        const caption = table.createCaption();
        caption.textContent = council.name;
        [["Average home", gbp(Math.round(council.value / 100) * 100)], ["Average bill, 2026-27", gbp(council.bill)],
         ["Bill as share of value", pct(council.rate)],
         ["Against England’s average (" + pct(NEUTRAL) + ")", relative.toFixed(1) + "×"],
         ["At one rate for all England, " + pct(NEUTRAL), gbp(council.value * NEUTRAL) + " a year (" +
            (council.value * NEUTRAL >= council.bill ? "+" : "−") + gbp(Math.abs(council.value * NEUTRAL - council.bill)) + ")"]].forEach(function (row) {
            const tr = table.insertRow();
            const th = document.createElement("th"); th.scope = "row"; th.textContent = row[0]; tr.appendChild(th);
            const td = tr.insertCell(); td.textContent = row[1];
        });
        out.appendChild(table);
    }

    function wireControls() {
        const input = film.querySelector("[data-movie-council]");
        const locate = film.querySelector("[data-movie-locate]");
        const note = film.querySelector(".movie-locate-note");
        const byName = new Map(councils.map(function (c) { return [c.name.toLowerCase(), c.lad]; }));
        if (input) {
            const pick = function () {
                const lad = byName.get(input.value.trim().toLowerCase());
                if (lad) flyTo(lad);
            };
            input.addEventListener("change", pick);
            input.addEventListener("input", pick);
        }
        if (locate && "geolocation" in navigator && window.ProjectCharts && window.ProjectCharts.toNationalGrid) {
            locate.hidden = false;
            locate.addEventListener("click", function () {
                locate.disabled = true;
                navigator.geolocation.getCurrentPosition(function (position) {
                    locate.disabled = false;
                    const grid = window.ProjectCharts.toNationalGrid(position.coords.latitude, position.coords.longitude);
                    const hit = councils.find(function (c) {
                        return c.rings.some(function (ring) { return d3.polygonContains(ring, grid); });
                    });
                    if (hit) { if (input) input.value = hit.name; flyTo(hit.lad); }
                    else if (note) note.textContent = "That location is outside England’s councils.";
                }, function () {
                    locate.disabled = false;
                    if (note) note.textContent = "Your browser did not share a location.";
                }, { timeout: 10000, maximumAge: 600000 });
            });
        }
    }

    // ---- drawing -----------------------------------------------------------------------------------------
    let lastState = null, queued = false, printing = false;
    function request() {
        if (queued) return;
        queued = true;
        window.requestAnimationFrame(function () { queued = false; draw(); });
    }

    function multipleAt(serie, cut) {
        const i = Math.floor(cut), f = cut - i;
        const a = serie.multiple[i], b = serie.multiple[Math.min(serie.multiple.length - 1, i + 1)];
        if (a === null || a === undefined) return 1;
        return b === null || b === undefined ? a : lerp(a, b, f);
    }

    function worldTransform(cam) {
        const k = W / cam[2];
        ctx.setTransform(DPR * k, 0, 0, -DPR * k, DPR * (W / 2 - cam[0] * k), DPR * (H / 2 + cam[1] * k));
        return k;
    }
    function toScreen(cam, x, y) {
        const k = W / cam[2];
        return [(x - cam[0]) * k + W / 2, (cam[1] - y) * k + H / 2];
    }

    // a touch screen already scrolls with momentum, so the film follows it more closely there than a mouse wheel
    const GLIDE = window.matchMedia("(pointer: coarse)").matches ? 0.3 : 0.14;
    let shown = null, lastFrame = 0;
    function smoothed() {
        const target = position();
        const now = performance.now();
        const dt = lastFrame ? Math.min(64, now - lastFrame) : 16;
        lastFrame = now;
        if (reduce || shown === null || Math.abs(target - shown) > 2) shown = target;
        else shown += (target - shown) * (1 - Math.pow(1 - GLIDE, dt / 16.7));
        if (Math.abs(target - shown) < 0.0004) shown = target;
        else request();                                      // keep easing towards the reader's position
        return shown;
    }

    function draw() {
        if (!ready) return;
        labelPool.forEach(function (el) { el.dataset.used = ""; });
        const st = stateAt(smoothed());
        lastState = st;
        const cam = (st.interactive && chosenCam) ? chosenCam : st.cam;
        paint(st, cam);
        overlays(st, cam);
    }

    function paint(st, cam) {
        const mapAlpha = 1 - st.morph;

        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
        ctx.globalCompositeOperation = "source-over";
        ctx.fillStyle = BG;
        ctx.fillRect(0, 0, W, H);

        // the map: land, the regions through time, the councils, their edges
        if (mapAlpha > 0.01) {
            const k = worldTransform(cam);
            ctx.globalAlpha = mapAlpha;
            ctx.fillStyle = LAND;
            ctx.fill(england.path, "evenodd");
            if (st.regions > 0.01) {
                regions.forEach(function (r) {
                    if (!r.series) return;
                    ctx.globalAlpha = mapAlpha * st.regions;
                    ctx.fillStyle = heatColor(multipleAt(r.series, st.cut));
                    ctx.fill(r.path, "evenodd");
                });
            }
            const focusSet = new Set(st.focusIn.concat(st.focusOut, st.interactive && chosen ? [chosen] : []));
            if (st.councils > 0.01) {
                const dimOthers = focusSet.size ? 0.55 : 1;
                councils.forEach(function (c) {
                    const lit = focusSet.has(c.lad);
                    ctx.globalAlpha = mapAlpha * st.councils * (lit ? 1 : lerp(1, dimOthers, st.focusIn.length ? st.focusQ : 1 - st.focusQ));
                    ctx.fillStyle = css(mixRGB(c.rateRGB, c.pressRGB, st.press), 1);
                    ctx.fill(outlineOf(c), "evenodd");
                });
            }
            if (st.outline > 0.01) {
                ctx.globalAlpha = mapAlpha * st.outline;
                ctx.strokeStyle = "rgba(205, 218, 238, 0.55)";
                ctx.lineWidth = 0.6 / k;
                councils.forEach(function (c) { ctx.stroke(outlineOf(c)); });
            }
            if (st.regions > 0.01) {
                ctx.globalAlpha = mapAlpha * st.regions * 0.7;
                ctx.strokeStyle = "rgba(11, 19, 32, 0.9)";
                ctx.lineWidth = 1.4 / k;
                regions.forEach(function (r) { ctx.stroke(r.path); });
            }
            ctx.globalAlpha = mapAlpha * 0.6;
            ctx.strokeStyle = "rgba(170, 196, 232, 0.5)";
            ctx.lineWidth = 0.9 / k;
            ctx.stroke(england.path);
            focusSet.forEach(function (lad) {
                const c = byLad.get(lad);
                if (!c) return;
                const on = st.focusIn.indexOf(lad) >= 0 || lad === chosen ? st.focusQ : 1 - st.focusQ;
                ctx.globalAlpha = mapAlpha * clamp(on);
                ctx.strokeStyle = "#ffffff";
                ctx.lineWidth = 2.2 / k;
                ctx.stroke(outlineOf(c));
            });
            ctx.globalAlpha = 1;
        }

        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
        if (mapAlpha > 0.01 && !printing) {
            const r = Math.hypot(W, H) / 2;
            const shade = ctx.createRadialGradient(W / 2, H / 2, r * 0.45, W / 2, H / 2, r);
            shade.addColorStop(0, "rgba(5, 9, 16, 0)");
            shade.addColorStop(1, "rgba(5, 9, 16, " + (0.42 * mapAlpha).toFixed(3) + ")");
            ctx.fillStyle = shade;
            ctx.fillRect(0, 0, W, H);
        }

        // the axes of the staircase come in as the areas leave the map
        const landed = clamp((st.morph - 0.55) / 0.45);
        if (st.axes > 0.01 && landed > 0.01) drawAxes(Math.min(st.axes, landed));
        if (st.median > 0.01 && landed > 0.01) drawBand(Math.min(st.median, landed));
        if (st.flat > 0.01) drawFlat(st.flat);

        // the small areas: homes at night, then each area's own rate, then their flight into the staircase
        if (st.dots > 0.01) drawAreas(st, cam);

        // the median line and its reading sit above the dots
        if (st.median > 0.01 && landed > 0.01) {
            drawMedian(Math.min(st.median, landed));
            if (st.collapse < 0.05 && st.flat < 0.05) slopeLabel(Math.min(st.median, landed));
        }

        if (st.inset > 0.01) drawInset(st);
        if (st.model > 0.01 && streets) drawModels(st);
    }

    let sprite = null;
    function glowSprite() {
        if (sprite) return sprite;
        sprite = document.createElement("canvas");
        sprite.width = sprite.height = 32;
        const g = sprite.getContext("2d");
        const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
        grad.addColorStop(0, "rgba(255, 240, 214, 1)");
        grad.addColorStop(0.28, "rgba(255, 226, 180, 0.75)");
        grad.addColorStop(1, "rgba(255, 210, 150, 0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, 32, 32);
        return sprite;
    }

    function drawAreas(st, cam) {
        const k = W / cam[2];
        const glow = st.night > 0.5;
        if (glow && st.morph <= 0 && st.dotRate <= 0) {
            // homes at night: one soft light per small area, sized by its homes
            const img = glowSprite(), scale = clamp(k * 900, 0.6, 3);
            ctx.globalCompositeOperation = "lighter";
            for (let i = 0; i < A.n; i++) {
                const x = (A.x[i] - cam[0]) * k + W / 2, y = (cam[1] - A.y[i]) * k + H / 2;
                if (x < -12 || x > W + 12 || y < -12 || y > H + 12) continue;
                const r = A.r[i] * 2.3 * scale;
                ctx.globalAlpha = st.dots * 0.3;
                ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
            }
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = "source-over";
            return;
        }
        ctx.globalCompositeOperation = glow ? "lighter" : "source-over";
        const focusSet = new Set(st.focusIn.concat(st.focusOut));
        const focusing = st.focusIn.length > 0;
        const dimOthers = focusing ? lerp(1, 0.16, st.focusQ) : lerp(0.16, 1, st.focusOut.length ? st.focusQ : 1);
        const mapScale = clamp(k * 900, 0.6, 3);   // zoomed in, the dots grow with the map
        for (let i = 0; i < A.n; i++) {
            const t = st.morph <= 0 ? 0 : st.morph >= 1 ? 1 : ease(clamp((st.morph - A.delay[i]) / (1 - 0.32)));
            const mx = (A.x[i] - cam[0]) * k + W / 2, my = (cam[1] - A.y[i]) * k + H / 2;
            let x = lerp(mx, A.sx[i], t), y = lerp(my, A.sy[i], t);
            if (st.collapse > 0) {
                const home = councils[A.lad[i]], k2 = ease(st.collapse);
                x = lerp(x, home.sx, k2); y = lerp(y, home.sy, k2);
            }
            if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
            const lad = councils[A.lad[i]].lad;
            const lit = focusSet.has(lad) || (chosen && (st.interactive || st.morph > 0 || st.dotRate > 0) && lad === chosen);
            const alpha = st.dots * (glow ? 0.32 : 0.9) * (lit || !focusSet.size ? 1 : dimOthers);
            const rgb = st.dotRate <= 0 ? HOME_RGB
                : mixRGB(HOME_RGB, [A.rgb[i * 3], A.rgb[i * 3 + 1], A.rgb[i * 3 + 2]], st.dotRate);
            const r = lerp(A.r[i] * (glow ? 0.95 : 0.9) * mapScale, lit && focusing ? 2.6 : 1.7, t);
            ctx.fillStyle = css(rgb, alpha);
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 6.2832);
            ctx.fill();
            if (chosen && lad === chosen && !focusSet.size && (st.morph > 0 || st.dotRate > 0)) {
                ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
                ctx.lineWidth = 1.2;
                ctx.stroke();
            }
        }
        ctx.globalCompositeOperation = "source-over";
    }

    function drawAxes(alpha) {
        ctx.globalAlpha = alpha;
        ctx.font = (narrow ? "500 11px" : "500 13px") + " 'Fira Sans', sans-serif";
        ctx.fillStyle = "#93a2b8";
        ctx.strokeStyle = "rgba(160, 180, 210, 0.14)";
        ctx.lineWidth = 1;
        const yTicks = [0.001, 0.002, 0.005, 0.01, 0.02];
        ctx.textAlign = "right"; ctx.textBaseline = "middle";
        yTicks.forEach(function (v) {
            const y = scaleY(v);
            ctx.beginPath(); ctx.moveTo(plot.x0, y); ctx.lineTo(plot.x1, y); ctx.stroke();
            ctx.fillText((v * 100).toString().replace(/0+$/, "") + "%", plot.x0 - 10, y);
        });
        const xTicks = narrow ? [100000, 300000, 1000000, 3000000] : [100000, 200000, 500000, 1000000, 2000000];
        ctx.textAlign = "center"; ctx.textBaseline = "top";
        xTicks.forEach(function (v) {
            const x = scaleX(v);
            ctx.fillText(v >= 1e6 ? "£" + v / 1e6 + "m" : "£" + v / 1e3 + "k", x, plot.y1 + 10);
        });
        ctx.fillStyle = "#c6d1e1";
        ctx.textAlign = "left"; ctx.textBaseline = "bottom";
        ctx.fillText("Bill as % of home value, a year", plot.x0 - (narrow ? 38 : 70), plot.y0 - 18);
        ctx.textAlign = "right"; ctx.textBaseline = "top";
        ctx.fillText("Average home value in the area", plot.x1, plot.y1 + (narrow ? 24 : 30));
        ctx.globalAlpha = 1;
    }

    function slopeLabel(progress) {
        if (!THETA || progress < 0.85) return;
        const n = median.value.length, i = Math.floor(n * 0.42);
        const x = scaleX(median.value[i]) + (narrow ? 10 : 18), y = scaleY(median.rate[i]) - (narrow ? 10 : 16);
        const more = Math.round((Math.pow(2, THETA) - 1) * 100);
        ctx.globalAlpha = clamp((progress - 0.85) / 0.15);
        ctx.font = (narrow ? "600 11px" : "600 14px") + " 'Fira Sans', sans-serif";
        ctx.textAlign = "left"; ctx.textBaseline = "bottom";
        ctx.lineWidth = 4; ctx.strokeStyle = "rgba(11, 19, 32, 0.9)";
        const text = "Twice the value, a bill " + more + "% higher";
        ctx.strokeText(text, x, y);
        ctx.fillStyle = "#ffffff"; ctx.fillText(text, x, y);
        ctx.globalAlpha = 1;
    }

    // the middle half of areas, under the dots
    function drawBand(progress) {
        const n = median.value.length;
        const upto = Math.max(1, Math.round(progress * (n - 1)));
        ctx.globalAlpha = 0.22 * progress;
        ctx.fillStyle = "#c9d6ea";
        ctx.beginPath();
        for (let i = 0; i <= upto; i++) ctx.lineTo(scaleX(median.value[i]), scaleY(median.p75[i]));
        for (let i = upto; i >= 0; i--) ctx.lineTo(scaleX(median.value[i]), scaleY(median.p25[i]));
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
    }

    // the median, over the dots, with a dark edge so it reads through the densest part of the cloud
    function drawMedian(progress) {
        const n = median.value.length;
        const upto = Math.max(1, Math.round(progress * (n - 1)));
        const line = function () {
            ctx.beginPath();
            for (let i = 0; i <= upto; i++) {
                const x = scaleX(median.value[i]), y = scaleY(median.rate[i]);
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
        };
        ctx.globalAlpha = 1;
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(11, 19, 32, 0.85)"; ctx.lineWidth = 5.2; line(); ctx.stroke();
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.4; line(); ctx.stroke();
    }

    function drawFlat(alpha) {
        const lines = [[NEUTRAL, "Flat rate raising today’s total"], [0.0048, "Fairer Share proposal"]];
        ctx.font = (narrow ? "600 11px" : "600 13px") + " 'Fira Sans', sans-serif";
        lines.forEach(function (line, i) {
            const y = scaleY(line[0]);
            const reach = plot.x0 + (plot.x1 - plot.x0) * clamp(alpha * 1.3 - i * 0.25);
            ctx.globalAlpha = clamp(alpha * 1.4 - i * 0.3);
            ctx.strokeStyle = i === 0 ? "#ffd38a" : "#9fd0ff";
            ctx.setLineDash(i === 0 ? [] : [6, 5]);
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(plot.x0, y); ctx.lineTo(reach, y); ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = ctx.strokeStyle;
            ctx.textAlign = "right"; ctx.textBaseline = i === 0 ? "bottom" : "top";
            ctx.fillText(line[1] + ", " + (line[0] * 100).toFixed(2) + "%", plot.x1, y + (i === 0 ? -6 : 6));
        });
        ctx.globalAlpha = 1;
    }

    function drawInset(st) {
        const box = stack
            ? { x0: 40, x1: W - 70, y0: H - 128, y1: H - 26 }
            : narrow
                ? { x0: W * 0.56, x1: W - 66, y0: H * 0.3, y1: H * 0.64 }      // a small stage held sideways
                : { x0: W * 0.6, x1: W - 118, y0: H * 0.34, y1: H * 0.74 };
        const x = d3.scaleLinear().domain([0, months.length - 1]).range([box.x0, box.x1]);
        const y = d3.scaleLinear().domain([1, 7.2]).range([box.y1, box.y0]);
        ctx.globalAlpha = st.inset;
        ctx.fillStyle = "rgba(11, 19, 32, 0.72)";
        if (stack) ctx.fillRect(box.x0 - 34, box.y0 - 24, box.x1 - box.x0 + 100, box.y1 - box.y0 + 50);
        ctx.font = (narrow ? "500 10px" : "500 12px") + " 'Fira Sans', sans-serif";
        ctx.fillStyle = "#8d9bb1"; ctx.strokeStyle = "rgba(160, 180, 210, 0.14)"; ctx.lineWidth = 1;
        ctx.textAlign = "right"; ctx.textBaseline = "middle";
        [1, 3, 5, 7].forEach(function (v) {
            ctx.beginPath(); ctx.moveTo(box.x0, y(v)); ctx.lineTo(box.x1, y(v)); ctx.stroke();
            ctx.fillText(v + "×", box.x0 - 8, y(v));
        });
        ctx.textAlign = "center"; ctx.textBaseline = "top";
        ["1995", "2007", "2026"].forEach(function (yr) {
            const i = Math.max(0, months.findIndex(function (m) { return m.indexOf(yr) === 0; }));
            ctx.fillText(yr, x(i), box.y1 + 8);
        });
        // April 2007, when the revaluation was due
        const due = months.indexOf("2007-04");
        if (due > 0 && st.cut >= due) {
            ctx.strokeStyle = "rgba(230, 236, 246, 0.55)"; ctx.setLineDash([3, 4]);
            ctx.beginPath(); ctx.moveTo(x(due), box.y0 - 10); ctx.lineTo(x(due), box.y1); ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = "#c6d1e1"; ctx.textAlign = "left"; ctx.textBaseline = "bottom";
            ctx.fillText("April 2007", x(due) + 5, box.y0 - 10);
        }
        if (st.cut > 18) {
            ctx.strokeStyle = "rgba(233, 238, 246, 0.75)"; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.6;
            ctx.beginPath(); ctx.moveTo(x(0), y(1)); ctx.lineTo(x(st.cut), y(1)); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = "#e9eef6"; ctx.font = (narrow ? "600 10px" : "600 12px") + " 'Fira Sans', sans-serif";
            ctx.textAlign = "left"; ctx.textBaseline = "bottom";
            ctx.globalAlpha = st.inset * clamp((st.cut - 18) / 24);
            // above the line, clear of the year labels under the axis
            ctx.fillText("Council tax bands: still 1991 values", x(Math.min(st.cut, months.length * 0.36)), y(1) - 5);
            ctx.globalAlpha = st.inset;
        }
        const upto = Math.floor(st.cut);
        const order = series.slice().sort(function (a, b) {
            const rank = function (s) { return s.name === "London" ? 2 : s.name === "North East" ? 1 : 0; };
            return rank(a) - rank(b);
        });
        order.forEach(function (s) {
            const key = s.name === "London" ? "#ffd08a" : s.name === "North East" ? "#8fc7ff" : null;
            ctx.strokeStyle = key || "rgba(170, 186, 210, 0.32)";
            ctx.lineWidth = key ? 2.4 : 1;
            ctx.beginPath();
            let started = false;
            for (let i = 0; i <= upto && i < s.multiple.length; i++) {
                if (s.multiple[i] === null) continue;
                if (!started) { ctx.moveTo(x(i), y(s.multiple[i])); started = true; } else ctx.lineTo(x(i), y(s.multiple[i]));
            }
            if (upto < s.multiple.length - 1 && st.cut > upto) ctx.lineTo(x(st.cut), y(multipleAt(s, st.cut)));
            ctx.stroke();
            if (key) {
                const m = multipleAt(s, st.cut);
                ctx.fillStyle = key;
                ctx.font = (narrow ? "600 10px" : "600 13px") + " 'Fira Sans', sans-serif";
                ctx.textAlign = "left"; ctx.textBaseline = "middle";
                const nudge = s.name === "London" ? -7 : 7;
                ctx.fillText(s.name + " " + m.toFixed(1) + "×", x(st.cut) + 8, y(m) + (Math.abs(y(m) - y(multipleAt(series.find(function (o) { return o.name === (s.name === "London" ? "North East" : "London"); }), st.cut))) < 16 ? nudge : 0));
            }
        });
        ctx.globalAlpha = 1;
    }

    // ---- the two streets as small models, side by side at one scale ------------------------------------------
    // the turn follows the reader through the models' step, from its card coming in to the next card arriving
    function modelOrbit() {
        const beat = film.querySelector('.movie-beat[data-beat="model"]');
        if (!beat) return 0;
        const card = beat.querySelector(".beat-card") || beat;
        const vh = window.innerHeight;
        const t = clamp((0.95 * vh - card.getBoundingClientRect().top) / (beat.offsetHeight + 0.5 * vh));
        return -34 + 62 * t;
    }

    let streets = null;
    const PLATE = 140;                       // metres from each street's centre to the edge of its model
    const AMBER = [232, 160, 84], BLUE = [126, 182, 255], QUIET = [62, 78, 104];

    function clipRing(ring, r) {
        // Sutherland–Hodgman against the square [-r, r]²: the models are cut cleanly at their edges
        let pts = ring.slice(0, -1);
        [[0, -r, 1], [0, r, -1], [1, -r, 1], [1, r, -1]].forEach(function (edge) {
            const axis = edge[0], bound = edge[1], sign = edge[2];
            const ok = function (pt) { return sign * (pt[axis] - bound) >= 0; };
            const cut = function (a, b) {
                const t = (bound - a[axis]) / (b[axis] - a[axis]);
                return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            };
            const out = [];
            for (let i = 0; i < pts.length; i++) {
                const a = pts[i], b = pts[(i + 1) % pts.length];
                if (ok(a)) { out.push(a); if (!ok(b)) out.push(cut(a, b)); } else if (ok(b)) out.push(cut(a, b));
            }
            pts = out;
        });
        return pts.length >= 3 ? pts : null;
    }

    function prepareStreets(data) {
        streets = {};
        data.streets.forEach(function (street) {
            street.models = street.buildings.map(function (b) {
                const ring = clipRing(b.ring, PLATE);
                if (!ring) return null;
                let area = 0;
                for (let i = 0; i < ring.length; i++) {
                    const a = ring[i], c = ring[(i + 1) % ring.length];
                    area += a[0] * c[1] - c[0] * a[1];
                }
                const cx = ring.reduce(function (t, pt) { return t + pt[0]; }, 0) / ring.length;
                const cy = ring.reduce(function (t, pt) { return t + pt[1]; }, 0) / ring.length;
                return { ring: ring, ccw: area > 0, height: b.height, front: b.front, cx: cx, cy: cy };
            }).filter(Boolean);
            streets[street.key] = street;
        });
        const note = film.querySelector("[data-model-sources]");
        if (note) {
            const all = data.streets.reduce(function (n, st) { return n + st.buildings.length; }, 0);
            const measured = data.streets.reduce(function (n, st) { return n + (st.height_sources.lidar || 0); }, 0);
            note.textContent = measured + " of " + all + " heights measured by LiDAR; the others from OpenStreetMap tags or storeys.";
        }
    }

    function drawModels(st) {
        const a = st.model;
        ctx.globalAlpha = a;
        ctx.fillStyle = BG;
        ctx.fillRect(0, 0, W, H);
        const size = stack ? Math.min(W * 0.8, H * 0.42) : Math.min(W * 0.44, H * 0.66);
        const s = size / (2 * PLATE);                      // pixels a metre, the same for both streets
        const theta = st.orbit * Math.PI / 180, ct = Math.cos(theta), sn = Math.sin(theta);
        const tilt = 0.56, lift = 0.82;                    // a camera about 34 degrees above the ground
        const light = [-0.55, -0.83];                      // light from the south-west
        [["burnley", AMBER, "Burnley"], ["westminster", BLUE, "Westminster"]].forEach(function (entry, k) {
            const street = streets[entry[0]];
            if (!street) return;
            const cx = stack ? W / 2 : W * (k === 0 ? 0.28 : 0.72);
            const cy = stack ? H * (k === 0 ? 0.3 : 0.74) : H * 0.52;
            const P = function (x, y, z) {
                const rx = x * ct - y * sn, ry = x * sn + y * ct;
                return [cx + rx * s, cy - ry * s * tilt - z * s * lift, ry];
            };
            const path = function (ring, z) {
                ctx.beginPath();
                ring.forEach(function (pt, i) { const v = P(pt[0], pt[1], z); if (i) ctx.lineTo(v[0], v[1]); else ctx.moveTo(v[0], v[1]); });
            };
            // the base, with a little thickness, like an architect's model
            const corners = [[-PLATE, -PLATE], [PLATE, -PLATE], [PLATE, PLATE], [-PLATE, PLATE]];
            const flat = corners.map(function (c) { return P(c[0], c[1], 0); });
            const depth = 9;
            ctx.globalAlpha = a;
            for (let i = 0; i < 4; i++) {
                const p0 = flat[i], q0 = flat[(i + 1) % 4];
                if (p0[2] + q0[2] > 0) continue;              // only the sides facing the camera
                ctx.fillStyle = "#070e19";
                ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(q0[0], q0[1]);
                ctx.lineTo(q0[0], q0[1] + depth); ctx.lineTo(p0[0], p0[1] + depth); ctx.closePath(); ctx.fill();
            }
            ctx.fillStyle = "#101b2d";
            path(corners, 0); ctx.closePath(); ctx.fill();
            // gardens and roads on the base
            ctx.save();
            path(corners, 0); ctx.closePath(); ctx.clip();
            ctx.fillStyle = "rgba(92, 140, 104, 0.3)";
            street.gardens.forEach(function (ring) { path(ring, 0); ctx.closePath(); ctx.fill(); });
            ctx.lineCap = "round";
            [[street.roads, "rgba(150, 168, 196, 0.3)", 1.2], [street.street_lines, "rgba(240, 244, 250, 0.85)", 2.2]].forEach(function (set) {
                ctx.strokeStyle = set[1]; ctx.lineWidth = set[2];
                set[0].forEach(function (line) { path(line, 0); ctx.stroke(); });
            });
            ctx.restore();
            // buildings, the farthest first; for each, the walls that face the camera, then the roof
            street.models.map(function (m) { return [m, m.cx * sn + m.cy * ct]; })
                .sort(function (x, y) { return y[1] - x[1]; })
                .forEach(function (pair) {
                    const m = pair[0], base = m.front ? entry[1] : QUIET, n = m.ring.length, walls = [];
                    for (let i = 0; i < n; i++) {
                        const p = m.ring[i], q = m.ring[(i + 1) % n];
                        let nx = q[1] - p[1], ny = -(q[0] - p[0]);      // outward normal of a clockwise ring
                        if (m.ccw) { nx = -nx; ny = -ny; }
                        const len = Math.hypot(nx, ny) || 1;
                        nx /= len; ny /= len;
                        if (nx * sn + ny * ct >= 0) continue;            // facing away from the camera
                        const shade = 0.5 + 0.4 * Math.max(0, nx * light[0] + ny * light[1]);
                        walls.push([p, q, shade, (p[0] + q[0]) / 2 * sn + (p[1] + q[1]) / 2 * ct]);
                    }
                    walls.sort(function (x, y) { return y[3] - x[3]; }).forEach(function (w) {
                        const p0 = P(w[0][0], w[0][1], 0), q0 = P(w[1][0], w[1][1], 0);
                        const p1 = P(w[0][0], w[0][1], m.height), q1 = P(w[1][0], w[1][1], m.height);
                        ctx.fillStyle = css(base.map(function (c) { return c * w[2]; }), a);
                        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.lineTo(p1[0], p1[1]);
                        ctx.closePath(); ctx.fill();
                    });
                    ctx.fillStyle = css(base.map(function (c) { return Math.min(255, c * 1.08 + 12); }), a);
                    ctx.strokeStyle = css([11, 19, 32], a * 0.55);
                    ctx.lineWidth = 0.6;
                    path(m.ring, m.height); ctx.closePath(); ctx.fill(); ctx.stroke();
                });
            // the name above, and under each model a 100 m bar: the same length for both streets
            const top = Math.min.apply(null, flat.map(function (v) { return v[1]; }));
            const bottom = Math.max.apply(null, flat.map(function (v) { return v[1]; })) + depth + 22;
            const bar = 100 * s;
            ctx.globalAlpha = a;
            ctx.strokeStyle = "rgba(233, 238, 246, 0.7)"; ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(cx - bar / 2, bottom); ctx.lineTo(cx + bar / 2, bottom);
            ctx.moveTo(cx - bar / 2, bottom - 4); ctx.lineTo(cx - bar / 2, bottom + 4);
            ctx.moveTo(cx + bar / 2, bottom - 4); ctx.lineTo(cx + bar / 2, bottom + 4);
            ctx.stroke();
            ctx.fillStyle = "#a9b6c9"; ctx.font = "500 12px 'Fira Sans', sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
            ctx.fillText("100 m", cx, bottom + 7);
            label("model-" + entry[0], street.street + ", " + entry[2], cx, top - 40, a, "model-name");
        });
        ctx.globalAlpha = 1;
    }

    // ---- words and pictures over the canvas ---------------------------------------------------------------
    const labelPool = new Map();
    function label(key, text, x, y, alpha, kind) {
        let el = labelPool.get(key);
        if (!el) {
            el = document.createElement("p");
            el.className = "movie-label" + (kind ? " " + kind : "");
            labelLayer.appendChild(el);
            labelPool.set(key, el);
        }
        if (el.textContent !== text) el.textContent = text;
        const flip = x > W - Math.min(190, W * 0.38);
        el.classList.toggle("is-flipped", flip);
        el.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)" + (flip ? " translateX(-100%)" : "");
        el.style.opacity = alpha.toFixed(3);
        el.dataset.used = "1";
    }

    const pct2 = function (v) { return (100 * v).toFixed(2) + "%"; };
    // the largest cities, named at their own council's centre
    const CITIES = [["Westminster", "London"], ["Birmingham", "Birmingham"], ["Manchester", "Manchester"], ["Leeds", "Leeds"],
        ["Liverpool", "Liverpool"], ["Newcastle upon Tyne", "Newcastle"], ["Bristol", "Bristol"], ["Sheffield", "Sheffield"],
        ["Nottingham", "Nottingham"], ["Leicester", "Leicester"], ["Plymouth", "Plymouth"], ["Norwich", "Norwich"]];
    const cityCouncils = new Map();
    const ladderEl = stage.querySelector(".movie-ladder");
    function overlays(st, cam) {

        // the year, or the date of the valuation
        const year = st.stamp === "year" ? months[Math.min(months.length - 1, Math.round(st.cut))].slice(0, 4) : st.stamp;
        const isDate = !!(st.stamp && st.stamp !== "year");
        if (yearEl.classList.contains("is-date") !== isDate && yearEl.textContent && year && !reduce) {
            // from the date of the valuation to the running year: fade across rather than swap
            yearEl.classList.add("is-swapping");
            clearTimeout(yearEl.swapTimer);
            yearEl.swapTimer = setTimeout(function () { yearEl.classList.remove("is-swapping"); }, 260);
        }
        if (yearEl.textContent !== year) yearEl.textContent = year;
        yearEl.classList.toggle("is-date", isDate);
        yearEl.style.opacity = year ? "1" : "0";

        if (figureEl.textContent !== st.figure) figureEl.textContent = st.figure;
        figureEl.style.opacity = st.figure ? "1" : "0";
        if (canvas.getAttribute("aria-label") !== st.alt) canvas.setAttribute("aria-label", st.alt);
        if (stage.dataset.layout !== st.layout) stage.dataset.layout = st.layout;

        // the two regions at the ends of the race
        if (stack && (st.regions > 0.05 || st.inset > 0.05)) {
            regions.forEach(function (r) {
                if (r.name !== "London" && r.name !== "North East") return;
                const m = multipleAt(r.series, st.cut);
                const c = [(r.bounds[0] + r.bounds[2]) / 2, (r.bounds[1] + r.bounds[3]) / 2];
                const p = toScreen(cam, c[0], c[1]);
                label("region-" + r.code, r.name + " " + m.toFixed(1) + "×", p[0], p[1], st.regions * (1 - st.morph), "on-map");
            });
        }

        // councils in focus, on the map or in the staircase
        const keepMine = chosen && !st.focusIn.length && !st.focusOut.length && (st.interactive || st.morph > 0.5 || st.dotRate > 0.5);
        const shown = new Set(st.focusIn.concat(st.focusOut, keepMine ? [chosen] : []));
        shown.forEach(function (lad) {
            const c = byLad.get(lad);
            if (!c) return;
            const on = st.focusIn.indexOf(lad) >= 0 ? st.focusQ : (keepMine && lad === chosen) ? 1 : 1 - st.focusQ;
            if (on < 0.02) return;
            const rate = lerp(c.rate, c.press, st.press);
            const onMap = toScreen(cam, c.x, c.y);
            let sx = 0, sy = 0;
            const idx = A.byLad.get(lad) || [];
            idx.forEach(function (i) { sx += A.sx[i]; sy += A.sy[i]; });
            const spread = idx.length ? [sx / idx.length, sy / idx.length] : onMap;
            const inChart = st.collapse > 0 ? [lerp(spread[0], c.sx, ease(st.collapse)), lerp(spread[1], c.sy, ease(st.collapse))] : spread;
            const t = ease(st.morph);
            const x = lerp(onMap[0], inChart[0], t), y = lerp(onMap[1], inChart[1], t);
            const text = st.morph > 0.5 ? c.name : c.name + " " + pct2(rate);
            label("council-" + lad, text, x, y, on * (st.councils > 0.05 || st.dots > 0.05 ? 1 : 0), "on-focus");
        });

        const cityAlpha = st.cities * clamp(1 - st.split * 1.6);
        if (cityAlpha > 0.02) {
            CITIES.forEach(function (city) {
                const c = cityCouncils.get(city[0]);
                if (!c) return;
                const p = toScreen(cam, c.x, c.y);
                label("city-" + city[0], city[1], p[0], p[1], cityAlpha * 0.85, "city");
            });
        }
        if (ladderEl) {
            ladderEl.style.opacity = st.ladder.toFixed(3);
            ladderEl.classList.toggle("is-on", st.ladder > 0.5);
        }

        labelPool.forEach(function (el) { if (!el.dataset.used) el.style.opacity = "0"; });

        // the legend
        const mode = st.legend;
        if (legendEl.dataset.mode !== mode && legendEl.dataset.next !== mode) {
            legendEl.dataset.next = mode;
            if (!legendEl.dataset.mode || reduce) {
                legendEl.dataset.mode = mode;
                legendEl.innerHTML = legendHTML(mode);
            } else {
                legendEl.classList.add("is-swapping");                 // fade out, change, fade back in
                clearTimeout(legendEl.swapTimer);
                legendEl.swapTimer = setTimeout(function () {
                    legendEl.dataset.mode = legendEl.dataset.next;
                    legendEl.innerHTML = legendHTML(legendEl.dataset.next);
                    legendEl.classList.remove("is-swapping");
                }, 220);
            }
        }
        legendEl.style.opacity = mode ? String(clamp(1 - st.morph * 1.4 + (mode === "rate" && st.axes > 0.5 ? 1 : 0))) : "0";

        // two streets
        photos.forEach(function (photo, i) {
            if (st.split > 0.001) {
                // the opening: each street as a card, which shrinks into its council's place on the map
                const c = byLad.get(i === 0 ? "E07000117" : "E09000033");
                const cw = stack ? W * 0.45 : W * 0.4, ch = stack ? H * 0.66 : H * 0.58;
                const from = [stack ? W * (i === 0 ? 0.26 : 0.74) : W * (i === 0 ? 0.28 : 0.72), H * 0.48];
                const to = c ? toScreen(cam, c.x, c.y) : from;
                const t = 1 - st.split;                              // already eased by the step's progress
                const cx = lerp(from[0], to[0], t), cy = lerp(from[1], to[1], t);
                photo.classList.add("is-card");
                photo.style.width = cw + "px"; photo.style.height = ch + "px";
                photo.style.left = (cx - cw / 2) + "px"; photo.style.top = (cy - ch / 2) + "px";
                // the cards stay in sight as they shrink, and fade as they settle into their places
                const settle = clamp((t - 0.66) / 0.34);
                photo.style.transform = "scale(" + lerp(1, 0.05, Math.pow(t, 0.85)).toFixed(4) + ")";
                photo.style.opacity = (1 - settle * settle * (3 - 2 * settle)).toFixed(3);
                photo.style.filter = settle > 0 ? "blur(" + (settle * 1.5).toFixed(2) + "px)" : "";
                photo.classList.toggle("is-on", false);
                return;
            }
            if (photo.classList.contains("is-card")) {
                photo.classList.remove("is-card");
                ["width", "height", "left", "top", "transform", "filter"].forEach(function (k) { photo.style[k] = ""; });
            }
            const n = i + 1;
            const a = (st.photoTo === n ? st.focusQ : 0) + (st.photoFrom === n && st.photoTo !== n ? 1 - st.focusQ : 0);
            photo.style.opacity = clamp(a).toFixed(3);
            photo.classList.toggle("is-on", a > 0.5);
        });
    }

    function legendHTML(mode) {
        if (!mode) return "";
        if (mode === "heat") {
            const stops = d3.range(0, 1.0001, 0.1).map(function (t) { return heatRamp(t); }).join(",");
            return '<p class="legend-title">Average price, multiple of January 1995</p>' +
                '<div class="legend-bar" style="background:linear-gradient(90deg,' + stops + ')"></div>' +
                '<p class="legend-ticks"><span>1×</span><span>4×</span><span>7×</span></p>';
        }
        const ticks = narrow ? [0.0011, NEUTRAL, 0.02] : [0.0011, 0.003, NEUTRAL, 0.012, 0.02];
        const pos = function (r) { return ((rateT(r) + 1) / 2 * 100).toFixed(1) + "%"; };
        const stops = d3.range(-1, 1.0001, 0.1).map(function (t) { return t < 0 ? lowRamp(-t) : highRamp(t); }).join(",");
        return '<p class="legend-title">' + (mode === "press" ? "Band D bill ÷ average house price" : "Bill as % of home value") + "</p>" +
            '<div class="legend-bar" style="background:linear-gradient(90deg,' + stops + ')"></div>' +
            '<p class="legend-ticks is-placed">' + ticks.map(function (r, i) {
                return '<span style="left:' + pos(r) + '">' + (r === NEUTRAL ? "England " : "") + (100 * r).toFixed(r < 0.01 ? 2 : 0).replace(/\.?0+$/, "") + "%</span>";
            }).join("") + "</p>";
    }

    // ---- the numbers in the steps beside figure 1, from the same data as the film ---------------------------
    function fillCheckpoints() {
        const last = months.length - 1;
        film.querySelectorAll("[data-region][data-month]").forEach(function (cell) {
            const serie = series.find(function (s) { return s.name === cell.dataset.region; });
            if (!serie) return;
            const i = cell.dataset.month === "latest" ? last : months.indexOf(cell.dataset.month);
            if (i < 0) return;
            if (cell.dataset.kind === "price") {
                const v = serie.price[i];
                if (v !== null) cell.textContent = "£" + Math.round(v).toLocaleString("en-GB");
            } else {
                const v = serie.multiple[i];
                if (v !== null) cell.textContent = v.toFixed(1) + "×";
            }
        });
    }

    // what a council's average home would pay if every bill were the same share of value, raising today's total
    function fillFlatBills() {
        film.querySelectorAll("[data-flat-bill]").forEach(function (cell) {
            const c = byLad.get(cell.dataset.flatBill);
            if (c) cell.textContent = "£" + Math.round(c.value * NEUTRAL).toLocaleString("en-GB");
        });
    }

    // ---- start -------------------------------------------------------------------------------------------
    function start(data, streetData) {
        prepare(data);
        if (streetData && streetData.streets && streetData.streets.length === 2) prepareStreets(streetData);
        else film.querySelectorAll('.movie-beat[data-beat="model"]').forEach(function (beat) { beat.remove(); });
        beats = Array.from(film.querySelectorAll(".movie-beat"));
        cards = beats.map(function (beat) { return beat.querySelector(".beat-card, .claim") || beat; });
        buildStates();
        fillCheckpoints();
        fillFlatBills();
        CITIES.forEach(function (city) {
            const c = councils.find(function (o) { return o.name === city[0] || o.name.indexOf(city[0] + ",") === 0; });
            if (c) cityCouncils.set(city[0], c);
        });
        ready = true;
        film.classList.add("is-ready");
        layout();
        wireControls();
        window.addEventListener("scroll", request, { passive: true });
        // at load the stage starts below the site's header, so lift the cue into the first screen
        const cueEl = stage.querySelector(".scroll-cue");
        if (cueEl) {
            const below = stage.getBoundingClientRect().bottom - window.innerHeight;
            if (below > 0) cueEl.style.bottom = Math.round(below + 22) + "px";
        }
        const cue = function () {
            if (window.scrollY < 40) return;                 // layout settling can fire a scroll event at load
            film.classList.add("has-scrolled");
            window.removeEventListener("scroll", cue);
        };
        window.addEventListener("scroll", cue, { passive: true });
        window.addEventListener("resize", function () { layout(); });
        if ("ResizeObserver" in window) new ResizeObserver(function () { layout(); }).observe(stage);
        document.addEventListener("visibilitychange", request);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(request);
        // a reader who picked a council and scrolls on hands the camera back to the film
        window.addEventListener("scroll", function () {
            if (chosenCam && lastState && !lastState.interactive) { chosenCam = null; if (flight) flight.stop(); }
        }, { passive: true });
    }

    // ---- printing: the film's figures as still frames, with their key and labels, in the steps they belong to ----
    function printWords(st, cam, label, marks) {
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
        ctx.globalAlpha = 1;
        ctx.textBaseline = "top"; ctx.textAlign = "left";
        ctx.fillStyle = "#a9b6c9"; ctx.font = "600 15px 'Fira Sans', sans-serif";
        ctx.fillText(label, 22, 18);
        if (st.stamp === "year") {
            ctx.fillStyle = "#e9eef6"; ctx.font = "600 64px 'Fira Sans', sans-serif";
            ctx.fillText(months[Math.round(st.cut)].slice(0, 4), stack ? 22 : W * 0.6, 40);
        }
        // the key, as on screen
        if (st.legend) {
            const heat = st.legend === "heat";
            const bw = 300, bx = heat ? W * 0.6 : W - bw - 26, by = heat ? H - 70 : 24;
            ctx.fillStyle = "rgba(11, 19, 32, 0.8)"; ctx.fillRect(bx - 10, by - 8, bw + 20, 62);
            ctx.fillStyle = "#e9eef6"; ctx.font = "500 13px 'Fira Sans', sans-serif";
            ctx.fillText(heat ? "Average price, multiple of January 1995" : st.legend === "press" ? "Band D bill ÷ average house price" : "Bill as % of home value", bx, by);
            const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
            for (let i = 0; i <= 20; i++) {
                const t = i / 20;
                grad.addColorStop(t, heat ? heatRamp(t) : (t < 0.5 ? lowRamp(1 - t * 2) : highRamp(t * 2 - 1)));
            }
            ctx.fillStyle = grad; ctx.fillRect(bx, by + 20, bw, 10);
            ctx.fillStyle = "#a9b6c9"; ctx.font = "500 12px 'Fira Sans', sans-serif";
            const ticks = heat ? [[0, "1×"], [0.5, "4×"], [1, "7×"]]
                : [[0, "0.11%"], [0.5, "England " + (100 * NEUTRAL).toFixed(2) + "%"], [1, "2%"]];
            ticks.forEach(function (tick) {
                ctx.textAlign = tick[0] === 0 ? "left" : tick[0] === 1 ? "right" : "center";
                ctx.fillText(tick[1], bx + bw * tick[0], by + 36);
            });
            ctx.textAlign = "left";
        }
        // the councils the step is about, named where they sit
        (marks || []).forEach(function (lad) {
            const c = byLad.get(lad);
            if (!c) return;
            let at = toScreen(cam, c.x, c.y);
            if (st.morph > 0.5) {
                const idx = A.byLad.get(lad) || [];
                let sx = 0, sy = 0;
                idx.forEach(function (i) { sx += A.sx[i]; sy += A.sy[i]; });
                if (idx.length) at = [sx / idx.length, sy / idx.length];
            }
            const text = st.morph > 0.5 ? c.name : c.name + " " + (100 * c.rate).toFixed(2) + "%";
            ctx.font = "600 15px 'Fira Sans', sans-serif";
            ctx.lineWidth = 4; ctx.strokeStyle = "rgba(11, 19, 32, 0.95)";
            ctx.strokeText(text, at[0] + 9, at[1] - 9);
            ctx.fillStyle = "#ffffff"; ctx.fillText(text, at[0] + 9, at[1] - 9);
        });
    }

    const PRINTED = [
        ["pnow", "Figure 1", [], "Average house price by region, as a multiple of January 1995, to the latest month"],
        ["councils", "Figure 2", ["E07000117", "E09000033"], "Bill as a share of home value, by council, 2026-27"],
        ["stairs", "Figure 3", ["E07000117", "E09000033"], "Bill as a share of home value against home value, 6,856 small areas, log scales"]
    ];
    function stills() {
        if (!ready || film.querySelector(".print-frame")) return;
        printing = true;                       // printed frames go without the lens's vignette
        const was = { width: W, height: H };
        const live = canvas.getAttribute("aria-label");
        PRINTED.forEach(function (entry) {
            const j = beats.findIndex(function (beat) { return beat.dataset.beat === entry[0]; });
            if (j < 0) return;
            layout({ width: 1000, height: 640, dpr: 1.6 });
            const st = stateAt(j + 0.99999);
            paint(st, st.cam);
            printWords(st, st.cam, entry[1], entry[2]);
            const img = document.createElement("img");
            img.className = "print-frame";
            img.alt = entry[1] + ". " + entry[3] + ".";
            img.src = canvas.toDataURL("image/jpeg", 0.9);
            const home = film.querySelector("#" + entry[1].toLowerCase().replace(" ", "-")) || beats[j];
            const card = home.querySelector(".beat-card") || home;
            // under the figure's number, title and subtitle, as a printed figure reads
            const after = card.querySelector(".chart-subtitle") || card.querySelector(".chart-title");
            if (after) after.insertAdjacentElement("afterend", img); else card.insertBefore(img, card.firstChild);
        });
        // the two streets, in their own steps
        photos.forEach(function (photo, i) {
            const step = film.querySelector('.movie-beat[data-beat="' + (i === 0 ? "street-burnley" : "street-westminster") + '"] .beat-card');
            const pic = photo.querySelector("img");
            if (!step || !pic) return;
            const copy = pic.cloneNode(true);
            copy.className = "print-frame";
            step.insertBefore(copy, step.firstChild);
        });
        canvas.setAttribute("aria-label", live || "");
        printing = false;
        W = 0; H = 0;                         // the next layout measures the stage again
        layout();
        void was;
    }
    function unstill() {
        film.querySelectorAll(".print-frame").forEach(function (el) { el.remove(); });
    }
    window.addEventListener("beforeprint", stills);
    window.addEventListener("afterprint", unstill);
    if (window.matchMedia) {
        const printing = window.matchMedia("print");
        const onChange = function (event) { if (event.matches) stills(); };
        if (printing.addEventListener) printing.addEventListener("change", onChange);
        else if (printing.addListener) printing.addListener(onChange);
    }

    // save the frame on screen as a picture
    film.querySelectorAll("[data-movie-save]").forEach(function (button) {
        button.addEventListener("click", function () {
            const a = document.createElement("a");
            a.download = "council-tax-film-frame.png";
            a.href = canvas.toDataURL("image/png");
            a.click();
        });
    });

    const optional = fetch("project/data/streets.json")
        .then(function (response) { return response.ok ? response.json() : null; })
        .catch(function () { return null; });
    Promise.all([fetch("project/data/movie.json").then(function (response) {
        if (!response.ok) throw new Error(response.status);
        return response.json();
    }), optional])
        .then(function (both) { start(both[0], both[1]); })
        .catch(function (error) {
            film.classList.add("is-failed");
            console.error("film", error);
        });
})();

/* Figures 4 to 6. Each claim comes up like an intertitle as it reaches the screen. Then the figure stays on screen
   while its steps pass beside it, and each step sets the figure to the state its table describes: a line shown,
   a council or region picked, a reform chosen. The last step hands the controls to the reader. On a phone the
   figure and its steps simply follow one another, and the controls stay with the reader throughout. */
(function () {
    "use strict";
    const acts = Array.from(document.querySelectorAll(".act"));
    if (!acts.length || !("IntersectionObserver" in window)) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.documentElement.classList.add("acts-move");
    const seen = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            entry.target.classList.add("is-in");
            seen.unobserve(entry.target);
        });
    }, { threshold: 0.35 });
    acts.forEach(function (act) {
        const claim = act.querySelector(".claim");
        if (claim) seen.observe(claim);
    });

    const scrolls = Array.from(document.querySelectorAll(".act-scroll"));
    const current = new Map();
    const pinned = function (scroll) {
        const stage = scroll.querySelector(".act-stage");
        return stage && getComputedStyle(stage).position === "sticky";
    };
    const parse = function (value) { return value !== "" && !isNaN(Number(value)) ? Number(value) : value; };
    const pairs = function (text) {
        return (text || "").split(";").map(function (part) { return part.trim(); }).filter(Boolean)
            .map(function (part) { const i = part.indexOf("="); return [part.slice(0, i), part.slice(i + 1)]; });
    };

    function slide(figure, target) {
        const slider = figure.querySelector('input[type="range"]');
        if (!slider) return;
        const marks = window.ProjectCharts && window.ProjectCharts.summary && window.ProjectCharts.summary();
        const fig6 = marks && marks.facts && marks.facts.fig6;
        const goal = target === "today" ? (fig6 && fig6.theta_today) : target === "equal" ? (fig6 && fig6.theta_equal) : Number(target);
        if (typeof goal !== "number" || isNaN(goal)) return;
        const button = figure.querySelector('[data-theta="' + target + '"]');
        const from = Number(slider.value);
        if (reduce || Math.abs(goal - from) < 0.01) { if (button) button.click(); return; }
        const begin = performance.now(), duration = 900;
        let last = from;
        (function frame(now) {
            const t = Math.min(1, (now - begin) / duration);
            const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
            const value = Math.round((from + (goal - from) * e) * 100) / 100;
            if (value !== last) {
                slider.value = String(value);
                slider.dispatchEvent(new Event("input", { bubbles: true }));
                last = value;
            }
            if (t < 1) window.requestAnimationFrame(frame);
            else if (button) button.click();
        })(begin);
    }

    // a number a step changes moves there over half a second, so a line fades in rather than appearing
    function tween(id, name, to) {
        const charts = window.ProjectCharts;
        const view = charts && charts.views && (charts.views.get ? charts.views.get(id) : charts.views[id]);
        let from;
        try { from = view ? view.signal(name) : undefined; } catch (error) { from = undefined; }
        if (reduce || typeof to !== "number" || typeof from !== "number" || from === to) {
            if (charts) charts.setSignal(id, name, to);
            return;
        }
        const begin = performance.now(), duration = 550;
        (function frame(now) {
            const t = Math.min(1, (now - begin) / duration);
            const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
            charts.setSignal(id, name, from + (to - from) * e);
            if (t < 1) window.requestAnimationFrame(frame);
        })(begin);
    }

    function apply(step, figure) {
        pairs(step.dataset.set).forEach(function (pair) {
            const at = pair[0].indexOf(":");
            if (at > 0) tween(pair[0].slice(0, at), pair[0].slice(at + 1), parse(pair[1]));
        });
        pairs(step.dataset.select).forEach(function (pair) {
            const select = figure.querySelector('select[data-signal="' + pair[0] + '"]');
            if (!select) return;
            const option = Array.from(select.options).find(function (o) { return o.value === pair[1]; });
            if (option && select.value !== pair[1]) {
                select.value = pair[1];
                select.dispatchEvent(new Event("change", { bubbles: true }));
            }
        });
        if (step.dataset.click) {
            const button = figure.querySelector(step.dataset.click);
            if (button && button.getAttribute("aria-pressed") !== "true") button.click();
        }
        if (step.dataset.slide) slide(figure, step.dataset.slide);
    }

    function update() {
        const line = window.innerHeight * 0.62;
        scrolls.forEach(function (scroll) {
            if (!pinned(scroll)) return;
            const steps = Array.from(scroll.querySelectorAll(".act-step"));
            let active = 0;
            steps.forEach(function (step, i) {
                const card = step.querySelector(".beat-card") || step;
                if (card.getBoundingClientRect().top < line) active = i;
            });
            const rect = scroll.getBoundingClientRect();
            if (rect.bottom < 0 || rect.top > window.innerHeight) return;      // only the act on screen
            if (current.get(scroll) === active) return;
            current.set(scroll, active);
            steps.forEach(function (step, i) { step.classList.toggle("is-active", i === active); });
            if (!steps[active].classList.contains("act-last")) apply(steps[active], scroll.querySelector("figure"));
        });
    }
    let queued = false;
    window.addEventListener("scroll", function () {
        if (queued) return;
        queued = true;
        window.requestAnimationFrame(function () { queued = false; update(); });
    }, { passive: true });
    window.addEventListener("resize", update);
    document.addEventListener("chart:ready", update);
})();


/* The section links glide to their section, unless the reader prefers less motion. */
(function () {
    "use strict";
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    document.querySelectorAll('.contents a[href^="#"]').forEach(function (link) {
        link.addEventListener("click", function (event) {
            const target = document.getElementById(link.getAttribute("href").slice(1));
            if (!target) return;
            event.preventDefault();
            target.scrollIntoView({ behavior: "smooth", block: "start" });
            if (history.replaceState) history.replaceState(null, "", link.getAttribute("href"));
        });
    });
})();
