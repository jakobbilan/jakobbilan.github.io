/* The project's two scroll scenes. Figure 1 opens on a street in Burnley and one in Westminster, which shrink
   into their councils' points among England's small areas. Figure 2 draws house prices month by month. */
(function () {
    "use strict";

    const Film = window.Film;
    if (!Film) return;
    document.documentElement.classList.add("film");

    const DOT = 20;
    const FAR = Date.UTC(2100, 0, 1);

    function charts() {
        return window.ProjectCharts || null;
    }

    function viewOf(id) {
        const api = charts();
        return api ? api.views.get(id) : null;
    }

    function summary() {
        const api = charts();
        return api ? api.summary() : null;
    }

    function parseMonth(text) {
        const parts = String(text).split("-").map(Number);
        return Date.UTC(parts[0], parts[1] - 1, 1);
    }

    function monthIndex(time) {
        const date = new Date(time);
        return (date.getUTCFullYear() - 1995) * 12 + date.getUTCMonth();
    }

    // Figure 1: two streets become two points ----------------------------------------------

    function opening(figure) {
        const graphic = figure.querySelector(".scrolly-graphic");
        const stage = figure.querySelector(".opening");
        const chart = figure.querySelector(".chart-body");
        if (!graphic || !stage || !chart) return;
        const shots = Array.from(stage.querySelectorAll(".shot"));
        // a ring marks each landed photograph as a point of the chart
        const rings = shots.map(function () {
            const ring = document.createElement("span");
            ring.className = "ring";
            ring.setAttribute("aria-hidden", "true");
            stage.appendChild(ring);
            return ring;
        });
        let targets = null;

        // where Burnley's and Westminster's points sit on the chart, in the stage's coordinates
        function measure() {
            const data = summary();
            const pair = data && data.facts && data.facts.pair;
            const view = viewOf(chart.id);
            const surface = chart.querySelector("canvas, svg");
            if (!pair || !view || !surface) return null;
            let x;
            let y;
            try {
                x = view.scale("x");
                y = view.scale("y");
            } catch (error) {
                return null;
            }
            if (typeof x !== "function" || typeof y !== "function") return null;
            const origin = view.origin();
            const box = surface.getBoundingClientRect();
            const base = stage.getBoundingClientRect();
            return [[pair.a_value, pair.a_rate], [pair.b_value, pair.b_rate]].map(function (point) {
                return {
                    x: box.left - base.left + origin[0] + x(point[0]),
                    y: box.top - base.top + origin[1] + y(point[1])
                };
            });
        }

        // t = 0: the photograph at rest; t = 1: a dot on the chart
        function place(shot, target, t) {
            if (!target || t <= 0) {
                shot.style.transform = "";
                shot.style.clipPath = "";
                return;
            }
            const width = shot.offsetWidth;
            const height = shot.offsetHeight;
            const side = Math.min(width, height);
            const e = Film.ease(t);
            const dx = (target.x - (shot.offsetLeft + width / 2)) * e;
            const dy = (target.y - (shot.offsetTop + height / 2)) * e;
            const scale = Film.lerp(1, DOT / side, e);
            shot.style.transform = "translate(" + dx.toFixed(1) + "px, " + dy.toFixed(1) + "px) scale(" + scale.toFixed(4) + ")";
            shot.style.clipPath = "inset(" + ((height - side) / 2 * e).toFixed(1) + "px " + ((width - side) / 2 * e).toFixed(1) +
                "px round " + (side / 2 * e).toFixed(1) + "px)";
        }

        function draw(progress, still) {
            const a = progress[0];
            const b = progress[1];
            const pull = progress[2];
            const focus = pull > 0 ? -1 : b > 0 ? 1 : a > 0 ? 0 : -1;
            shots.forEach(function (shot, i) {
                shot.classList.toggle("is-back", focus !== -1 && focus !== i);
            });
            const reveal = still ? (pull >= 0.5 ? 1 : 0) : Film.within(pull, 0.2, 0.9);
            graphic.style.setProperty("--reveal", reveal.toFixed(3));
            graphic.classList.toggle("is-veiled", reveal < 0.02);
            const t = still ? 0 : Film.within(pull, 0.05, 0.95);
            if (t > 0 && !targets) targets = measure();
            stage.classList.toggle("is-moving", t > 0 && t < 1);
            stage.classList.toggle("is-landed", t >= 1);
            stage.classList.toggle("is-gone", still ? pull >= 0.5 : t > 0 && !targets && reveal >= 1);
            rings.forEach(function (ring, i) {
                if (targets) ring.style.transform = "translate(" + targets[i].x.toFixed(1) + "px, " + targets[i].y.toFixed(1) + "px)";
            });
            shots.forEach(function (shot, i) {
                place(shot, targets && targets[i], targets ? t : 0);
                shot.style.opacity = !targets && t > 0 ? String(1 - reveal) : "";
            });
        }

        Film.add(figure, {
            beats: ".beat",
            draw: draw,
            resize: function () {
                targets = null;
            }
        });
        document.addEventListener("chart:ready", function (event) {
            if (event.detail && event.detail.id === chart.id) {
                targets = null;
                Film.refresh();
            }
        });
        figure.addEventListener("relayout", function () {
            targets = null;
            Film.refresh();
        });
    }

    // Figure 2: prices drawn month by month ----------------------------------------------

    function prices(figure) {
        const chart = figure.querySelector(".chart-body");
        const beats = Array.from(figure.querySelectorAll("[data-beat]"));
        if (!chart || beats.length < 3) return;
        const start = Date.UTC(1995, 0, 1);
        const anchor = beats[1].dataset.month ? parseMonth(beats[1].dataset.month) : Date.UTC(2007, 3, 1);
        let shown = null;

        function draw(progress, still) {
            const view = viewOf(chart.id);
            const data = summary();
            if (!view || !data || !data.price_month) return;
            const first = monthIndex(start);
            const middle = monthIndex(anchor);
            const last = monthIndex(parseMonth(data.price_month));
            let cut = FAR;
            if (!still) {
                const index = progress[2] > 0
                    ? Math.round(Film.lerp(middle, last, progress[2]))
                    : Math.round(Film.lerp(first, middle, progress[1]));
                if (index < last) cut = Date.UTC(1995, index, 1);
            }
            if (cut === shown) return;
            shown = cut;
            view.signal("cut", cut).runAsync();
        }

        Film.add(figure, { beats: "[data-beat]", draw: draw });
        document.addEventListener("chart:ready", function (event) {
            if (event.detail && event.detail.id === chart.id) {
                shown = null;
                Film.refresh();
            }
        });
        callouts(figure);
    }

    // Values in the notes beside figure 2, read from the chart's own data file
    function callouts(figure) {
        const cells = figure.querySelectorAll("[data-region][data-month]");
        if (!cells.length) return;
        fetch("project/data/regions.csv")
            .then(function (response) {
                if (!response.ok) throw new Error("regions.csv " + response.status);
                return response.text();
            })
            .then(function (text) {
                const lines = text.trim().split(/\r?\n/);
                const head = lines.shift().split(",");
                const at = function (name) { return head.indexOf(name); };
                const rows = new Map();
                let latest = "";
                lines.forEach(function (line) {
                    const cols = line.split(",");
                    const month = cols[at("date")].slice(0, 7);
                    if (month > latest) latest = month;
                    rows.set(cols[at("region")] + "|" + month, { price: Number(cols[at("price")]), multiple: Number(cols[at("multiple")]) });
                });
                cells.forEach(function (cell) {
                    const month = cell.dataset.month === "latest" ? latest : cell.dataset.month;
                    const row = rows.get(cell.dataset.region + "|" + month);
                    if (!row) return;
                    cell.textContent = cell.dataset.kind === "price"
                        ? "£" + Math.round(row.price).toLocaleString("en-GB")
                        : row.multiple.toFixed(1) + "×";
                });
            })
            .catch(function (error) {
                console.warn(error);
            });
    }


    // Figure 3: a camera over the map ------------------------------------------------------

    // the map's council shapes, in the coordinates of the chart's plotting area
    function shapeBounds(view, test) {
        let x1 = Infinity;
        let y1 = Infinity;
        let x2 = -Infinity;
        let y2 = -Infinity;
        (function walk(node) {
            (node.items || []).forEach(function (item) {
                if (item.mark && item.mark.marktype === "shape" && item.datum && item.bounds && test(item.datum)) {
                    x1 = Math.min(x1, item.bounds.x1);
                    y1 = Math.min(y1, item.bounds.y1);
                    x2 = Math.max(x2, item.bounds.x2);
                    y2 = Math.max(y2, item.bounds.y2);
                }
                if (item.items) item.items.forEach(walk);
            });
        })(view.scenegraph().root);
        return isFinite(x1) && x2 > x1 ? { x1: x1, y1: y1, x2: x2, y2: y2 } : null;
    }

    function cameraMap(figure) {
        const chart = figure.querySelector(".chart-body");
        const beats = Array.from(figure.querySelectorAll("[data-beat]"));
        const methods = figure.querySelector('.segmented[data-signal="method"]');
        let shownCouncil = null;
        let shownMethod = null;

        // a camera is the point at the centre of the view, in unzoomed coordinates, and a zoom factor
        function shotFor(view, lad) {
            const width = view.width();
            const height = view.height();
            const home = { x: width / 2, y: height / 2, s: 1 };
            if (!lad) return home;
            const box = shapeBounds(view, function (datum) { return datum.lad === lad; });
            if (!box) return home;
            const s = Film.clamp(0.8 * Math.min(width / (box.x2 - box.x1), height / (box.y2 - box.y1)), 1, 4.5);
            return { x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2, s: s };
        }

        function between(a, b, t) {
            const e = Film.ease(t);
            return { x: Film.lerp(a.x, b.x, e), y: Film.lerp(a.y, b.y, e), s: Math.exp(Film.lerp(Math.log(a.s), Math.log(b.s), e)) };
        }

        function apply(view, shot) {
            const tx = view.width() / 2 - shot.s * shot.x;
            const ty = view.height() / 2 - shot.s * shot.y;
            const value = shot.s > 1.001 ? "translate(" + tx.toFixed(2) + "," + ty.toFixed(2) + ") scale(" + shot.s.toFixed(4) + ")" : null;
            chart.querySelectorAll("svg .mark-shape").forEach(function (group) {
                if (value) group.setAttribute("transform", value);
                else group.removeAttribute("transform");
            });
            figure.classList.toggle("is-zoomed", shot.s > 1.2);
        }

        function setState(view, council, method) {
            const api = charts();
            if (council !== shownCouncil) {
                shownCouncil = council;
                api.setSignal(chart.id, "council", council);
            }
            if (method !== shownMethod) {
                shownMethod = method;
                api.setSignal(chart.id, "method", method);
                if (methods) methods.querySelectorAll("button").forEach(function (button) {
                    button.setAttribute("aria-pressed", String(button.dataset.value === method));
                });
            }
        }

        function draw(progress, still) {
            const view = viewOf(chart.id);
            if (!view) return;
            // the note being read: the last one whose top has reached the reading line
            let index = -1;
            progress.forEach(function (p, i) { if (p > 0) index = i; });
            if (index < 0 || (index === beats.length - 1 && progress[index] >= 1)) {
                if (index >= 0) setState(view, "", beats[index].dataset.method || "mix");
                apply(view, shotFor(view, ""));
                return;
            }
            const beat = beats[index];
            setState(view, beat.dataset.focus || "", beat.dataset.method || "mix");
            const to = shotFor(view, beat.dataset.focus);
            const from = index > 0 ? shotFor(view, beats[index - 1].dataset.focus) : shotFor(view, "");
            const t = still ? 1 : Film.within(progress[index], 0.05, 0.55);
            let shot;
            if (from.s > 1.5 && to.s > 1.5 && t < 1) {
                // from one council to another: out to England, then in
                const home = shotFor(view, "");
                shot = t < 0.5 ? between(from, home, t * 2) : between(home, to, t * 2 - 1);
            } else {
                shot = between(from, to, t);
            }
            apply(view, shot);
        }

        Film.add(figure, { beats: "[data-beat]", draw: draw });
        document.addEventListener("chart:ready", function (event) {
            if (!event.detail || event.detail.id !== chart.id) return;
            // the readouts above the map fill in once it has loaded, so the pinned stage is measured again
            setTimeout(function () {
                const api = charts();
                if (api && api.refit) api.refit();
                Film.refresh();
            }, 400);
        });
    }


    // A chart drawn year by year: each note moves time on to its own year (data-to) -----------------

    function timeline(figure) {
        const chart = figure.querySelector(".chart-body");
        const beats = Array.from(figure.querySelectorAll("[data-beat]"));
        const start = Number(figure.dataset.from);
        let last = null;
        let shown = null;

        function draw(progress, still) {
            const view = viewOf(chart.id);
            if (!view || last == null) return;
            const stops = [start].concat(beats.map(function (beat) {
                return beat.dataset.to === "latest" ? last : Number(beat.dataset.to);
            }));
            let index = -1;
            progress.forEach(function (p, i) { if (p > 0) index = i; });
            let cut = 3000;
            if (!still) {
                if (index < 0) cut = start;
                else if (!(index === beats.length - 1 && progress[index] >= 1)) {
                    cut = Math.round(Film.lerp(stops[index], stops[index + 1], progress[index]));
                }
            }
            if (cut >= last) cut = 3000;
            if (cut === shown) return;
            shown = cut;
            view.signal("cut", cut).runAsync();
        }

        Film.add(figure, { beats: "[data-beat]", draw: draw });
        document.addEventListener("chart:ready", function (event) {
            if (event.detail && event.detail.id === chart.id) {
                shown = null;
                Film.refresh();
            }
        });
        // the notes' values come from the chart's own data file
        fetch("data/cc2a_wid_top1_pretax.csv")
            .then(function (response) { return response.ok ? response.text() : Promise.reject(response.status); })
            .then(function (text) {
                const rows = text.trim().split(/\r?\n/).slice(1).map(function (line) {
                    const cols = line.split(",");
                    return { country: cols[0], year: Number(cols[2]), share: Number(cols[3]) };
                }).filter(function (row) { return isFinite(row.share); });
                last = Math.max.apply(null, rows.map(function (row) { return row.year; }));
                figure.querySelectorAll("[data-wid]").forEach(function (cell) {
                    const mine = rows.filter(function (row) { return row.country === cell.dataset.wid; });
                    if (!mine.length) return;
                    const latest = mine.reduce(function (a, b) { return b.year > a.year ? b : a; });
                    const row = cell.dataset.year === "latest" ? latest : mine.find(function (r) { return r.year === Number(cell.dataset.year); });
                    if (!row) return;
                    cell.textContent = row.share.toFixed(1) + "%" + (cell.dataset.year === "latest" ? " (" + row.year + ")" : "");
                });
                Film.refresh();
            })
            .catch(function (error) { console.warn("timeline data", error); });
    }

    function init() {
        document.querySelectorAll('[data-scene="open"]').forEach(opening);
        document.querySelectorAll('[data-scene="prices"]').forEach(prices);
        document.querySelectorAll('[data-scene="map"]').forEach(cameraMap);
        document.querySelectorAll('[data-scene="timeline"]').forEach(timeline);
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
