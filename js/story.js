/* pub-vat-cut.html: draws the four charts, wires the period switch above figure 4, fills the numbers in the
   text from data/cc8_vat_summary.json and builds the table under figure 2 from its CSV */
(function () {
    "use strict";

    const THEME = "project/charts/theme.json";
    const SUMMARY = "data/cc8_vat_summary.json";
    const narrow = window.matchMedia("(max-width: 40rem)");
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
    const waiting = new Map();
    let theme = {};

    function fetchJSON(url) {
        return fetch(url).then(function (response) {
            if (!response.ok) throw new Error(url + " " + response.status);
            return response.json();
        });
    }

    // phone settings carried in each spec: usermeta.compactSet = [[path, value], ...]
    function compact(spec) {
        ((spec.usermeta || {}).compactSet || []).forEach(function (entry) {
            const keys = entry[0].split(".");
            let o = spec;
            keys.slice(0, -1).forEach(function (k) { o = o[k] = o[k] || {}; });
            o[keys[keys.length - 1]] = entry[1];
        });
        return spec;
    }

    // data-height="desktop phone"
    function heightFor(element) {
        const heights = (element.dataset.height || "").split(/\s+/).map(Number).filter(Boolean);
        return narrow.matches && heights[1] ? heights[1] : heights[0];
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
        Object.keys(values).forEach(function (name) { view.signal(name, values[name]); });
        view.runAsync();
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

    // <div class="segmented" data-chart="id" data-signal="name"> with one button per value
    function wireSwitches() {
        document.addEventListener("click", function (event) {
            const button = event.target.closest(".segmented button");
            if (!button) return;
            const group = button.closest(".segmented");
            group.querySelectorAll("button").forEach(function (b) {
                b.setAttribute("aria-pressed", String(b === button));
            });
            const values = {};
            values[group.dataset.signal] = button.dataset.value;
            setSignals(group.dataset.chart, values);
        });
    }

    // <span data-stat="vat5.gap" data-format="signed1">+0.8%</span>: the number written in the page is the fallback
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
                if (value != null && format) spot.textContent = format(Number(value));
            });
        }).catch(function () {});
    }

    // <table data-csv="file" data-cols="field:Heading:format,...">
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

    function init() {
        wireSwitches();
        window.addEventListener("scroll", hideTooltips, { passive: true });
        document.addEventListener("keydown", function (event) { if (event.key === "Escape") hideTooltips(); });
        fillStats();
        fillTables();
        fetchJSON(THEME).catch(function () { return {}; }).then(function (loaded) {
            theme = loaded;
            lazyLoad();
        });
        let timer = 0;
        window.addEventListener("resize", function () { clearTimeout(timer); timer = setTimeout(refit, 150); });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
