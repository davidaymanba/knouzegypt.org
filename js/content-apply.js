// Applies text edited in the admin panel (both languages) before main.js renders the page,
// and keeps gallery captions in the current language.
(function () {
    'use strict';
    var edits = window.KNOUZ_TEXT || {};
    if (typeof translations !== 'undefined') {
        Object.keys(edits).forEach(function (key) {
            ['ar', 'en'].forEach(function (lang) {
                if (edits[key][lang] && translations[lang]) translations[lang][key] = edits[key][lang];
            });
        });
    }
    function captions() {
        var lang = document.documentElement.lang === 'en' ? 'en' : 'ar';
        document.querySelectorAll('figcaption[data-cap-ar]').forEach(function (f) {
            f.textContent = f.getAttribute('data-cap-' + lang) || f.getAttribute('data-cap-ar');
        });
    }
    window.addEventListener('languageChanged', captions);
    document.addEventListener('DOMContentLoaded', captions);
})();
