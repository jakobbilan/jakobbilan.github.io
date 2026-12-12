/* Scenes that play as the reader scrolls. A scene is a pinned stage beside a column of beats. A beat's
   progress runs from 0, when its top reaches the reading line, to 1, when its bottom has passed it.
   A scene redraws only while it is on screen, at most once a frame, and only when a beat has moved. */
(function () {
    "use strict";

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const narrow = window.matchMedia("(max-width: 62rem)");
    const coarse = window.matchMedia("(pointer: coarse)");
    const scenes = [];
    let frame = 0;

    function clamp(value, low, high) {
        return Math.min(high, Math.max(low, value));
    }

    function lerp(from, to, t) {
        return from + (to - from) * t;
    }

    function ease(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }

    function within(t, start, end) {
        return clamp((t - start) / (end - start), 0, 1);
    }

    // Wide screens: just below the middle of the window. Narrow ones pin the chart at the top, so the line
    // sits in the strip left visible below it, where the notes are read.
    function readingLine(scene) {
        const height = window.innerHeight;
        if (!narrow.matches) return height * 0.56;
        const pinned = scene.element.querySelector(".scrolly-graphic");
        const bottom = pinned ? Math.max(0, pinned.getBoundingClientRect().bottom) : height * 0.5;
        return clamp(bottom + 0.45 * (height - bottom), height * 0.5, height * 0.95);
    }

    function progressOf(beat, line) {
        const box = beat.getBoundingClientRect();
        return clamp((line - box.top) / Math.max(1, box.height), 0, 1);
    }

    // A scene follows the scroll with a little inertia: each frame closes part of the gap between what is shown and
    // where the reader is, so a wheel's steps become one movement. A long jump (a link) cuts straight there.
    let lastFrame = 0;
    function draw() {
        frame = 0;
        const now = performance.now();
        const dt = lastFrame ? Math.min(64, now - lastFrame) : 16;
        lastFrame = now;
        const k = 1 - Math.pow(1 - (coarse.matches ? 0.3 : 0.16), dt / 16.7);   // touch scrolling has its own momentum
        let moving = false;
        scenes.forEach(function (scene) {
            if (!scene.visible) return;
            const line = readingLine(scene);
            const target = scene.beats.map(function (beat) {
                return progressOf(beat, line);
            });
            const gap = scene.shown ? target.reduce(function (sum, p, i) { return sum + Math.abs(p - scene.shown[i]); }, 0) : Infinity;
            if (still.matches || !scene.shown || gap > 1.5) scene.shown = target.slice();
            else scene.shown = scene.shown.map(function (p, i) {
                const d = target[i] - p;
                if (Math.abs(d) < 0.0005) return target[i];
                moving = true;
                return p + d * k;
            });
            const progress = scene.shown;
            const key = progress.map(function (p) {
                return p.toFixed(3);
            }).join(" ");
            if (key === scene.key && !scene.stale) return;
            scene.key = key;
            scene.stale = false;
            scene.beats.forEach(function (beat, i) {
                beat.classList.toggle("is-on", progress[i] > 0 && progress[i] < 1);
            });
            scene.draw(progress, still.matches);
        });
        if (moving) request();
    }

    function request() {
        if (!frame) frame = window.requestAnimationFrame(draw);
    }

    function refresh() {
        scenes.forEach(function (scene) {
            scene.stale = true;
            if (scene.resize) scene.resize();
        });
        request();
    }

    function add(element, options) {
        if (!element) return null;
        const scene = {
            element: element,
            beats: Array.from(element.querySelectorAll(options.beats || "[data-beat]")),
            draw: options.draw,
            resize: options.resize,
            visible: !("IntersectionObserver" in window),
            key: "",
            stale: true
        };
        scenes.push(scene);
        if ("IntersectionObserver" in window) {
            new IntersectionObserver(function (entries) {
                scene.visible = entries[entries.length - 1].isIntersecting;
                scene.stale = true;
                request();
            }, { rootMargin: "25% 0px" }).observe(element);
        }
        request();
        return scene;
    }

    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", refresh);
    still.addEventListener("change", refresh);

    window.Film = { add: add, refresh: refresh, clamp: clamp, lerp: lerp, ease: ease, within: within };
})();
