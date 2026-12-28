/* Portfolio page: loads the coding-challenge charts the way project/js/project.js loads the project's charts
   (same theme, number formats, tooltips and loading states), and wires the page's small extras */

(function () {
    "use strict";

    const THEME = "project/charts/theme.json";
    const narrow = window.matchMedia("(max-width: 40rem)");

    // Same locale as the project: £ for currency formats ("$,.0f"), British month names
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

    // read by project/js/scenes.js, which draws CC2's first chart as the reader scrolls
    window.ProjectCharts = {
        views: views,
        setSignal: function (id, name, value) {
            const view = views.get(id);
            return view ? view.signal(name, value).runAsync() : Promise.resolve();
        },
        summary: function () { return null; }
    };
    let theme = {};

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

    // CC5's chart asks the World Bank's API each time the page opens. If the API does not answer within 8 seconds,
    // the chart shows the saved copy of its answer that each data update refreshes, and says so under the chart.
    function withFallback(element, spec) {
        const live = spec.data && spec.data.url;
        if (!live || !element.dataset.fallback) return Promise.resolve(spec);
        const asked = new Promise(function (resolve, reject) {
            const timer = setTimeout(function () { reject(new Error("no answer in 8 seconds")); }, 8000);
            fetch(live).then(function (response) {
                clearTimeout(timer);
                if (!response.ok) throw new Error(response.status);
                return response.json();
            }).then(resolve, reject);
        });
        return asked.then(function (answer) {
            if (!Array.isArray(answer) || !Array.isArray(answer[1]) || !answer[1].length) throw new Error("empty answer");
            return answer;
        }).catch(function () {
            return fetchJSON(element.dataset.fallback).then(function (copy) {
                if (!copy || !Array.isArray(copy.answer)) throw new Error("no saved copy yet");
                const foot = element.closest("figure") && element.closest("figure").querySelector(".chart-foot");
                if (foot) {
                    const note = document.createElement("p");
                    note.className = "chart-status-note";
                    note.textContent = "The World Bank’s API did not answer, so the chart shows the saved copy of its answer from " + longDate(copy.taken) + ".";
                    foot.insertBefore(note, foot.firstChild);
                }
                return copy.answer;
            });
        }).then(function (answer) {
            spec.data = { values: answer[1] };          // the rows the live call's format picks out ("[1]")
            return spec;
        }).catch(function () {
            return spec;                                // neither answered: the chart asks the API itself, as before
        });
    }

    function fetchJSON(url) {
        return fetch(url).then(function (response) {
            if (!response.ok) throw new Error(url + " " + response.status);
            return response.json();
        });
    }

    // a GET, not a HEAD: the headless browser of GitHub's page check reports HEAD requests as failed, which
    // turned every run red from 25 December 2026; the browser keeps the file, so the chart does not fetch it twice
    function exists(url) {
        return fetch(url).then(function (r) { return r.ok; }).catch(function () { return false; });
    }

    // CC1: the two found charts (Economics Observatory; Richard Davies): display fixes, and one value corrected ------

    const FIXES = {
        // Title in the page; full width; Canada at the 0.19 Corak (2013) publishes, where the source, traced from his
        // figure, has 0.25 (the fitted line follows); "→" for the arrow emoji in the axis titles; a hover card per country
        gatsby: function (s) {
            const out = Object.assign({}, s);
            delete out.title;
            // the file names Vega-Lite 4.17; the page draws it with Vega-Lite 5, as it does every chart, so it says so
            // and the browser shows no version notice
            out.$schema = "https://vega.github.io/schema/vega-lite/v5.json";
            out.width = "container";
            out.transform = [
                { calculate: "toNumber(datum.inequality)", as: "inequality" },
                { calculate: "datum.country == 'Canada' ? 0.19 : toNumber(datum.elasticity)", as: "elasticity" }
            ].concat(s.transform || []);
            out.layer = s.layer.map(function (l) {
                const type = typeof l.mark === "string" ? l.mark : l.mark && l.mark.type;
                if (type !== "circle") return l;
                return Object.assign({}, l, {
                    transform: (l.transform || []).concat([{ calculate: "{'title': datum.country, 'Income inequality (Gini)': format(datum.inequality, '.0f'),"
                        + " 'Earnings elasticity': format(datum.elasticity, '.2f')}", as: "card" }]),
                    encoding: Object.assign({}, l.encoding, { tooltip: { field: "card", type: "nominal" } })
                });
            });
            // on a phone the axis titles, each set in one line, are wider than the chart: two lines each, same words
            if (narrow.matches) {
                out.layer = out.layer.map(function (l) {
                    const y = l.encoding && l.encoding.y;
                    const title = y && y.axis && y.axis.title;
                    if (typeof title !== "string" || title.indexOf(" (") < 0) return l;
                    const split = function (t) { const cut = t.indexOf(" ("); return [t.slice(0, cut), t.slice(cut + 1)]; };
                    const enc = Object.assign({}, l.encoding, { y: Object.assign({}, y, { axis: Object.assign({}, y.axis, { title: split(title) }) }) });
                    const x = l.encoding.x;
                    if (x && x.axis && typeof x.axis.title === "string" && x.axis.title.indexOf(" (") > 0) {
                        enc.x = Object.assign({}, x, { axis: Object.assign({}, x.axis, { title: split(x.axis.title), titleBaseline: "bottom", titleY: -5 }) });
                    }
                    return Object.assign({}, l, { encoding: enc });
                });
            }
            return JSON.parse(JSON.stringify(out).replace(/\u27a1\ufe0f?/g, "\u2192"));
        },
        // Full width, title in the page. Each series' colour comes from the data (percentiles as an ordered blue
        // ramp, the median in red, other views in the page's categorical colours), so the legend lists only the
        // series on screen. Hover cards from the nearest point; dollars written out (the page's currency is £).
        incomes: function (s) {
            delete s.title;
            s.width = "container";
            const L = s.layer[0];
            const names = ["20th", "40th", "60th", "80th", "95th", "Median",
                "All Races", "White, Not Hispanic", "Black", "Asian", "Hispanic (any race)",
                "United States", "Northeast", "Midwest", "South", "West"];
            const colours = ["#a3bbdc", "#7f9fcd", "#5279b5", "#2f5a99", "#173c72", "#c4532d",
                "#16191d", "#1f4e8c", "#c4532d", "#b7a57a", "#5e8c6a",
                "#16191d", "#1f4e8c", "#7f8fa6", "#c4532d", "#b7a57a"];
            const list = function (a) { return "[" + a.map(function (v) { return "'" + v + "'"; }).join(", ") + "]"; };
            L.transform = (L.transform || []).concat([
                { calculate: list(colours) + "[indexof(" + list(names) + ", datum.Series)]", as: "hex" },
                { calculate: "{'title': datum.Series + ', ' + timeFormat(datum.Year, '%Y'), 'Household income': '$' + format(datum.Income, ',.0f')}", as: "card" }
            ]);
            L.encoding.y = Object.assign({}, L.encoding.y, { axis: { title: null } });
            // colours read from the data: the legend's order and the colours both follow the series names (A to Z),
            // so each series keeps its colour in every view
            L.encoding.color = { field: "Series", type: "nominal", title: null, scale: { range: { field: "hex" } } };
            // on phones the six series' legend wraps into two rows, so the last name ("Median") is not cut off
            if (window.matchMedia("(max-width: 40rem)").matches) L.encoding.color.legend = { orient: "top", columns: 3 };
            L.encoding.tooltip = { field: "card", type: "nominal" };
            L.mark = { type: "line", strokeWidth: 2 };
            // the dots on the lines as their own layer, sharing the line's colour scale (one colour range, no conflict)
            s.layer.push({
                transform: L.transform,
                mark: { type: "point", filled: true, size: 22, opacity: 1 },
                encoding: { x: L.encoding.x, y: L.encoding.y, color: { field: "Series", type: "nominal" } }
            });
            s.layer.push({
                transform: L.transform,
                params: [{ name: "hp", select: { type: "point", nearest: true, on: "pointerover", clear: "pointerout" } }],
                mark: { type: "point", filled: true, size: 70, color: "#16191d" },
                encoding: { x: L.encoding.x, y: L.encoding.y, tooltip: L.encoding.tooltip,
                            opacity: { condition: { param: "hp", empty: false, value: 0.9 }, value: 0 } }
            });
            return s;
        }
    };

    // Phones: legends and labels that would crowd a narrow chart (each chart says which, in usermeta) ----------

    function setPath(spec, path, value) {
        const keys = path.split(".");
        let o = spec;
        keys.slice(0, -1).forEach(function (k) { o = o[k] = o[k] || {}; });
        o[keys[keys.length - 1]] = value;
    }

    function compact(spec) {
        const meta = spec.usermeta || {};
        if (meta.compactLegend) (function walk(o) {
            if (!o || typeof o !== "object") return;
            if (o.legend && typeof o.legend === "object") Object.assign(o.legend, meta.compactLegend);
            Object.values(o).forEach(walk);
        })([spec.encoding, spec.layer]);
        (meta.compactSet || []).forEach(function (entry) { setPath(spec, entry[0], entry[1]); });
        if (meta.compactDropLayers && spec.layer) {
            spec.layer = spec.layer.filter(function (_, i) { return !meta.compactDropLayers.includes(i); });
        }
        return spec;
    }

    // Multi-panel charts (CC4, improved): the panels share the width available; on narrow screens they stack
    function layoutConcat(spec, width) {
        const L = spec.usermeta && spec.usermeta.concatLayout;
        if (!L || !spec.hconcat) return spec;
        if (width < L.stackBelow) {
            spec.vconcat = spec.hconcat;
            delete spec.hconcat;
            // stacked panels keep their relative widths when the chart asks for it, so a shared scale stays shared
            spec.vconcat.forEach(function (panel, i) {
                panel.width = L.stackShares ? Math.floor((width - L.labelRoom) * L.stackShares[i]) : Math.max(200, width - L.labelRoom);
            });
            (L.stackSet || []).forEach(function (entry) { setPath(spec, entry[0], entry[1]); });
        } else {
            const room = width - L.labelRoom - L.gap * (spec.hconcat.length - 1);
            spec.hconcat.forEach(function (panel, i) { panel.width = Math.floor(room * L.shares[i]); });
        }
        return spec;
    }

    // Charts -----------------------------------------------------------------------------------------------------

    function baseHeight(element) {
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

    // CC9b: the chart head names the indicator chosen in the menu
    function followIndicator(element, view, spec) {
        const meta = spec.usermeta || {};
        const figure = element.closest("figure");
        const title = figure && figure.querySelector(".chart-title");
        const subtitle = figure && figure.querySelector(".chart-subtitle");
        function update(value) {
            if (title && meta.titles && meta.titles[value]) title.textContent = meta.titles[value];
            if (subtitle && meta.units && meta.units[value]) subtitle.textContent = meta.units[value] + "; choose an indicator and an authority";
        }
        update(view.signal("indicator"));
        view.addSignalListener("indicator", function (name, value) { update(value); });
    }

    function embed(element) {
        const needs = element.dataset.needs;
        return (needs ? exists(needs) : Promise.resolve(true)).then(function (ready) {
            if (!ready) {
                console.info(element.id + ": waiting for " + needs);      // the placeholder stays
                return;
            }
            const height = baseHeight(element);
            if (height) element.style.minHeight = height + "px";
            showStatus(element, "Loading chart…");
            return Promise.all([fetchJSON(element.dataset.spec), loadVega()])
                .then(function (loaded) {
                    const spec = loaded[0];
                    const fix = FIXES[element.dataset.fix];
                    return fix ? fix(spec) : spec;
                })
                .then(function (spec) { return withFallback(element, spec); })
                .then(function (spec) {
                    const single = !spec.hconcat && !spec.vconcat && !spec.concat;
                    // a box marked data-height-placeholder only reserves space while loading: its chart keeps the height
                    // its own file sets (CC3's charts: rows a fixed distance apart)
                    if (height && single && !element.hasAttribute("data-height-placeholder") &&
                        (typeof spec.height === "number" || spec.height === undefined)) spec.height = height;
                    const below = spec.usermeta && spec.usermeta.compactBelow;
                    if (narrow.matches || (below && element.clientWidth < below)) spec = compact(spec);
                    spec = layoutConcat(spec, element.clientWidth);
                    // dark mode: the same spec and theme with their colours moved to the dark ground (js/chart-theme.js)
                    // a replica keeps the colours of the chart it copies (data-fixed-colours), so it can be compared
                    const dark = !!window.chartTheme && window.chartTheme.dark() && !element.hasAttribute("data-fixed-colours");
                    // Vega gives the box its own role and name (from the spec): keep the page's description aside
                    if (!element.dataset.a11yStashed) {
                        element.dataset.a11yStashed = "1";
                        element.dataset.a11yRole = element.getAttribute("role") || "";
                        element.dataset.a11yLabel = element.getAttribute("aria-label") || "";
                    }
                    return vegaEmbed(element, dark ? window.chartTheme.spec(spec) : spec, {
                        renderer: element.dataset.renderer || "svg",
                        actions: false,
                        config: dark ? window.chartTheme.config(theme) : theme,
                        formatLocale: numberLocale,
                        timeFormatLocale: timeLocale,
                        tooltip: { theme: "custom" }
                    }).then(function (result) {
                        element.style.minHeight = "";
                        // the chart's box is an image with its own description (role="img", aria-label); the drawing
                        // inside it is hidden from screen readers, which would otherwise meet unlabelled marks
                        const drawing = element.querySelector("svg");
                        if (drawing) drawing.setAttribute("aria-hidden", "true");
                        // and put the page's description back; a chart with its own controls inside (a menu, a slider)
                        // keeps Vega's interactive role, so the controls stay usable
                        if (element.dataset.a11yLabel) element.setAttribute("aria-label", element.dataset.a11yLabel);
                        else element.removeAttribute("aria-label");
                        if (!element.querySelector("input, select, button, a[href]")) {
                            if (element.dataset.a11yRole) element.setAttribute("role", element.dataset.a11yRole);
                            element.removeAttribute("aria-roledescription");
                        }
                        views.set(element.id, result.view);
                        document.dispatchEvent(new CustomEvent("chart:ready", { detail: { id: element.id } }));
                        // a tap on a chart's empty space hides an open tooltip
                        result.view.addEventListener("touchstart", function (event, item) {
                            if (!item || item.tooltip == null) hideTooltips();
                        });
                        if (spec.usermeta && spec.usermeta.titles) followIndicator(element, result.view, spec);
                    });
                })
                .catch(function (error) {
                    showStatus(element, "This chart could not be drawn.");
                    console.error(element.id, error);
                });
        });
    }

    function lazyLoad() {
        const charts = Array.from(document.querySelectorAll(".chart-body[data-spec]"));
        if (typeof IntersectionObserver !== "function") {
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
        }, { rootMargin: "600px 0px" });
        charts.forEach(function (chart) { observer.observe(chart); });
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

    // CC4: the screenshot of the original chart appears once img/cc4_original.png exists
    function showImages() {
        document.querySelectorAll("[data-image]").forEach(function (slot) {
            exists(slot.dataset.image).then(function (ok) {
                if (!ok) return;
                const img = document.createElement("img");
                img.src = slot.dataset.image;
                img.alt = slot.dataset.alt || "";
                img.style.cssText = "display:block;width:100%;height:auto";
                slot.replaceWith(img);
            });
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

    // Page: reading progress, the section in view, tooltips on touch screens -----------------------------------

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

    // 2026-12-24 → 24 December 2026
    function longDate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
        const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
            "October", "November", "December"];
        return m ? Number(m[3]) + " " + months[Number(m[2]) - 1] + " " + m[1] : iso;
    }

    function trackProgress() {
        const bar = document.querySelector(".progress");
        if (!bar) return;
        let pending = false;
        function update() {
            pending = false;
            const max = document.documentElement.scrollHeight - window.innerHeight;
            bar.style.setProperty("--progress", max > 0 ? Math.min(1, window.scrollY / max) : 0);
        }
        window.addEventListener("scroll", function () {
            if (pending) return;
            pending = true;
            requestAnimationFrame(update);
        }, { passive: true });
        update();
    }

    function trackSections() {
        const links = Array.from(document.querySelectorAll(".contents a[href^='#']"));
        if (!links.length || typeof IntersectionObserver !== "function") return;
        const byId = new Map(links.map(function (a) { return [a.hash.slice(1), a]; }));
        const observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                links.forEach(function (a) { a.removeAttribute("aria-current"); });
                const link = byId.get(entry.target.id);
                if (link) link.setAttribute("aria-current", "true");
            });
        }, { rootMargin: "-8% 0px -80% 0px" });
        byId.forEach(function (_, id) {
            const section = document.getElementById(id);
            if (section) observer.observe(section);
        });
    }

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

    function wireSaveButtons() {
        document.addEventListener("click", function (event) {
            const button = event.target.closest("[data-save]");
            if (button) saveImage(button.dataset.save);
        });
    }

    // For the author, in the browser console: text still to write, and the brief's word limits
    function checkText() {
        const drafts = document.querySelectorAll(".draft");
        if (drafts.length) console.warn(drafts.length + " passages still marked as draft:",
            Array.from(drafts).map(function (d) { return d.textContent.trim(); }).join(" "));
        document.querySelectorAll("[data-maxwords]").forEach(function (el) {
            const words = el.textContent.trim().split(/\s+/).filter(Boolean).length;
            if (words > Number(el.dataset.maxwords)) console.warn(words + " words (limit " + el.dataset.maxwords + "):", el.textContent.trim());
        });
    }

    // when the reader or the device switches between light and dark, every drawn chart is drawn again
    function redraw() {
        const ids = Array.from(views.keys());
        ids.forEach(function (id) { views.get(id).finalize(); views.delete(id); });
        ids.forEach(function (id) { embed(document.getElementById(id)); });
    }

    // Each chart's notes (its key and method) fold under a "Notes" link at the end of its row of links; without the
    // script, and in print, they stay open
    function foldNotes() {
        document.querySelectorAll(".chart-foot > .chart-notes").forEach(function (notes) {
            const row = notes.parentElement.querySelector(".chart-actions");
            if (!row || !notes.id) return;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "notes-toggle";
            button.textContent = "Notes";
            button.setAttribute("aria-expanded", "false");
            button.setAttribute("aria-controls", notes.id);
            button.addEventListener("click", function () {
                const open = button.getAttribute("aria-expanded") === "true";
                button.setAttribute("aria-expanded", open ? "false" : "true");
                notes.hidden = open;
            });
            notes.hidden = true;
            row.appendChild(button);
        });
    }

    function init() {
        document.addEventListener("themechange", redraw);
        window.addEventListener("load", function () {
            if ("requestIdleCallback" in window) window.requestIdleCallback(loadVega, { timeout: 1500 });
            else setTimeout(loadVega, 600);
        });
        trackProgress();
        trackSections();
        alignJumpTargets();
        wireTooltipDismissal();
        wireSaveButtons();
        foldNotes();
        showImages();
        checkText();
        fetchJSON(THEME).catch(function () { return {}; }).then(function (loaded) {
            theme = loaded;
            // charts measure their labels when drawn, so they wait for the page fonts
            const fonts = document.fonts && document.fonts.load
                ? Promise.all([document.fonts.load("400 12px \"Fira Sans\""), document.fonts.load("600 12px \"Fira Sans\"")]).catch(function () {})
                : Promise.resolve();
            return fonts.then(lazyLoad);
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
