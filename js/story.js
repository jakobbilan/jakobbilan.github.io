/* Data story, CC8 (pub-vat-cut.html): draws the charts with the site's theme and locale, runs the opening chart's
   scroll steps, wires the period switch, fills numbers in the text from data/cc8_vat_summary.json and builds the
   table under figure 2 from its CSV. Without JavaScript, or with reduced motion, the charts show their final state. */
(function () {
    "use strict";

    const THEME = "project/charts/theme.json";
    const SUMMARY = "data/cc8_vat_summary.json";
    const narrow = window.matchMedia("(max-width: 40rem)");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const numberLocale = { decimal: ".", thousands: ",", grouping: [3], currency: ["£", ""] };
    const timeLocale = {
        dateTime: "%a %e %B %Y %X", date: "%d/%m/%Y", time: "%H:%M:%S", periods: ["am", "pm"],
        days: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
        shortDays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        months: ["January", "February", "March", "April", "May", "June", "July", "August", "September",
            "October", "November", "December"],
        shortMonths: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    };
    const views = new Map();
    const waiting = new Map();          // chart id -> signals to apply once the chart exists
    let theme = {};

    function fetchJSON(url) {
        return fetch(url).then(function (response) {
            if (!response.ok) throw new Error(url + " " + response.status);
            return response.json();
        });
    }

    // Phone settings carried in each spec: usermeta.compactSet = [[path, value], ...]
    function setPath(spec, path, value) {
        const keys = path.split(".");
        let o = spec;
        keys.slice(0, -1).forEach(function (k) { o = o[k] = o[k] || {}; });
        o[keys[keys.length - 1]] = value;
    }
    function compact(spec) {
        ((spec.usermeta || {}).compactSet || []).forEach(function (entry) { setPath(spec, entry[0], entry[1]); });
        return spec;
    }

    function baseHeight(element) {
        const heights = (element.dataset.height || "").split(/\s+/).map(Number).filter(Boolean);
        return narrow.matches && heights[1] ? heights[1] : heights[0];
    }
    // The opening chart stays in view beside (or, on phones, above) the notes, so it is sized to the window
    function heightFor(element) {
        const base = baseHeight(element);
        if (!element.closest("[data-scrolly]") || still.matches) return base;
        const share = narrow.matches ? 0.44 : 0.7;
        return Math.round(Math.max(240, Math.min(base, window.innerHeight * share)));
    }

    function showStatus(element, text) {
        element.innerHTML = "";
        const status = document.createElement("div");
        status.className = "chart-status";
        status.textContent = text;
        element.appendChild(status);
    }

    function setSignals(id, values) {
        const view = views.get(id);
        if (!view) { waiting.set(id, Object.assign(waiting.get(id) || {}, values)); return; }
        let changed = false;
        Object.keys(values).forEach(function (name) {
            if (view.signal(name) !== values[name]) { view.signal(name, values[name]); changed = true; }
        });
        if (changed) view.runAsync();
    }

    function embed(element) {
        const height = heightFor(element);
        if (height) element.style.minHeight = height + "px";
        showStatus(element, "Loading chart…");
        return fetchJSON(element.dataset.spec)
            .then(function (spec) {
                if (height && !spec.hconcat && !spec.vconcat) spec.height = height;
                if (narrow.matches) spec = compact(spec);
                return vegaEmbed(element, spec, {
                    renderer: "svg", actions: false, config: theme,
                    formatLocale: numberLocale, timeFormatLocale: timeLocale, tooltip: { theme: "custom" }
                });
            })
            .then(function (result) {
                element.style.minHeight = "";
                views.set(element.id, result.view);
                result.view.addEventListener("touchstart", function (event, item) {
                    if (!item || item.tooltip == null) hideTooltips();
                });
                if (waiting.has(element.id)) { setSignals(element.id, waiting.get(element.id)); waiting.delete(element.id); }
            })
            .catch(function (error) {
                showStatus(element, "This chart could not be drawn.");
                console.error(element.id, error);
            });
    }

    function lazyLoad() {
        const charts = Array.from(document.querySelectorAll(".chart-body[data-spec]"));
        if (typeof IntersectionObserver !== "function") { charts.forEach(embed); return; }
        const observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                observer.unobserve(entry.target);
                embed(entry.target);
            });
        }, { rootMargin: "600px 0px" });
        charts.forEach(function (chart) { observer.observe(chart); });
    }

    function refit() {
        views.forEach(function (view, id) {
            const height = heightFor(document.getElementById(id));
            if (height && height !== view.height()) view.height(height).runAsync();
        });
    }

    // Opening chart: each note sets the step; notes with data-from and data-to also move the drawing date
    // (signal "until") as the note scrolls through the trigger line, so the lines advance with the reading.
    function scrolly(section) {
        const chart = section.querySelector(".chart-body");
        const steps = Array.from(section.querySelectorAll(".step"));
        if (!chart || !steps.length || still.matches) return;
        section.classList.add("is-live");
        const time = function (s) { return new Date(s + "T00:00:00Z").getTime(); };
        const final = { step: Number(section.dataset.finalStep), until: time(section.dataset.finalUntil) };
        let frame = 0;
        let last = "";
        function update() {
            frame = 0;
            const trigger = window.innerHeight * (narrow.matches ? 0.78 : 0.55);
            let state = null;
            let active = null;
            steps.forEach(function (step) {
                const box = step.getBoundingClientRect();
                if (box.top > trigger) return;
                active = step;
                const from = step.dataset.from ? time(step.dataset.from) : null;
                const to = step.dataset.to ? time(step.dataset.to) : null;
                const progress = Math.max(0, Math.min(1, (trigger - box.top) / Math.max(1, box.height * 0.8)));
                state = {
                    step: Number(step.dataset.step),
                    until: from === null ? time(step.dataset.until) : Math.round(from + (to - from) * progress)
                };
            });
            const box = section.getBoundingClientRect();
            if (!state) {
                const first = steps[0];
                state = { step: Number(first.dataset.step), until: time(first.dataset.until || first.dataset.from) };
            }
            if (box.bottom < trigger * 0.6) state = final;                       // scrolled past: the whole chart
            steps.forEach(function (step) { step.classList.toggle("is-active", step === active); });
            const day = 86400000;
            state.until = Math.round(state.until / day) * day;
            const key = state.step + ":" + state.until;
            if (key !== last) { last = key; setSignals(chart.id, state); }
        }
        window.addEventListener("scroll", function () { if (!frame) frame = requestAnimationFrame(update); }, { passive: true });
        window.addEventListener("resize", function () { if (!frame) frame = requestAnimationFrame(update); });
        update();
    }

    // Switches above a chart: <div class="segmented" data-chart="id" data-signal="name"> with buttons
    function wireSwitches() {
        document.addEventListener("click", function (event) {
            const button = event.target.closest(".segmented button");
            if (button) {
                const group = button.closest(".segmented");
                group.querySelectorAll("button").forEach(function (b) {
                    b.setAttribute("aria-pressed", String(b === button));
                });
                const values = {};
                values[group.dataset.signal] = button.dataset.value;
                setSignals(group.dataset.chart, values);
                return;
            }
            const save = event.target.closest("[data-save]");
            if (save) saveImage(save.dataset.save);
        });
    }

    function saveImage(id) {
        const view = views.get(id);
        if (!view) return;
        view.toImageURL("png", 2).then(function (url) {
            const link = document.createElement("a");
            link.href = url;
            link.download = id + ".png";
            document.body.appendChild(link);
            link.click();
            link.remove();
        });
    }

    // Numbers in the text: <span data-stat="vat5.gap" data-format="signed1">+0.8%</span>; the text written in the
    // page is the fallback, so it should match the summary file of the same build
    const formats = {
        int: function (v) { return Math.round(v).toLocaleString("en-GB"); },
        pct0: function (v) { return Math.round(v) + "%"; },
        pct1: function (v) { return v.toFixed(1) + "%"; },
        signed1: function (v) { return (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(1) + "%"; },
        minus1: function (v) { return (v >= 0 ? "" : "−") + Math.abs(v).toFixed(1) + "%"; },
        minus0: function (v) { return (v >= 0 ? "" : "−") + Math.abs(Math.round(v)) + "%"; },
        abs0: function (v) { return Math.abs(Math.round(v)) + "%"; },
        // change full pass-through implies: "−12.5%", "−6.25%"; "none" where the tax did not change
        fullpt: function (v) { return v === 0 ? "none" : "−" + String(Math.round(Math.abs(v) * 100) / 100) + "%"; }
    };
    function fillStats() {
        const spots = document.querySelectorAll("[data-stat]");
        if (!spots.length) return;
        fetchJSON(SUMMARY).then(function (summary) {
            spots.forEach(function (spot) {
                const value = spot.dataset.stat.split(".").reduce(function (o, k) { return o == null ? o : o[k]; }, summary);
                const format = formats[spot.dataset.format];
                if (value == null || !format) return;
                const text = format(Number(value));
                if (spot.textContent.trim() !== text) console.info("stat updated:", spot.dataset.stat, spot.textContent.trim(), "->", text);
                spot.textContent = text;
            });
        }).catch(function (error) { console.warn("summary not loaded; the text keeps its own numbers", error); });
    }

    // A table built from a CSV: <table data-csv="file" data-cols="field:Heading:format,...">
    function fillTables() {
        document.querySelectorAll("table[data-csv]").forEach(function (table) {
            const cols = table.dataset.cols.split(",").map(function (c) { const p = c.split(":"); return { field: p[0], head: p[1], format: p[2] }; });
            fetch(table.dataset.csv).then(function (r) { return r.text(); }).then(function (text) {
                const rows = vega.read(text, { type: "csv", parse: "auto" });
                const head = "<thead><tr>" + cols.map(function (c) { return "<th scope=\"col\">" + c.head + "</th>"; }).join("") + "</tr></thead>";
                const body = rows.map(function (row) {
                    return "<tr>" + cols.map(function (c, i) {
                        const v = row[c.field];
                        const cell = v === null || v === undefined || v === "" || (typeof v === "number" && isNaN(v)) ? "–"
                            : (c.format && formats[c.format] ? formats[c.format](Number(v)) : String(v));
                        return i === 0 ? "<th scope=\"row\">" + cell + "</th>" : "<td>" + cell + "</td>";
                    }).join("") + "</tr>";
                }).join("");
                table.innerHTML = head + "<tbody>" + body + "</tbody>";
            });
        });
    }

    function hideTooltips() {
        document.querySelectorAll("#vg-tooltip-element.visible, .vg-tooltip.visible").forEach(function (tip) {
            tip.classList.remove("visible");
        });
    }
    function wireTooltipDismissal() {
        window.addEventListener("scroll", hideTooltips, { passive: true });
        document.addEventListener("keydown", function (event) { if (event.key === "Escape") hideTooltips(); });
    }

    function trackProgress() {
        const bar = document.querySelector(".progress");
        if (!bar) return;
        let frame = 0;
        function update() {
            frame = 0;
            const max = document.documentElement.scrollHeight - window.innerHeight;
            bar.style.setProperty("--progress", max > 0 ? Math.min(1, window.scrollY / max) : 0);
        }
        window.addEventListener("scroll", function () { if (!frame) frame = requestAnimationFrame(update); }, { passive: true });
        update();
    }

    // Drafts and word limits, reported in the console so none survive to publication
    function checkText() {
        const drafts = document.querySelectorAll(".draft");
        if (drafts.length) console.warn(drafts.length + " passages still marked as draft (yellow).");
        document.querySelectorAll("[data-maxwords]").forEach(function (el) {
            const words = el.textContent.trim().split(/\s+/).filter(Boolean).length;
            if (words > Number(el.dataset.maxwords)) console.warn(el, words + " words; the limit is " + el.dataset.maxwords);
        });
    }

    function init() {
        trackProgress();
        wireSwitches();
        wireTooltipDismissal();
        fillStats();
        fillTables();
        checkText();
        fetchJSON(THEME).catch(function () { return {}; }).then(function (loaded) {
            theme = loaded;
            lazyLoad();
            document.querySelectorAll("[data-scrolly]").forEach(scrolly);
        });
        let timer = 0;
        window.addEventListener("resize", function () { clearTimeout(timer); timer = setTimeout(refit, 150); });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
