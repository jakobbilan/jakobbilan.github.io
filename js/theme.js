// Light or dark: the device's setting until the reader picks one with the switch in the header.
// The choice is kept in localStorage and holds across the site; switching back to the device's setting forgets it.
(() => {
    const root = document.documentElement;
    const darkPref = window.matchMedia('(prefers-color-scheme: dark)');
    const now = () => root.dataset.theme || (darkPref.matches ? 'dark' : 'light');

    function show() {
        const next = now() === 'dark' ? 'light' : 'dark';
        for (const b of document.querySelectorAll('.theme-toggle')) {
            b.setAttribute('aria-label', `Switch to ${next} mode`);
            b.title = `Switch to ${next} mode`;
        }
        for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
            const dark = root.dataset.theme ? root.dataset.theme === 'dark' : m.media.includes('dark');
            m.content = dark ? '#171614' : '#ffffff';
        }
    }

    function flip() {
        const next = now() === 'dark' ? 'light' : 'dark';
        const device = darkPref.matches ? 'dark' : 'light';
        try {
            if (next === device) localStorage.removeItem('theme');
            else localStorage.setItem('theme', next);
        } catch (e) {}
        if (next === device) delete root.dataset.theme;
        else root.dataset.theme = next;
        show();
        document.dispatchEvent(new CustomEvent('themechange'));
    }

    for (const b of document.querySelectorAll('.theme-toggle')) b.addEventListener('click', flip);
    darkPref.addEventListener('change', () => {
        show();
        if (!root.dataset.theme) document.dispatchEvent(new CustomEvent('themechange'));
    });
    show();
})();
