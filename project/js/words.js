/* Word counts, shown only when the address ends in ?words. Each element marked data-cap is counted against
   its cap. The 800-word line counts all written text: the four sections, the standfirst and any other prose beside
   the charts (claims, verdicts, steps, notes). A chart's own title, subtitle and key are part of the chart and are
   tallied apart: the syllabus allows 200 words for each of the four sections, so the 800 cannot include them. */
(function () {
    "use strict";

    if (!/[?&]words(=|&|$)/.test(window.location.search)) return;

    function count(text) {
        return text.replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter(function (word) {
            return /[A-Za-z0-9]/.test(word);
        }).length;
    }

    function textOf(elements) {
        return elements.map(function (element) {
            return element.textContent;
        }).join(" ");
    }

    function prose(root) {
        return Array.from(root.querySelectorAll("p, li")).filter(function (element) {
            return !element.closest("table, pre, figure, .claim, details, .facts, .word-count");
        });
    }

    function build() {
        const main = document.querySelector("main") || document.body;
        const rows = [];
        let capped = 0;
        main.querySelectorAll("[data-cap], [data-maxwords]").forEach(function (element) {
            const words = count(textOf(prose(element).length ? prose(element) : [element]));
            const cap = Number(element.dataset.cap || element.dataset.maxwords);
            capped += words;
            const section = element.closest("section[id]");
            rows.push([element.dataset.capLabel || (section ? section.id.toUpperCase() + " " : "") + (element.className || "text").split(" ")[0], words, cap]);
        });
        // chart text: titles, keys and the notes that step through each figure, including the film's steps, and
        // each claim as stated before its test; never the capped sections themselves, and never sources, links or
        // controls
        const chartParts = Array.from(main.querySelectorAll(
            ".chart-title, .chart-subtitle, .chart-key, .step p, .chart-notes p, .movie-beat .beat-card > p, .verdict-text, .claim-text"))
            .filter(function (element, i, all) {
                return all.indexOf(element) === i && !element.closest("[data-cap], .hero") &&
                    !element.matches(".chart-number, .chart-actions, .chart-source, .locate-note, .field, .place, .credit");
            });
        const chartText = count(textOf(chartParts));

        // the same chart text, figure by figure: in the film a figure runs from its first step to the next figure's
        let figure = "Film, before figure 1";
        const ofBeat = new Map();
        main.querySelectorAll(".movie-beat").forEach(function (beat) {
            if (/^figure-\d+$/.test(beat.id)) figure = "Figure " + beat.id.split("-")[1];
            ofBeat.set(beat, figure);
        });
        const byFigure = new Map();
        chartParts.forEach(function (element) {
            const beat = element.closest(".movie-beat");
            const act = element.closest(".act");
            const own = act && act.querySelector("figure[id^='figure-']");
            const key = beat ? ofBeat.get(beat) : own ? "Figure " + own.id.split("-")[1] : "Other";
            byFigure.set(key, (byFigure.get(key) || 0) + count(textOf([element])));
        });
        // the sources' own words, inside the claims (counted within chart text too)
        const quoted = count(textOf(Array.from(main.querySelectorAll(".claim blockquote, .claim q"))));
        // anything left in [square brackets], except the descriptor in a reference to an AI model
        const placeholders = (main.textContent.match(/\[[^\]\n]{2,}\]/g) || []).filter(function (match) {
            return !/^\[large language model\]$/i.test(match);
        }).length;

        const panel = document.createElement("aside");
        panel.className = "word-count";
        panel.setAttribute("aria-label", "Word counts");
        const table = document.createElement("table");
        function row(label, value, cap) {
            const tr = table.insertRow();
            tr.insertCell().textContent = label;
            const cell = tr.insertCell();
            cell.textContent = cap ? value + " / " + cap : String(value);
            if (cap && value > cap) tr.className = "is-over";
        }
        rows.forEach(function (r) { row(r[0], r[1], r[2]); });
        const standfirst = count(textOf(Array.from(main.querySelectorAll(".standfirst"))));
        if (standfirst) row("Standfirst", standfirst, 0);
        // prose beside the charts: everything in the chart text that is not a chart's own title, subtitle or key
        const besideCharts = chartParts.filter(function (element) {
            return element.closest(".chart-notes") || !element.matches(".chart-title, .chart-subtitle, .chart-key");
        });
        const proseWords = count(textOf(besideCharts));
        if (main.querySelector("[data-cap]")) {
            row("Other prose (claims, verdicts, steps, notes)", proseWords, 0);
            row("Written text in all", capped + standfirst + proseWords, 800);
            row("Chart titles, subtitles and keys", chartText - proseWords, 0);
        } else {
            row("Capped text", capped, 0);
            row("Chart text", chartText, 0);
        }
        row("Quotations", quoted, 0);
        row("Placeholders left", placeholders, 0);
        panel.appendChild(table);
        document.body.appendChild(panel);
    }

    if (document.readyState === "complete") {
        build();
    } else {
        window.addEventListener("load", function () {
            setTimeout(build, 300);
        });
    }
})();
