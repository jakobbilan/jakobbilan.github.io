/* Project page: loads the Vega-Lite charts, wires their controls, scroll steps and headline numbers */

(function () {
    "use strict";

    const THEME = "project/charts/theme.json";
    const SUMMARY = "project/data/summary.json";
    const COUNCILS = "project/data/councils.csv";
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
    const queued = new Map();
    let theme = {};
    let summary = null;
    let councils = [];

    // read by scenes.js, which moves the opening photographs and draws figure 2 as the reader scrolls
    window.ProjectCharts = {
        views: views,
        setSignal: function (id, name, value) { return setSignal(id, name, value, false); },
        summary: function () { return summary; },
        refit: function () { refit(); },
        toNationalGrid: function (lat, lon) { return toNationalGrid(lat, lon); }
    };

    // Vega, Vega-Lite and vega-embed load after the first view has painted, and in time for the first chart
    const VEGA = ["project/vendor/vega-5.33.1.min.js", "project/vendor/vega-lite-5.23.0.min.js", "project/vendor/vega-embed-6.29.0.min.js"];
    let vegaLoading = null;

    function loadVega() {
        if (window.vegaEmbed) return Promise.resolve();
        if (!vegaLoading) {
            vegaLoading = VEGA.reduce(function (chain, src) {
                return chain.then(function () {
                    return new Promise(function (resolve, reject) {
                        const script = document.createElement("script");
                        script.src = src;
                        script.onload = resolve;
                        script.onerror = function () { reject(new Error("could not load " + src)); };
                        document.head.appendChild(script);
                    });
                });
            }, Promise.resolve());
        }
        return vegaLoading;
    }

    // Figures 4 to 6 sit on the film's night stage: the same charts, with each colour of the day palette
    // swapped for its night counterpart (strong colours brighter, quiet ones darker, halos the stage's own colour)
    function fetchJSON(url) {
        return fetch(url).then(function (response) {
            if (!response.ok) throw new Error(url + " " + response.status);
            return response.json();
        });
    }

    // Numbers in page text ------------------------------------------------------------

    function formatValue(value, kind) {
        const number = Number(value);
        switch (kind) {
            case "pct0": return (100 * number).toFixed(0) + "%";
            case "gbpsigned": return Math.round(number) === 0 ? "£0"
                : (number < 0 ? "−£" : "+£") + Math.abs(Math.round(number)).toLocaleString("en-GB");
            case "pct1": return (100 * number).toFixed(1) + "%";
            case "pct2": return (100 * number).toFixed(2) + "%";
            case "pct3": return (100 * number).toFixed(3) + "%";
            // three significant figures: a council's rate (1.21%, 0.155%), as the charts' labels show it
            case "pcts": return (100 * number).toPrecision(3) + "%";
            case "gbp100": return "£" + (Math.round(number / 100) * 100).toLocaleString("en-GB");
            case "gbp": return "£" + Math.round(number).toLocaleString("en-GB");
            case "gbpk": return number >= 1e6
                ? "£" + Number((number / 1e6).toFixed(2)) + "m"
                : "£" + Math.round(number / 1000) + "k";
            case "int": return Math.round(number).toLocaleString("en-GB");
            case "million": return (number / 1e6).toFixed(1) + " million";
            case "word": return ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
                "eleven", "twelve"][Math.round(number)] || Math.round(number).toLocaleString("en-GB");
            case "thousands": return (Math.round(number / 1000) * 1000).toLocaleString("en-GB");
            case "millions": return (number / 1e6).toFixed(1) + "m";
            case "millions2": return (number / 1e6).toFixed(2) + "m";
            case "dec1": return number.toFixed(1);
            case "times": return number.toFixed(1) + "×";
            case "times0": return Math.round(number) + "×";
            case "year": return String(value).slice(0, 4);
            case "month": {
                const [year, month] = String(value).split("-").map(Number);
                return timeLocale.months[month - 1] + " " + year;
            }
            case "date": {
                const date = new Date(value);
                return date.getUTCDate() + " " + timeLocale.months[date.getUTCMonth()] + " " + date.getUTCFullYear();
            }
            default: return String(value);
        }
    }

    function lookup(path, source) {
        return path.split(".").reduce(function (node, key) {
            return node == null ? undefined : node[key];
        }, source);
    }

    // Numbers in the text: <span data-stat="facts.fig1.cheap_rate" data-format="pct2">1.49%</span>.
    // A key that summary.json lacks keeps its typed value and is reported, so typos show up at once.
    function fillStats() {
        const missing = [];
        document.querySelectorAll("[data-stat]").forEach(function (element) {
            const value = lookup(element.dataset.stat, summary);
            if (value == null) {
                missing.push(element.dataset.stat);
                return;
            }
            // rewriting an unchanged number would repaint the text for nothing
            const text = formatValue(value, element.dataset.format);
            if (element.textContent !== text) element.textContent = text;
            if (element.tagName === "TIME") element.dateTime = String(value);
        });
        if (missing.length) console.warn("No value in summary.json for: " + missing.join(", "));
    }

    // Charts ------------------------------------------------------------------------------

    // Space a chart needs beyond its plot (axes, axis titles, padding): estimated until it is drawn, then measured
    const AXIS = 56;

    function extraFor(element) {
        return Number(element.dataset.extra) || AXIS;
    }

    // Vega gives the chart's box its own role and name (from the spec); the page's description, written for the
    // reader, is kept aside before drawing and put back after
    function stashDescription(element) {
        if (element.dataset.a11yStashed) return;
        element.dataset.a11yStashed = "1";
        element.dataset.a11yRole = element.getAttribute("role") || "";
        element.dataset.a11yLabel = element.getAttribute("aria-label") || "";
    }
    function restoreDescription(element) {
        if (!element.dataset.a11yStashed) return;
        if (element.dataset.a11yLabel) element.setAttribute("aria-label", element.dataset.a11yLabel);
        else element.removeAttribute("aria-label");
        // a chart with its own controls inside keeps Vega's interactive role, so the controls stay usable
        if (element.querySelector("input, select, button, a[href]")) return;
        if (element.dataset.a11yRole) element.setAttribute("role", element.dataset.a11yRole);
        element.removeAttribute("aria-roledescription");
    }

    // a long axis title (over 40 characters) split onto two lines at its last comma, in every layer
    function wrapTitles(spec) {
        (function walk(o) {
            if (!o || typeof o !== "object") return;
            ["x", "y"].forEach(function (channel) {
                const enc = o.encoding && o.encoding[channel];
                if (!enc) return;
                [enc, enc.axis].forEach(function (host) {
                    const title = host && host.title;
                    if (typeof title !== "string" || title.length <= 40 || title.lastIndexOf(", ") < 0) return;
                    const cut = title.lastIndexOf(", ");
                    host.title = [title.slice(0, cut + 1), title.slice(cut + 2)];
                });
            });
            (o.layer || []).forEach(walk);
        })(spec);
        return spec;
    }

    function baseHeight(element) {
        const heights = (element.dataset.height || "").split(/\s+/).map(Number).filter(Boolean);
        return narrow.matches && heights[1] ? heights[1] : heights[0];
    }

    // a figure placed above the section links is not covered by them
    function navFor(section) {
        return section && section.dataset.nav === "none" ? 0 : navHeight();
    }

    function navHeight() {
        const nav = document.querySelector(".contents");
        return nav ? nav.getBoundingClientRect().height : 0;
    }

    function outerHeight(element) {
        if (!element) return 0;
        const style = getComputedStyle(element);
        return element.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
    }

    // Figure 1: chart, controls and, where there is room, the title must fit in the window together.
    // On short windows and phones the title scrolls away first (--head-h), so the chart keeps its size.
    function layoutScrolly(section) {
        const graphic = section.querySelector(".scrolly-graphic");
        const chart = graphic.querySelector(".chart-body");
        const controls = graphic.querySelector(".controls") || chart;
        // Distances are measured, not summed, so wrapped titles and collapsing margins are counted exactly
        const top = graphic.getBoundingClientRect().top;
        const headPart = controls.getBoundingClientRect().top - top;
        const chartTop = chart.getBoundingClientRect().top - top;
        const room = window.innerHeight - navFor(section) - 28;
        let height = room - chartTop - extraFor(chart);
        const titleScrolls = narrow.matches || height < 320;
        if (titleScrolls) height = room - (chartTop - headPart) - extraFor(chart);
        if (narrow.matches) height = Math.min(height, Math.round(0.45 * window.innerHeight));
        height = Math.round(Math.max(220, Math.min(baseHeight(chart), height)));
        section.classList.toggle("is-static", window.innerHeight < 480);
        graphic.style.setProperty("--head-h", titleScrolls ? Math.round(headPart) + "px" : "0px");
        return height;
    }

    function heightFor(element) {
        if (element.dataset.fit === "scrolly") return layoutScrolly(element.closest("[data-scrolly]"));
        let height = baseHeight(element);
        if (element.dataset.fit === "screen") {
            height = Math.max(300, Math.min(height, window.innerHeight - navHeight() - 90));
        }
        if (element.dataset.fit === "stage") {
            // pinned beside its steps, the chart takes the height left below the figure's title and controls
            const stage = element.closest(".act-stage");
            if (stage && getComputedStyle(stage).position === "sticky") {
                const above = element.getBoundingClientRect().top - stage.getBoundingClientRect().top;
                height = Math.max(300, Math.min(height, stage.clientHeight - above - 72));
            } else {
                height = Math.max(300, Math.min(height, window.innerHeight - navHeight() - 90));
            }
        }
        return height;
    }

    function showStatus(element, text) {
        element.innerHTML = "";
        const status = document.createElement("div");
        status.className = "chart-status";
        status.textContent = text;
        element.appendChild(status);
    }

    function embed(element) {
        const id = element.id;
        const reserve = heightFor(element);
        if (reserve) element.style.minHeight = reserve + extraFor(element) + "px";
        showStatus(element, "Loading chart…");
        return Promise.all([fetchJSON(element.dataset.spec), loadVega()])
            .then(function (loaded) {
                const spec = loaded[0];
                const height = heightFor(element);
                if (height && typeof spec.height === "number") spec.height = height;
                if (supplied.has(id)) spec.datasets = Object.assign({}, spec.datasets, supplied.get(id));
                const waiting = queued.get(id);
                if (waiting && Array.isArray(spec.params)) {
                    spec.params.forEach(function (param) {
                        if (Object.prototype.hasOwnProperty.call(waiting, param.name)) param.value = waiting[param.name];
                    });
                }
                stashDescription(element);
                // on the narrowest phones (a chart box under 300px), a long axis title wraps at its last comma
                if (element.clientWidth < 300) wrapTitles(spec);
                // dark mode: the same spec and theme with their colours moved to the dark ground (js/chart-theme.js)
                const dark = !!window.chartTheme && window.chartTheme.dark();
                return vegaEmbed(element, dark ? window.chartTheme.spec(spec) : spec, {
                    renderer: element.dataset.renderer || "svg",
                    actions: false,
                    config: dark ? window.chartTheme.config(theme) : theme,
                    formatLocale: numberLocale,
                    timeFormatLocale: timeLocale,
                    tooltip: { theme: "custom" }
                });
            })
            .then(function (result) {
                // the pinned figure is sized exactly; other charts keep their reserved space, so a chart that
                // finishes loading while the reader jumps past it does not move the page
                if (element.dataset.fit === "scrolly") element.style.minHeight = "";
                // the chart's box is an image with its own description (role="img", aria-label); the drawing inside
                // it is hidden from screen readers, which would otherwise meet hundreds of unlabelled marks
                const drawing = element.querySelector("svg");
                if (drawing) drawing.setAttribute("aria-hidden", "true");
                restoreDescription(element);
                views.set(id, result.view);
                document.dispatchEvent(new CustomEvent("chart:ready", { detail: { id: id } }));
                // on the map, a click on a council makes it the reader's council for the whole page
                if (id === "chart-3m") {
                    result.view.addEventListener("click", function (event, item) {
                        const datum = item && item.datum && (item.datum.lad ? item.datum : item.datum.datum);
                        const row = datum && datum.lad && councilRow(datum.lad);
                        if (!row) return;
                        document.querySelectorAll("input[data-council-search]").forEach(function (input) { input.value = row.name; });
                        setChosen(row.lad);
                    });
                }
                // a tap on a chart's empty space hides an open tooltip
                result.view.addEventListener("touchstart", function (event, item) {
                    if (!item || item.tooltip == null) hideTooltips();
                });
                element.dataset.extra = Math.ceil(element.getBoundingClientRect().height - result.view.height());
                if (element.dataset.fit) {
                    const height = heightFor(element);
                    if (height !== result.view.height()) return result.view.height(height).runAsync().then(function () {
                        return result;
                    });
                }
                return result;
            })
            .then(function () {
                const section = element.closest("[data-scrolly]");
                if (section) section.dispatchEvent(new CustomEvent("relayout"));
                const waiting = queued.get(id) || {};
                Object.keys(waiting).forEach(function (name) {
                    setSignal(id, name, waiting[name]);
                });
                queued.delete(id);
            })
            .catch(function (error) {
                showStatus(element, "This chart could not be drawn. Its data may not have been built yet.");
                console.error(id, error);
            });
    }

    // Figure 2's third step folds every small area into its council's point, over most of a second
    let foldFrame = 0;
    function tweenFold(id, to) {
        const view = views.get(id);
        let from = to;
        try { from = view ? view.signal("fold") : to; } catch (error) { from = to; }
        cancelAnimationFrame(foldFrame);
        if (!view || from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            setSignal(id, "fold", to, false);
            return;
        }
        const begin = performance.now(), duration = 900;
        (function frame(now) {
            const t = Math.min(1, (now - begin) / duration);
            const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
            setSignal(id, "fold", from + (to - from) * e, false);
            if (t < 1) foldFrame = requestAnimationFrame(frame);
        })(begin);
    }

    function setSignal(id, name, value, relayout) {
        if (name === "step" && id === "chart-1") tweenFold(id, Number(value) === 2 ? 1 : 0);
        const view = views.get(id);
        if (!view) {
            queued.set(id, Object.assign(queued.get(id) || {}, { [name]: value }));
            return;
        }
        try {
            // after a switch, resize() makes Vega re-measure axes and labels so longer labels stay inside the chart;
            // a slider being dragged skips it (relayout false): its charts keep fixed axes, and re-measuring every
            // frame is slow
            const updated = view.signal(name, value);
            return (relayout === false ? updated : updated.resize()).runAsync();
        } catch (error) {
            console.warn(id + ": no parameter " + name, error);
        }
    }

    // Datasets the page computes and supplies to a chart (figure 6). Rows sent before the chart exists wait for it,
    // and a chart embedded later starts with the latest rows, so it never draws empty first
    const supplied = new Map();

    function setData(id, name, values) {
        const rows = supplied.get(id) || {};
        rows[name] = values;
        supplied.set(id, rows);
        const view = views.get(id);
        if (!view) return Promise.resolve();
        try {
            // the first rows a chart is given can bring axis labels it had no room for: it measures them again then
            const first = !sized.has(id + "|" + name);
            sized.add(id + "|" + name);
            const changed = view.data(name, values);
            return (first ? changed.resize() : changed).runAsync();
        } catch (error) {
            console.warn(id + ": no dataset " + name, error);
            return Promise.resolve();
        }
    }
    const sized = new Set();

    // Every chart's space is reserved as soon as the page loads, so a chart that loads later, as the reader
    // scrolls or jumps past it, never pushes the rest of the page down
    function reserveSpace() {
        document.querySelectorAll(".chart-body[data-spec]").forEach(function (chart) {
            if (views.has(chart.id)) return;
            const height = heightFor(chart);
            if (height) chart.style.minHeight = height + extraFor(chart) + "px";
        });
    }

    function lazyLoad() {
        reserveSpace();
        const all = Array.from(document.querySelectorAll(".chart-body[data-spec]"));
        // a chart hidden behind the opening photographs is drawn at the first scroll, so it never delays the
        // first view
        all.filter(function (chart) { return chart.dataset.defer === "idle"; }).forEach(function (chart) {
            const go = function () {
                if (chart.dataset.started) return;
                chart.dataset.started = "1";
                embed(chart);
            };
            // the reader's first scroll starts it, well before the photographs give way to the chart;
            // a reader who does not scroll gets it a few seconds later anyway
            setTimeout(go, 6000);
            window.addEventListener("scroll", go, { once: true, passive: true });
        });
        const charts = all.filter(function (chart) { return chart.dataset.defer !== "idle"; });
        if (!("IntersectionObserver" in window)) {
            charts.forEach(embed);
            return;
        }
        const observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting || entry.target.dataset.started) return;
                observer.unobserve(entry.target);
                entry.target.dataset.started = "1";
                embed(entry.target);
            });
        }, { rootMargin: "700px 0px" });
        charts.forEach(function (chart) {
            observer.observe(chart);
        });
        // once the page is quiet, the charts the reader has not reached yet are drawn one at a time, so a page that
        // is printed or saved without being scrolled has every chart; printing starts this at once
        let started = false;
        const rest = function () {
            if (started) return;
            started = true;
            charts.reduce(function (chain, chart) {
                return chain.then(function () {
                    if (chart.dataset.started) return null;
                    observer.unobserve(chart);
                    chart.dataset.started = "1";
                    return embed(chart);
                });
            }, Promise.resolve());
        };
        const later = function () {
            setTimeout(function () {
                if ("requestIdleCallback" in window) window.requestIdleCallback(rest, { timeout: 4000 }); else rest();
            }, 9000);
        };
        // the charts are set up after the page has loaded, so the load event may already be past
        if (document.readyState === "complete") later(); else window.addEventListener("load", later);
        window.addEventListener("beforeprint", rest);
    }

    function refit() {
        document.querySelectorAll("[data-scrolly]").forEach(function (section) {
            layoutScrolly(section);
            section.dispatchEvent(new CustomEvent("relayout"));
        });
        reserveSpace();
        views.forEach(function (view, id) {
            const element = document.getElementById(id);
            const height = heightFor(element);
            element.style.minHeight = "";
            if (height && height !== view.height()) view.height(height).runAsync();
        });
    }

    // when the reader or the device switches between light and dark, every drawn chart is drawn again
    document.addEventListener("themechange", function () {
        const ids = Array.from(views.keys());
        ids.forEach(function (id) { views.get(id).finalize(); views.delete(id); });
        Promise.all(ids.map(function (id) { return embed(document.getElementById(id)); }))
            .then(function () { window.dispatchEvent(new Event("scroll")); });
    });

    function refitOnResize() {
        let timer = 0, width = window.innerWidth, height = window.innerHeight;
        window.addEventListener("resize", function () {
            // a phone's toolbar showing or hiding changes only the height, a little: nothing is refitted, so the page
            // does not shift when the reader scrolls back up
            if (window.innerWidth === width && Math.abs(window.innerHeight - height) < 120) return;
            width = window.innerWidth;
            height = window.innerHeight;
            clearTimeout(timer);
            timer = setTimeout(refit, 150);
        });
        narrow.addEventListener("change", refit);
    }

    // Controls ------------------------------------------------------------------------

    function targets(element) {
        return (element.dataset.chart || "").split(/\s+/).filter(Boolean);
    }

    function parse(value, type) {
        return type === "number" ? Number(value) : value;
    }

    function press(group, value) {
        if (!group) return;
        group.querySelectorAll("button").forEach(function (button) {
            button.setAttribute("aria-pressed", String(button.dataset.value === String(value)));
        });
    }

    function wireControls() {
        document.addEventListener("click", function (event) {
            const button = event.target.closest(".segmented button");
            if (button) {
                const group = button.closest(".segmented");
                press(group, button.dataset.value);
                targets(group).forEach(function (id) {
                    setSignal(id, group.dataset.signal, parse(button.dataset.value, group.dataset.type));
                });
                group.dispatchEvent(new CustomEvent("choice", { bubbles: true, detail: button.dataset.value }));
                return;
            }
            const save = event.target.closest("[data-save]");
            if (save) saveImage(save.dataset.save);
        });

        document.querySelectorAll("select[data-signal]").forEach(function (select) {
            select.addEventListener("change", function () {
                targets(select).forEach(function (id) {
                    setSignal(id, select.dataset.signal, parse(select.value, select.dataset.type));
                });
            });
        });
    }

    function wireJumps() {
        document.addEventListener("click", function (event) {
            const link = event.target.closest('a[href^="#"]');
            const target = link && document.getElementById(link.hash.slice(1));
            const body = target && target.querySelector(".scrolly-body");
            if (!body) return;
            const graphic = body.querySelector(".scrolly-graphic");
            const titleHeight = parseFloat(getComputedStyle(graphic).getPropertyValue("--head-h")) || 0;
            // also when the title stays in view (titleHeight 0): the browser's own jump lands below the pinned position
            if (target.classList.contains("is-static")) return;
            event.preventDefault();
            const top = body.getBoundingClientRect().top + window.scrollY + titleHeight - navHeight() - 12;
            window.scrollTo(0, Math.max(0, Math.round(top)));
            history.pushState(null, "", link.hash);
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

    // Council search and pickers, filled from councils.csv ----------------------------------

    function loadCouncils() {
        return fetch(COUNCILS)
            .then(function (response) {
                if (!response.ok) throw new Error(COUNCILS + " " + response.status);
                return response.text();
            })
            .then(function (text) {
                // D3 is already on the page for the film, so the council list does not wait for Vega
                if (window.d3) return window.d3.csvParse(text, window.d3.autoType);
                return loadVega().then(function () { return vega.read(text, { type: "csv", parse: "auto" }); });
            })
            .then(function (rows) {
                return rows
                    .filter(function (row) { return row.lad && row.name; })
                    .sort(function (a, b) { return a.name.localeCompare(b.name, "en-GB"); });
            });
    }

    function wireCouncils() {
        const list = document.getElementById("council-list");
        if (list) {
            councils.forEach(function (council) {
                const option = document.createElement("option");
                option.value = council.name;
                list.appendChild(option);
            });
        }

        const byName = new Map(councils.map(function (council) {
            return [council.name.toLowerCase(), council.lad];
        }));

        document.querySelectorAll("input[data-council-search]").forEach(function (input) {
            const apply = function () {
                const name = input.value.trim().toLowerCase();
                const code = byName.get(name);
                if (code || name === "") {
                    targets(input).forEach(function (id) {
                        setSignal(id, "council", code || "");
                    });
                    if (targets(input).some(function (id) { return MAP_CHARTS.indexOf(id) >= 0; })) setChosen(code);
                }
            };
            input.addEventListener("input", apply);
            input.addEventListener("change", apply);
        });

        document.querySelectorAll("select[data-councils]").forEach(function (select) {
            const chosen = select.dataset.default;
            councils.forEach(function (council) {
                const option = new Option(council.name, council.lad, false, council.lad === chosen);
                select.appendChild(option);
            });
            targets(select).forEach(function (id) {
                setSignal(id, select.dataset.signal, select.value);
            });
        });
    }

    // Your council: chosen by name or found from the reader's location ------------------------

    const NEIGHBOURS = "project/geo/neighbours-2025.json";
    const BOUNDARIES = "project/geo/lad-2025-map.geojson";
    const MAP_CHARTS = ["chart-1", "chart-3", "chart-3m"];
    let neighbourMap = null;
    let boundaries = null;

    // Latitude and longitude (WGS84) to British National Grid metres, following the Ordnance
    // Survey's guide: Helmert transformation to OSGB36, then the national Transverse Mercator.
    // Accurate to a few metres, far finer than council boundaries need.
    function toNationalGrid(lat, lon) {
        const rad = Math.PI / 180;
        let a = 6378137, b = 6356752.3142, e2 = 1 - (b * b) / (a * a);
        let phi = lat * rad, lambda = lon * rad;
        let nu = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
        const x1 = nu * Math.cos(phi) * Math.cos(lambda);
        const y1 = nu * Math.cos(phi) * Math.sin(lambda);
        const z1 = (1 - e2) * nu * Math.sin(phi);

        const tx = -446.448, ty = 125.157, tz = -542.060, s = 20.4894e-6;
        const rx = -0.1502 / 3600 * rad, ry = -0.2470 / 3600 * rad, rz = -0.8421 / 3600 * rad;
        const x2 = tx + (1 + s) * x1 - rz * y1 + ry * z1;
        const y2 = ty + rz * x1 + (1 + s) * y1 - rx * z1;
        const z2 = tz - ry * x1 + rx * y1 + (1 + s) * z1;

        a = 6377563.396; b = 6356256.909; e2 = 1 - (b * b) / (a * a);
        const p = Math.sqrt(x2 * x2 + y2 * y2);
        phi = Math.atan2(z2, p * (1 - e2));
        for (let i = 0; i < 10; i++) {
            nu = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
            phi = Math.atan2(z2 + e2 * nu * Math.sin(phi), p);
        }
        lambda = Math.atan2(y2, x2);

        const F0 = 0.9996012717, phi0 = 49 * rad, lambda0 = -2 * rad;
        const n = (a - b) / (a + b);
        const sin = Math.sin(phi), cos = Math.cos(phi), tan2 = Math.tan(phi) ** 2;
        nu = a * F0 / Math.sqrt(1 - e2 * sin * sin);
        const rho = a * F0 * (1 - e2) / Math.pow(1 - e2 * sin * sin, 1.5);
        const eta2 = nu / rho - 1;
        const d = phi - phi0, t = phi + phi0;
        const M = b * F0 * ((1 + n + 1.25 * n ** 2 + 1.25 * n ** 3) * d
            - (3 * n + 3 * n ** 2 + 2.625 * n ** 3) * Math.sin(d) * Math.cos(t)
            + (1.875 * n ** 2 + 1.875 * n ** 3) * Math.sin(2 * d) * Math.cos(2 * t)
            - (35 / 24) * n ** 3 * Math.sin(3 * d) * Math.cos(3 * t));
        const L = lambda - lambda0;
        const north = M - 100000 + nu / 2 * sin * cos * L ** 2
            + nu / 24 * sin * cos ** 3 * (5 - tan2 + 9 * eta2) * L ** 4
            + nu / 720 * sin * cos ** 5 * (61 - 58 * tan2 + tan2 ** 2) * L ** 6;
        const east = 400000 + nu * cos * L
            + nu / 6 * cos ** 3 * (nu / rho - tan2) * L ** 3
            + nu / 120 * cos ** 5 * (5 - 18 * tan2 + tan2 ** 2 + 14 * eta2 - 58 * tan2 * eta2) * L ** 5;
        return [east, north];
    }

    function polygonsOf(geometry) {
        return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    }

    function inRing(x, y, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [xi, yi] = ring[i], [xj, yj] = ring[j];
            if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
        }
        return inside;
    }

    // The council containing a point; failing that, the nearest within 3 km, for readers on a
    // riverbank or the coast, where generalised boundaries stop short of the water's edge
    function councilAt(x, y) {
        let nearest = null, best = 3000;
        for (const feature of boundaries.features) {
            for (const polygon of polygonsOf(feature.geometry)) {
                if (inRing(x, y, polygon[0]) && !polygon.slice(1).some(function (hole) { return inRing(x, y, hole); })) {
                    return feature.properties.lad;
                }
                for (const [px, py] of polygon[0]) {
                    const distance = Math.hypot(px - x, py - y);
                    if (distance < best) { best = distance; nearest = feature.properties.lad; }
                }
            }
        }
        return nearest;
    }

    function ordinal(n) {
        const ends = ["th", "st", "nd", "rd"], v = n % 100;
        return n + (ends[(v - 20) % 10] || ends[v] || ends[0]);
    }

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    // The council chosen on the maps, by name or by location, read out under figures 3 and 6
    let chosen = null;
    const flatState = { average: null, mode: "national" };

    function readout(kind) {
        return document.querySelector('[data-readout="' + kind + '"]');
    }

    function councilRow(code) {
        return councils.find(function (row) { return row.lad === code; });
    }

    function showMessage(text) {
        const box = readout("rate");
        if (!box) return;
        box.hidden = false;
        box.className = "council-readout is-message";
        box.textContent = text;
    }

    // Figure 3: the council's rate, its rank, and its largest neighbours
    function showRateReadout() {
        const box = readout("rate");
        if (!box) return;
        const council = chosen && councilRow(chosen);
        if (!council || !isFinite(council.rate_mix)) {
            box.hidden = true;
            return;
        }
        const ranked = councils.filter(function (row) { return isFinite(row.rate_mix); })
            .sort(function (x, y) { return y.rate_mix - x.rate_mix; });
        const rank = ranked.findIndex(function (row) { return row.lad === chosen; }) + 1;
        const fromBottom = ranked.length - rank + 1;
        const place = rank <= fromBottom
            ? (rank === 1 ? "highest" : ordinal(rank) + " highest")
            : (fromBottom === 1 ? "lowest" : ordinal(fromBottom) + " lowest");
        box.className = "council-readout";
        box.innerHTML = "";
        box.appendChild(element("b", null, council.name));
        box.appendChild(document.createTextNode(": " + formatValue(council.rate_mix, "pcts") + " of home value a year, " +
            place + " of " + ranked.length + " (England " + formatValue(summary.england.rate_mix, "pct2") + ")."));
        const nearby = ((neighbourMap && neighbourMap[chosen]) || []).map(councilRow)
            .filter(function (row) { return row && isFinite(row.rate_mix); })
            .sort(function (x, y) { return y.dwellings - x.dwellings; })
            .slice(0, 8)
            .sort(function (x, y) { return y.rate_mix - x.rate_mix; });
        if (nearby.length) {
            box.appendChild(document.createTextNode(" Next door: " + nearby.map(function (row) {
                return row.name + " " + formatValue(row.rate_mix, "pcts");
            }).join(", ") + "."));
        }
        box.hidden = false;
    }

    // Figure 6: the same council's average bill at the slider's rate; both bills before discounts
    function showFlatReadout() {
        const box = readout("flat");
        if (!box) return;
        const council = chosen && councilRow(chosen);
        if (!council || !isFinite(council.bill) || !isFinite(council.value) || !flatState.average) {
            box.hidden = true;
            return;
        }
        box.innerHTML = "";
        box.appendChild(element("b", null, council.name));
        if (flatState.mode === "local") {
            box.appendChild(document.createTextNode(": its average bill stays at " + formatValue(council.bill, "gbp") +
                "; the change runs between its own areas."));
        } else {
            const flat = flatState.average[council.lad];
            const ratio = flat / council.bill;
            const change = ratio >= 2 ? ratio.toFixed(1) + " times today’s"
                : ratio >= 1 ? formatValue(ratio - 1, "pct0") + " more"
                : formatValue(1 - ratio, "pct0") + " less";
            box.appendChild(document.createTextNode(": average bill " + formatValue(council.bill, "gbp") +
                " today, before discounts; about " + formatValue(Math.round(flat / 10) * 10, "gbp") +
                (flatState.mode === "fairer" ? " at 0.48% of value" : " with this reform") + " (" + change + ")."));
        }
        box.hidden = false;
    }

    function showReadouts() {
        showRateReadout();
        showFlatReadout();
    }

    // Choosing a council (by the search box or by location) picks it out on both maps and reads it out
    function setChosen(code) {
        chosen = code || null;
        const show = function () { showReadouts(); };
        if (!chosen || neighbourMap) {
            show();
        } else {
            fetchJSON(NEIGHBOURS).then(function (map) { neighbourMap = map; })
                .catch(function () { neighbourMap = {}; }).then(show);
        }
    }

    function chooseCouncil(code) {
        const council = councilRow(code);
        if (!council) return;
        MAP_CHARTS.forEach(function (id) { setSignal(id, "council", code); });
        const home = code && councilRow(code);
        setSignal("chart-6", "region", home ? home.region : "");
        document.querySelectorAll("input[data-council-search]").forEach(function (search) {
            if (targets(search).some(function (id) { return MAP_CHARTS.indexOf(id) >= 0; })) search.value = council.name;
        });
        setChosen(code);
    }

    function locate(button) {
        if (!("geolocation" in navigator)) {
            showMessage("This browser cannot share a location. Type your council instead.");
            return;
        }
        button.setAttribute("aria-busy", "true");
        showMessage("Finding your council…");
        const loaded = boundaries ? Promise.resolve(boundaries)
            : fetchJSON(BOUNDARIES).then(function (geo) { boundaries = geo; return geo; });
        navigator.geolocation.getCurrentPosition(function (position) {
            loaded.then(function () {
                const [east, north] = toNationalGrid(position.coords.latitude, position.coords.longitude);
                const code = councilAt(east, north);
                if (code) chooseCouncil(code);
                else showMessage("That location is outside England. Type your council instead.");
            }).catch(function () {
                showMessage("The council map could not be loaded. Type your council instead.");
            }).then(function () { button.removeAttribute("aria-busy"); });
        }, function (error) {
            button.removeAttribute("aria-busy");
            showMessage(error.code === 1 ? "Location access was declined. Type your council instead."
                : "Your location could not be found. Type your council instead.");
        }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
    }

    function wireLocate() {
        document.querySelectorAll("[data-locate]").forEach(function (button) {
            button.addEventListener("click", function () { locate(button); });
        });
    }

    // Flat-tax slider -----------------------------------------------------------------------

    // The small-area table, loaded once (the browser already holds it for the charts), for the share of homes
    // in areas that would pay less at the slider's rate
    let areaRows = null;
    function loadAreas() {
        if (!areaRows) {
            areaRows = fetch("project/data/msoa.csv")
                .then(function (response) { return response.text(); })
                .then(function (text) { return loadVega().then(function () { return vega.read(text, { type: "csv", parse: "auto" }); }); });
        }
        return areaRows;
    }

    // Figure 6: a tax on current value. theta sets how steeply bills rise with value: a home worth twice as much
    // pays 2^theta times as much. The bill raises today's total for England ("national") or for each council
    // ("local"); "fairer" is Fairer Share's 0.48% of value. Same arithmetic as the chart specs.
    const GROUPS = ["Lowest-income fifth", "Second fifth", "Middle fifth", "Fourth fifth", "Highest-income fifth"];

    function reform(rows, theta, mode) {
        let bills = 0, powers = 0;
        const councils = {};
        rows.forEach(function (row) {
            row.pv = Math.pow(row.value, theta);
            const c = councils[row.lad] || (councils[row.lad] = {
                lad: row.lad, council: row.council, region: row.region, bills: 0, powers: 0, homes: 0, total: 0, less: 0 });
            c.bills += row.dwellings * row.bill;
            c.powers += row.dwellings * row.pv;
            c.homes += row.dwellings;
            bills += row.dwellings * row.bill;
            powers += row.dwellings * row.pv;
        });
        const groups = GROUPS.map(function (name, k) {
            return { income_group: k + 1, group: name, bills: 0, flat: 0, incomes: 0, less: 0, homes: 0 };
        });
        let less = 0, homes = 0;
        rows.forEach(function (row) {
            const c = councils[row.lad];
            const bill = mode === "fairer" ? 0.0048 * row.value
                : (mode === "local" ? c.bills / c.powers : bills / powers) * row.pv;
            const pays = bill < row.bill ? row.dwellings : 0;
            homes += row.dwellings;
            less += pays;
            c.total += row.dwellings * bill;
            c.less += pays;
            const g = groups[row.income_group - 1];
            if (g && row.net_income > 0) {
                g.bills += row.dwellings * row.bill;
                g.flat += row.dwellings * bill;
                g.incomes += row.dwellings * row.net_income;
                g.less += pays;
                g.homes += row.dwellings;
            }
        });
        const average = {};
        const list = Object.keys(councils).map(function (code) {
            const c = councils[code];
            average[code] = c.total / c.homes;
            return { lad: code, council: c.council, region: c.region, share_less: c.less / c.homes, homes: c.homes,
                     bill_now: c.bills / c.homes, bill_flat: c.total / c.homes, change: c.total / c.bills - 1 };
        });
        const income = groups.filter(function (g) { return g.homes > 0 && g.incomes > 0; }).map(function (g) {
            return { income_group: g.income_group, group: g.group, today: g.bills / g.incomes, flat: g.flat / g.incomes,
                     share_less: g.less / g.homes, mean_income: g.incomes / g.homes, change: (g.flat - g.bills) / g.homes };
        });
        return { less: less / homes, average: average, councils: list, groups: income };
    }

    // Figure 3: the pair the press claim names, under the measure chosen with the switch
    function wireGapReadout() {
        const box = document.querySelector("[data-gap-readout]");
        const pair = summary.facts && summary.facts.pair;
        const group = document.querySelector('.segmented[data-signal="method"]');
        if (!box || !pair || !group) return;
        function show(method) {
            const press = method === "press";
            const gap = press ? pair.gap_press : pair.gap_mix;
            box.textContent = "";
            box.appendChild(document.createTextNode(pair.a_name + ": "));
            const strong = document.createElement("strong");
            strong.textContent = gap.toFixed(1) + " times";
            box.appendChild(strong);
            box.appendChild(document.createTextNode(" the rate in " + pair.b_name + (press ? ", by Band D ÷ price" : ", on actual bills")));
        }
        group.addEventListener("choice", function (event) {
            show(event.detail);
        });
        const pressed = group.querySelector('button[aria-pressed="true"]');
        show(pressed ? pressed.dataset.value : "mix");
    }

    function wireReform(group) {
        const charts = group.dataset.scenarios.split(/\s+/);
        const controls = group.closest(".controls");
        const input = controls.querySelector("input[type=range]");
        const output = controls.querySelector("[data-steepness]");
        const note = controls.querySelector("[data-revenue]");
        const lessNote = controls.querySelector("[data-less]");
        const marks = (summary.facts && summary.facts.fig6) || {};
        const neutral = summary.england.revenue_neutral_rate;
        const min = Number(input.min);
        const max = Number(input.max);
        const pressed = group.querySelector('button[aria-pressed="true"]');
        let mode = pressed ? pressed.dataset.value : "national";
        let ticket = 0;
        let frame = 0;
        let pinned = null;              // a mark's exact value, kept until the slider is moved by hand
        let before = null;              // the slider's position before Fairer Share fixed it at proportional

        function times(theta) {
            return Math.pow(2, theta).toFixed(2) + "×";
        }

        controls.querySelectorAll(".slider-marks button").forEach(function (mark) {
            const key = mark.dataset.theta;
            const theta = key === "today" ? marks.theta_today : key === "equal" ? marks.theta_equal : Number(key);
            if (!isFinite(theta)) {
                mark.hidden = true;
                return;
            }
            mark.style.setProperty("--at", ((theta - min) / (max - min)).toFixed(4));
            mark.title = (key === "today" ? "Today’s slope"
                : key === "equal" ? "The same share of household income in the poorest and richest fifths of areas"
                : "In proportion to value") + ": a home worth twice as much pays " + times(theta) + " as much";
            mark.addEventListener("click", function () {
                input.value = theta;
                pinned = theta;
                update();
            });
        });

        // without income data in a build, the income chart is hidden rather than left empty; the check reads the
        // small-area table, so it waits until the figure comes near
        const checkIncome = function () { loadAreas().then(function (rows) {
            const panel = document.getElementById("chart-6b");
            if (panel && rows.length && (rows[0].income_group == null || rows[0].net_income == null)) {
                panel.parentElement.hidden = true;
                panel.closest(".chart-pair").classList.add("is-single");
            }
        }); };
        if ("IntersectionObserver" in window) {
            const near = new IntersectionObserver(function (entries) {
                if (entries.some(function (entry) { return entry.isIntersecting; })) { near.disconnect(); checkIncome(); }
            }, { rootMargin: "2000px 0px" });
            near.observe(group);
        } else {
            checkIncome();
        }

        // a mark's meaning shows only when the slider sits on it, so the text does not flicker while dragging past
        function describe(theta) {
            const on = function (x) { return isFinite(x) && Math.abs(theta - x) < 0.004; };
            if (on(marks.theta_today)) return "Today’s slope, values brought up to date";
            if (on(marks.theta_equal)) return "Same share of income in poorer and richer areas";
            if (on(1)) return "In proportion to value: " + formatValue(neutral, "pct2") + " a year";
            return "Bill for a home worth twice as much";
        }

        // The readout updates at once; the charts redraw with the latest position, one redraw at a time, so a fast
        // drag never builds a queue of stale frames behind the thumb
        let busy = false;
        let again = false;

        function current() {
            const value = Number(input.value);
            return mode === "fairer" ? 1 : pinned !== null && Math.abs(pinned - value) < 0.006 ? pinned : value;
        }

        let shownShares = null, shownGroups = null, shownMode = null, morphFrame = 0;
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        function mixRow(from, to, t) {
            const out = {};
            Object.keys(to).forEach(function (key) {
                out[key] = from && typeof to[key] === "number" && typeof from[key] === "number"
                    ? from[key] + (to[key] - from[key]) * t : to[key];
            });
            return out;
        }
        // the regions' order, largest rise first in the opening view; kept through every reform and slider position
        let regionOrder = null;
        // the councils' results, summed by region: the average change in a home's bill, and the share of homes paying less
        function byRegion(shares) {
            const sums = {};
            Object.keys(shares).forEach(function (lad) {
                const row = shares[lad];
                if (!row.region || !row.homes) return;
                const r = sums[row.region] || (sums[row.region] = { region: row.region, homes: 0, change: 0, less: 0 });
                r.homes += row.homes;
                r.change += row.homes * (row.bill_flat - row.bill_now);
                r.less += row.homes * row.share_less;
            });
            return Object.keys(sums).sort().map(function (key) {
                const r = sums[key];
                const change = r.change / r.homes;
                // when each council keeps its total, each region's change is zero up to rounding: show it as zero
                return { region: r.region, change: Math.abs(change) < 0.5 ? 0 : change, less: r.less / r.homes,
                         order: regionOrder && key in regionOrder ? regionOrder[key] : 0 };
            });
        }

        // one scale for every reform and every slider position, so switching never rescales the bars
        let scaled = false;
        function fixScale(rows) {
            if (scaled) return;
            scaled = true;
            const opening = {};
            reform(rows, 1, "national").councils.forEach(function (row) { opening[row.lad] = row; });
            regionOrder = {};
            byRegion(opening).sort(function (x, y) { return y.change - x.change; })
                .forEach(function (r, i) { regionOrder[r.region] = i; });
            let low = 0, high = 0;
            ["national", "fairer", "local"].forEach(function (option) {
                for (let i = 0; i <= 5; i++) {
                    const result = reform(rows, min + (max - min) * i / 5, option);
                    const shares = {};
                    result.councils.forEach(function (row) { shares[row.lad] = row; });
                    byRegion(shares).forEach(function (r) {
                        low = Math.min(low, r.change);
                        high = Math.max(high, r.change);
                    });
                }
            });
            const step = 250;
            setSignal("chart-6", "xmin", Math.floor(low * 1.08 / step) * step, false);
            setSignal("chart-6", "xmax", Math.ceil(high * 1.2 / step) * step, false);
        }
        function show(shares, groups) {
            return Promise.all(charts.map(function (id) {
                return id === "chart-6b" ? setData(id, "groups", groups) : setData(id, "regions", byRegion(shares));
            }));
        }

        function redraw() {
            if (busy) {
                again = true;
                return;
            }
            busy = true;
            const theta = current();
            const mine = ++ticket;
            loadAreas().then(function (rows) {
                fixScale(rows);
                const result = reform(rows, theta, mode);
                if (mine === ticket || !again) {
                    lessNote.textContent = "Homes in areas paying less: " + formatValue(result.less, "pct0");
                    flatState.average = result.average;
                    flatState.mode = mode;
                    showFlatReadout();
                }
                const shares = {};
                result.councils.forEach(function (row) { shares[row.lad] = row; });
                // a change of reform (not of the slider) morphs the map's colours and the income chart's dots over
                // half a second, rather than switching at once
                const morph = !still && shownShares && shownMode !== null && shownMode !== mode;
                const fromShares = shownShares, fromGroups = shownGroups;
                shownShares = shares; shownGroups = result.groups; shownMode = mode;
                if (!morph) return show(shares, result.groups);
                cancelAnimationFrame(morphFrame);
                const begin = performance.now(), duration = 500;
                return new Promise(function (resolve) {
                    (function step(now) {
                        const t = Math.min(1, (now - begin) / duration);
                        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
                        const mixed = {};
                        Object.keys(shares).forEach(function (lad) { mixed[lad] = mixRow(fromShares[lad], shares[lad], e); });
                        show(mixed, result.groups.map(function (g, i) { return mixRow(fromGroups && fromGroups[i], g, e); }));
                        if (t < 1) morphFrame = requestAnimationFrame(step); else resolve();
                    })(begin);
                });
            }).catch(function (error) {
                console.error("figure 6", error);
            }).then(function () {
                busy = false;
                if (again) {
                    again = false;
                    redraw();
                }
            });
        }

        function update() {
            const fairer = mode === "fairer";
            if (fairer) input.value = 1;          // Fairer Share's proposal is in proportion to value
            input.disabled = fairer;
            const theta = current();
            input.style.setProperty("--f", ((theta - min) / (max - min)).toFixed(4));
            output.textContent = fairer ? formatValue(0.0048, "pct2") : times(theta);
            note.textContent = fairer ? "Raises " + formatValue(0.0048 / neutral, "pct0") + " of today’s bills"
                : mode === "local" ? "Each council raises its current total" : describe(theta);
            redraw();
        }

        // The slider moves in steps of 0.01, but the marks (today's slope, equal share) fall between steps. A drag or
        // key press that lands within half a step of a mark takes the mark's exact value, so the readout and the charts
        // show the same numbers as the text, as a click on the mark does.
        input.addEventListener("input", function () {
            const value = Number(input.value);
            const half = (Number(input.step) || 0.01) / 2 + 1e-9;
            const near = [marks.theta_today, marks.theta_equal, 1].filter(function (x) {
                return isFinite(x) && Math.abs(value - x) <= half;
            });
            pinned = near.length ? near[0] : null;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(update);
        });
        group.addEventListener("choice", function (event) {
            const leaving = mode === "fairer" && event.detail !== "fairer";
            if (event.detail === "fairer" && mode !== "fairer") {
                before = pinned !== null ? pinned : Number(input.value);
            }
            mode = event.detail;
            if (leaving && before !== null) {
                input.value = before;
                pinned = before;
                before = null;
            }
            update();
        });
        // a chart that finishes drawing after the reform was computed is given it again: a reader who jumps straight
        // to figure 6 would otherwise see an empty income chart
        document.addEventListener("chart:ready", function (event) {
            if (event.detail && (event.detail.id === "chart-6" || event.detail.id === "chart-6b")) update();
        });
        // the first reform reads the small-area table, so it is drawn when the figure comes near
        if ("IntersectionObserver" in window) {
            const soon = new IntersectionObserver(function (entries) {
                if (entries.some(function (entry) { return entry.isIntersecting; })) { soon.disconnect(); update(); }
            }, { rootMargin: "2000px 0px" });
            soon.observe(group);
        } else {
            update();
        }
    }

    // Scroll-driven steps -----------------------------------------------------------------

    // Where a note switches the chart: mid-window beside the chart; on phones, in the strip
    // left visible below the pinned chart, so a note is never read out of sight
    function stepBand(section) {
        const height = window.innerHeight;
        if (!narrow.matches || section.classList.contains("is-static")) {
            return "-50% 0px -40% 0px";
        }
        const pinned = section.querySelector(".scrolly-graphic").getBoundingClientRect();
        const below = Math.min(height - 40, navFor(section) + 12 + pinned.height - outerHeight(section.querySelector(".chart-head")));
        const top = Math.round(below + 0.2 * (height - below));
        const bottom = Math.round(below + 0.6 * (height - below));
        section.dataset.band = top + " " + bottom;
        return -top + "px 0px " + -(height - bottom) + "px 0px";
    }

    function wireScrolly(section) {
        const id = section.dataset.scrolly;
        const steps = Array.from(section.querySelectorAll(".step"));
        const group = section.querySelector('.segmented[data-signal="step"]');

        function activate(step) {
            steps.forEach(function (other) {
                other.classList.toggle("is-active", other === step);
            });
            setSignal(id, "step", Number(step.dataset.step));
            press(group, step.dataset.step);
        }

        let observer = null;
        function observe() {
            if (observer) observer.disconnect();
            delete section.dataset.band;
            // watch the cards, not their tall slots: neighbouring slots overlap the band at the same time
            observer = new IntersectionObserver(function (entries) {
                entries.forEach(function (entry) {
                    if (entry.isIntersecting) activate(entry.target.closest(".step"));
                });
            }, { rootMargin: stepBand(section) });
            steps.forEach(function (step) {
                observer.observe(step.firstElementChild || step);
            });
        }

        layoutScrolly(section);
        if (!steps.length || !("IntersectionObserver" in window)) return;
        activate(steps[0]);
        observe();
        section.addEventListener("relayout", observe);
    }

    // Reading progress and current section -------------------------------------------------

    // In-page jumps land on what was asked for. Each section is a grid, so the top margin of its first heading or
    // claim stays inside its box: the browser's own jump would line up that empty space under the bar, with the end
    // of the section before showing above it. Each target's scroll margin cancels the space, for the contents bar,
    // links in the text, a link opened from elsewhere and the back button alike.
    function alignJumpTargets() {
        const ids = new Set(Array.from(document.querySelectorAll('a[href^="#"]')).map(function (link) {
            return decodeURIComponent(link.hash.slice(1));
        }).filter(Boolean));
        const targets = Array.from(ids).map(function (id) {
            return document.getElementById(id);
        }).filter(function (target) {
            // a figure starts with its own top rule, so it lands right already
            return target && target.tagName !== "FIGURE" && target.firstElementChild;
        });
        if (!targets.length) return;
        function update() {
            targets.forEach(function (target) {
                const inner = target.firstElementChild.getBoundingClientRect().top - target.getBoundingClientRect().top;
                target.style.scrollMarginTop = inner > 1 ? -Math.round(inner) + "px" : "";
            });
        }
        update();
        let timer = 0;
        window.addEventListener("resize", function () {
            clearTimeout(timer);
            timer = setTimeout(update, 150);
        });
        // a page opened at one of these targets lands again once the margins are set, unless the reader has scrolled
        const opened = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
        if (opened && targets.indexOf(opened) >= 0) {
            const startY = window.scrollY;
            window.addEventListener("load", function () {
                update();
                if (Math.abs(window.scrollY - startY) < 2) opened.scrollIntoView({ block: "start" });
            }, { once: true });
        }
    }

    function trackProgress() {
        const bar = document.querySelector(".progress");
        if (!bar) return;
        let frame = 0;
        const update = function () {
            const height = document.documentElement.scrollHeight - window.innerHeight;
            bar.style.setProperty("--progress", height > 0 ? Math.min(1, window.scrollY / height).toFixed(4) : 0);
            frame = 0;
        };
        window.addEventListener("scroll", function () {
            if (!frame) frame = requestAnimationFrame(update);
        }, { passive: true });
        update();
    }

    // Bring the current link into view inside the bar, which scrolls sideways on phones.
    // Only the bar is scrolled: asking the browser to reveal the link would, in Firefox,
    // also scroll the page back to where the pinned bar started.
    function centreInBar(link) {
        const list = link.closest("ol");
        if (!list || list.scrollWidth <= list.clientWidth) return;
        const bar = list.getBoundingClientRect();
        const box = link.getBoundingClientRect();
        const left = list.scrollLeft + box.left - bar.left - (bar.width - box.width) / 2;
        list.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
    }

    function trackSections() {
        const links = Array.from(document.querySelectorAll(".contents a[href^='#']"));
        const sections = links.map(function (link) {
            return document.getElementById(link.hash.slice(1));
        }).filter(Boolean);
        if (!sections.length || !("IntersectionObserver" in window)) return;
        const observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                links.forEach(function (link) {
                    const current = link.hash === "#" + entry.target.id;
                    if (current) {
                        link.setAttribute("aria-current", "true");
                        centreInBar(link);
                    } else {
                        link.removeAttribute("aria-current");
                    }
                });
            });
        }, { rootMargin: "-8% 0px -80% 0px" });
        sections.forEach(function (section) {
            observer.observe(section);
        });
    }

    // Start ------------------------------------------------------------------------------

    // Tooltips on touch screens: a tap shows one like a mouse hover, but lifting the finger sends no
    // "pointer left" event, so the tooltip would stay. It is hidden on scroll, on a tap outside a chart,
    // on a tap on a chart's empty space (above), and with Escape. A mouse keeps its usual behaviour.
    function hideTooltips() {
        document.querySelectorAll("#vg-tooltip-element.visible, .vg-tooltip.visible").forEach(function (tip) {
            tip.classList.remove("visible");
        });
    }

    function wireTooltipDismissal() {
        let pending = false;
        window.addEventListener("scroll", function () {
            if (pending) return;
            pending = true;
            requestAnimationFrame(function () {
                pending = false;
                hideTooltips();
            });
        }, { passive: true });
        document.addEventListener("pointerdown", function (event) {
            if (event.pointerType !== "mouse" && !event.target.closest(".chart-body")) hideTooltips();
        }, { passive: true });
        document.addEventListener("keydown", function (event) {
            if (event.key === "Escape") hideTooltips();
        });
    }

    // charts measure their labels when drawn, so they wait for the page fonts
    function fontsReady() {
        if (!document.fonts || !document.fonts.load) return Promise.resolve();
        return Promise.all([
            document.fonts.load("400 12px \"Fira Sans\""),
            document.fonts.load("600 12px \"Fira Sans\"")
        ]).catch(function () {});
    }

    function init() {
        // the chart library loads as the first Vega chart comes within a few screens, not during the film's opening
        const firstChart = document.querySelector(".chart-body[data-spec]");
        if (firstChart && "IntersectionObserver" in window) {
            const near = new IntersectionObserver(function (entries) {
                if (entries.some(function (entry) { return entry.isIntersecting; })) { near.disconnect(); loadVega(); }
            }, { rootMargin: "3000px 0px" });
            near.observe(firstChart);
        } else {
            window.addEventListener("load", function () { setTimeout(loadVega, 600); });
        }
        trackProgress();
        trackSections();
        wireControls();
        wireJumps();
        alignJumpTargets();
        wireTooltipDismissal();
        refitOnResize();

        Promise.all([
            fetchJSON(THEME).catch(function () { return {}; }),
            fetchJSON(SUMMARY).catch(function () { return null; })
        ]).then(function (loaded) {
            theme = loaded[0];
            summary = loaded[1];
            if (!summary) {
                document.querySelectorAll(".chart-body[data-spec]").forEach(function (element) {
                    showStatus(element, "Data not built yet. Run the “Update project data” workflow on GitHub.");
                });
                return;
            }
            fillStats();
            document.dispatchEvent(new CustomEvent("summary:ready"));
            // figure 2's reading along the median: how much more an area worth twice as much pays
            // the charts' own annotations, written from the data
            const facts = summary.facts || {};
            const places = facts.places;
            const pct = function (x) { return Math.round(100 * x) + "%"; };
            if (places && isFinite(places.more_all)) {
                // on phones the label takes two lines, so it stays inside the chart
                setSignal("chart-1", "slope", narrow.matches
                    ? ["Twice the value,", "a bill " + pct(places.more_all) + " higher"]
                    : "Twice the value, a bill " + pct(places.more_all) + " higher");
                setSignal("chart-1", "foldNote", [
                    "Twice the value, within a council: +" + pct(places.more_within),
                    "Twice the value, between councils: +" + pct(places.more_between),
                    "Variation lying between councils: " + pct(places.share_between),
                    "Band D: Burnley " + formatValue(places.a_band_d, "gbp") + ", Westminster " + formatValue(places.b_band_d, "gbp")
                ]);
            }
            // the statutory band ladder (Local Government Finance Act 1992, s.5): Band H pays 18/6 of Band A; its
            // lowest 1991 value, £320,001, is eight times Band A's highest, £40,000
            setSignal("chart-1", "bandNote", ["Band H bill ÷ Band A bill: 3×", "1991 values, lowest Band H ÷ highest Band A: 8×"]);
            const f4 = facts.fig4;
            if (f4 && isFinite(f4.sales_2m)) {
                setSignal("chart-4a", "note", [
                    "£2m+ sales since " + formatValue(summary.sales_window[0], "month") + ": " + formatValue(f4.sales_2m, "int"),
                    formatValue(f4.share_of_sales, "pct1") + " of all sales; " + pct(f4.london_share) + " in London",
                    f4.top_name + ": " + pct(f4.top_share)
                ]);
            }
            // live numbers can change a headline's length, so the pinned figure is laid out again
            refit();
            document.querySelectorAll("[data-scrolly]").forEach(wireScrolly);
            return loadCouncils()
                .then(function (rows) {
                    councils = rows;
                    wireCouncils();
                    wireLocate();
                    // the two homes: what each council's average home would pay at one rate for all of England
                    const neutral = summary.england && summary.england.revenue_neutral_rate;
                    document.querySelectorAll("[data-flat-bill]").forEach(function (cell) {
                        const row = councilRow(cell.dataset.flatBill);
                        if (row && neutral) cell.textContent = formatValue(row.value * neutral, "gbp");
                    });
                })
                .catch(function (error) {
                    console.error(error);
                })
                .then(function () {
                    document.querySelectorAll("[data-scenarios]").forEach(wireReform);
                    wireGapReadout();
                    return fontsReady().then(lazyLoad);
                });
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
