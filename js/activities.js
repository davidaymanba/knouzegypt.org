// Activities & Events page: renders content managed from /admin.
(function () {
    'use strict';

    var TABS = ['upcoming', 'conferences', 'trips', 'celebrations', 'servants', 'women', 'development'];
    var events = [];
    var loaded = false;
    var failed = false;
    var currentTab = 'upcoming';
    var lightbox = { list: [], index: 0 };
    var lastFocus = null;

    function lang() { return document.documentElement.lang === 'en' ? 'en' : 'ar'; }
    function t(key) { return (translations[lang()] && translations[lang()][key]) || translations.ar[key] || key; }
    function $(s, r) { return (r || document).querySelector(s); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }
    function title(e) { return lang() === 'en' && e.title_en ? e.title_en : e.title; }
    function details(e) { return lang() === 'en' && e.details_en ? e.details_en : e.details; }
    function isUpcoming(e) { return e.announce && e.status !== 'ended'; }
    function coverOf(e) { return e.cover || (e.photos[0] && e.photos[0].src) || e.poster || ''; }

    function fmtDate(d, opts) {
        if (!d) return '';
        try {
            return new Intl.DateTimeFormat(lang() === 'en' ? 'en-GB' : 'ar-EG', opts || { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d + 'T00:00:00'));
        } catch (err) { return d; }
    }
    function dateRange(e, short) {
        if (!e.date_start) return '';
        var o = short ? { day: 'numeric', month: 'long', year: 'numeric' } : undefined;
        if (e.date_end && e.date_end !== e.date_start) return fmtDate(e.date_start, o) + ' – ' + fmtDate(e.date_end, o);
        return fmtDate(e.date_start, o);
    }
    function phoneDigits(p) {
        var d = (p || '').replace(/[^\d+]/g, '');
        if (/^0\d{10}$/.test(d)) d = '+2' + d;           // Egyptian local number
        return d;
    }

    /* ---------- video helpers ---------- */
    function youtubeId(url) {
        var m = url.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i);
        return m ? m[1] : '';
    }
    function videoHtml(v) {
        var label = esc(v.title || '');
        if (v.type === 'file') {
            return '<figure class="act-video"><video controls preload="metadata" playsinline src="' + esc(v.src) + '"></video>' + (label ? '<figcaption>' + label + '</figcaption>' : '') + '</figure>';
        }
        var url = safeUrl(v.src);
        var yt = youtubeId(url);
        if (yt) {
            return '<figure class="act-video"><button type="button" class="act-yt" data-yt="' + yt + '" aria-label="' + esc(t('act_watch')) + '">' +
                '<img src="https://i.ytimg.com/vi/' + yt + '/hqdefault.jpg" alt="" loading="lazy" /><span class="act-play"><i class="fas fa-play"></i></span></button>' +
                (label ? '<figcaption>' + label + '</figcaption>' : '') + '</figure>';
        }
        if (/facebook\.com|fb\.watch/i.test(url)) {
            return '<figure class="act-video"><div class="act-embed"><iframe src="https://www.facebook.com/plugins/video.php?href=' + encodeURIComponent(url) +
                '&show_text=false" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share" allowfullscreen title="video"></iframe></div>' +
                (label ? '<figcaption>' + label + '</figcaption>' : '') + '</figure>';
        }
        return url ? '<a class="btn btn-outline act-video-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer"><i class="fas fa-play-circle"></i> ' + (label || esc(t('act_watch'))) + '</a>' : '';
    }

    /* ---------- cards ---------- */
    function statusBadge(e) {
        return '<span class="act-status act-status-' + e.status + '">' + esc(t('act_status_' + e.status)) + '</span>';
    }
    function metaLine(icon, text) {
        return text ? '<li><i class="' + icon + '"></i><span>' + esc(text) + '</span></li>' : '';
    }

    function announcementCard(e) {
        var img = e.poster || coverOf(e);
        return '<article class="act-card act-announce">' +
            '<a href="#event-' + e.id + '" class="act-poster' + (img ? '' : ' no-img') + '" aria-label="' + esc(title(e)) + '">' +
                (img ? '<img src="' + esc(img) + '" alt="' + esc(title(e)) + '" loading="lazy" decoding="async" />' : '<i class="fas fa-calendar-alt"></i>') +
                statusBadge(e) +
            '</a>' +
            '<div class="act-card-body">' +
                '<span class="act-cat">' + esc(t('act_tab_' + e.category)) + '</span>' +
                '<h3><a href="#event-' + e.id + '">' + esc(title(e)) + '</a></h3>' +
                '<ul class="act-meta">' +
                    metaLine('far fa-calendar-alt', dateRange(e)) +
                    metaLine('far fa-clock', e.time) +
                    metaLine('fas fa-map-marker-alt', e.location) +
                    metaLine('fas fa-tag', e.price) +
                '</ul>' +
                (e.summary ? '<p class="act-summary">' + esc(e.summary) + '</p>' : '') +
                '<a href="#event-' + e.id + '" class="btn btn-primary act-more"><i class="fas fa-info-circle"></i> ' + esc(t('act_details_btn')) + '</a>' +
            '</div></article>';
    }

    function albumCard(e) {
        var img = coverOf(e);
        var counts = [];
        if (e.photos.length) counts.push('<span><i class="far fa-images"></i> ' + e.photos.length + '</span>');
        if (e.videos.length) counts.push('<span><i class="fas fa-video"></i> ' + e.videos.length + '</span>');
        var soon = !e.photos.length && !e.videos.length;
        return '<article class="act-card act-album">' +
            '<a href="#event-' + e.id + '" class="act-cover' + (img ? '' : ' no-img') + '" aria-label="' + esc(title(e)) + '">' +
                (img ? '<img src="' + esc(img) + '" alt="' + esc(title(e)) + '" loading="lazy" decoding="async" />' : '<i class="far fa-images"></i>') +
                (counts.length ? '<span class="act-counts">' + counts.join('') + '</span>' : '') +
                (soon ? '<span class="act-soon"><i class="fas fa-camera"></i> ' + esc(t('act_photos_soon')) + '</span>' : '') +
            '</a>' +
            '<div class="act-card-body">' +
                '<h3><a href="#event-' + e.id + '">' + esc(title(e)) + '</a></h3>' +
                '<ul class="act-meta act-meta-inline">' +
                    metaLine('far fa-calendar-alt', dateRange(e, true)) +
                    metaLine('fas fa-map-marker-alt', e.location) +
                '</ul>' +
                (e.summary ? '<p class="act-summary">' + esc(e.summary) + '</p>' : '') +
            '</div></article>';
    }

    function listFor(tab) {
        return events.filter(function (e) {
            return tab === 'upcoming' ? isUpcoming(e) : (!isUpcoming(e) && e.category === tab);
        });
    }

    function renderTab() {
        var box = $('#actContent');
        $('#actSectionTitle').setAttribute('data-i18n', 'act_tab_' + currentTab);
        $('#actSectionTitle').textContent = t('act_tab_' + currentTab);
        $('#actSectionSubtitle').textContent = t('act_sub_' + currentTab);

        document.querySelectorAll('#actTabs [data-tab]').forEach(function (b) {
            var on = b.dataset.tab === currentTab;
            b.setAttribute('aria-selected', on ? 'true' : 'false');
            b.classList.toggle('active', on);
            var n = loaded ? listFor(b.dataset.tab).length : 0;
            b.querySelector('.act-count').textContent = n ? n : '';
        });

        if (failed) { box.innerHTML = '<div class="act-empty"><i class="fas fa-exclamation-circle"></i><p>' + esc(t('act_error')) + '</p></div>'; return; }
        if (!loaded) return;

        var list = listFor(currentTab);
        if (!list.length) {
            box.innerHTML = '<div class="act-empty"><i class="far ' + (currentTab === 'upcoming' ? 'fa-calendar' : 'fa-images') + '"></i><p>' +
                esc(t(currentTab === 'upcoming' ? 'act_empty_upcoming' : 'act_empty_album')) + '</p>' +
                (currentTab === 'upcoming' ? '<a href="contact.html" class="btn btn-outline"><i class="fas fa-envelope"></i> ' + esc(t('act_contact_cta')) + '</a>' : '') + '</div>';
            return;
        }

        if (currentTab === 'upcoming') {
            box.innerHTML = '<div class="act-grid act-grid-announce">' + list.map(announcementCard).join('') + '</div>';
            return;
        }

        // Albums grouped by year (newest first)
        var html = '', year = null, open = false;
        var years = {};
        list.forEach(function (e) { years[(e.date_start || '').slice(0, 4)] = 1; });
        var showYears = Object.keys(years).length > 1 && list.length > 6;
        list.forEach(function (e) {
            var y = (e.date_start || '').slice(0, 4);
            if (showYears && y !== year) {
                if (open) html += '</div>';
                html += y ? '<h3 class="act-year"><span>' + esc(lang() === 'ar' ? Number(y).toLocaleString('ar-EG', { useGrouping: false }) : y) + '</span></h3>' : '';
                html += '<div class="act-grid">';
                open = true;
                year = y;
            } else if (!open) {
                html += '<div class="act-grid">';
                open = true;
            }
            html += albumCard(e);
        });
        if (open) html += '</div>';
        box.innerHTML = html;
    }

    /* ---------- modal ---------- */
    function eventModalHtml(e) {
        var parts = [];
        var upcoming = isUpcoming(e);
        var hero = upcoming ? (e.poster || coverOf(e)) : '';

        parts.push('<header class="act-m-head">' +
            '<span class="act-cat">' + esc(t('act_tab_' + e.category)) + '</span> ' + statusBadge(e) +
            '<h2 id="actModalTitle">' + esc(title(e)) + '</h2></header>');

        if (upcoming) {
            parts.push('<div class="act-m-announce">');
            if (hero) parts.push('<button type="button" class="act-m-poster" data-photo-src="' + esc(hero) + '"><img src="' + esc(hero) + '" alt="' + esc(title(e)) + '" /></button>');
            parts.push('<div class="act-m-info">');
        }

        var facts = '';
        if (e.date_start) facts += '<div><dt><i class="far fa-calendar-alt"></i> ' + esc(t('act_date')) + '</dt><dd>' + esc(dateRange(e)) + '</dd></div>';
        if (e.time) facts += '<div><dt><i class="far fa-clock"></i> ' + esc(t('act_time')) + '</dt><dd>' + esc(e.time) + '</dd></div>';
        if (e.location) facts += '<div><dt><i class="fas fa-map-marker-alt"></i> ' + esc(t('act_location')) + '</dt><dd>' + esc(e.location) + '</dd></div>';
        if (upcoming) facts += '<div><dt><i class="fas fa-tag"></i> ' + esc(t('act_price')) + '</dt><dd>' + esc(e.price || t('act_free')) + '</dd></div>';
        if (facts) parts.push('<dl class="act-facts">' + facts + '</dl>');

        var d = details(e) || (!upcoming ? e.summary : '');
        if (d) parts.push('<div class="act-m-text">' + (upcoming ? '<h3>' + esc(t('act_details')) + '</h3>' : '') + '<p>' + esc(d) + '</p></div>');

        if (upcoming) {
            if (e.status === 'active') {
                var actions = '';
                var reg = safeUrl(e.register_url);
                var phone = phoneDigits(e.contact_phone);
                if (reg) actions += '<a class="btn btn-primary" href="' + esc(reg) + '" target="_blank" rel="noopener noreferrer"><i class="fas fa-pen-to-square"></i> ' + esc(t('act_register_now')) + '</a>';
                if (phone) {
                    var msg = encodeURIComponent((lang() === 'en' ? 'Hello Knouz, I would like to register for: ' : 'مرحبًا خدمة كنوز، أريد التسجيل في: ') + title(e));
                    actions += '<a class="btn act-wa" href="https://wa.me/' + esc(phone.replace('+', '')) + '?text=' + msg + '" target="_blank" rel="noopener noreferrer"><i class="fab fa-whatsapp"></i> ' + esc(t('act_whatsapp')) + '</a>';
                    actions += '<a class="btn btn-outline" href="tel:' + esc(phone) + '"><i class="fas fa-phone"></i> ' + esc(t('act_call')) + '</a>';
                }
                if (e.registration || actions) {
                    parts.push('<div class="act-register"><h3><i class="fas fa-user-plus"></i> ' + esc(t('act_how_register')) + '</h3>' +
                        (e.registration ? '<p>' + esc(e.registration) + '</p>' : '') +
                        (actions ? '<div class="act-actions">' + actions + '</div>' : '') + '</div>');
                }
            } else {
                parts.push('<div class="act-register act-register-closed"><i class="fas fa-lock"></i> ' + esc(t('act_closed_note')) + '</div>');
            }
            parts.push('</div></div>');
        }

        if (e.videos.length) {
            parts.push('<div class="act-videos">' + e.videos.map(videoHtml).join('') + '</div>');
        }
        if (e.photos.length) {
            parts.push('<div class="act-photos">' + e.photos.map(function (p, i) {
                return '<button type="button" class="act-photo" data-photo="' + i + '"><img src="' + esc(p.src) + '" alt="' + esc(p.caption || title(e)) + '" loading="lazy" decoding="async" /></button>';
            }).join('') + '</div>');
        } else if (!upcoming && !e.videos.length) {
            parts.push('<div class="act-empty act-empty-sm"><i class="fas fa-camera"></i><p>' + esc(t('act_photos_soon')) + '</p></div>');
        }

        parts.push('<div class="act-m-foot"><button type="button" class="btn btn-outline act-share" data-share><i class="fas fa-share-alt"></i> ' + esc(t('act_share')) + '</button></div>');
        return parts.join('');
    }

    var openEvent = null;
    function showModal(e) {
        openEvent = e;
        var modal = $('#actModal');
        if (modal.hidden) lastFocus = document.activeElement;
        $('#actModalBody').innerHTML = eventModalHtml(e);
        modal.hidden = false;
        document.body.classList.add('act-noscroll');
        $('.act-modal-panel').scrollTop = 0;
        $('.act-modal-close').focus();
        document.title = title(e) + ' | ' + t('act_page_title') + ' - كنوز';
    }
    function hideModal(updateHash) {
        var modal = $('#actModal');
        if (modal.hidden) return;
        modal.hidden = true;
        $('#actModalBody').innerHTML = '';
        openEvent = null;
        document.body.classList.remove('act-noscroll');
        document.title = baseTitle;
        if (updateHash !== false) history.replaceState(null, '', '#' + currentTab);
        if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    $('#actModal').addEventListener('click', function (ev) {
        if (ev.target.closest('[data-close]')) { hideModal(); return; }
        var yt = ev.target.closest('[data-yt]');
        if (yt) {
            var wrap = document.createElement('div');
            wrap.className = 'act-embed';
            wrap.innerHTML = '<iframe src="https://www.youtube-nocookie.com/embed/' + yt.dataset.yt + '?autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="YouTube video"></iframe>';
            yt.replaceWith(wrap);
            return;
        }
        var ph = ev.target.closest('[data-photo]');
        if (ph && openEvent) { openLightbox(openEvent.photos, +ph.dataset.photo); return; }
        var single = ev.target.closest('[data-photo-src]');
        if (single) { openLightbox([{ src: single.dataset.photoSrc, caption: '' }], 0); return; }
        if (ev.target.closest('[data-share]') && openEvent) share(openEvent);
    });

    function share(e) {
        var url = location.href.split('#')[0] + '#event-' + e.id;
        if (navigator.share) {
            navigator.share({ title: title(e), url: url }).catch(function () {});
            return;
        }
        var done = function () {
            var b = $('[data-share]');
            if (b) { b.innerHTML = '<i class="fas fa-check"></i> ' + esc(t('act_copied')); }
        };
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { prompt('', url); });
        else prompt('', url);
    }

    /* ---------- lightbox ---------- */
    var lb = $('#actLightbox');
    function openLightbox(list, i) {
        lightbox.list = list;
        lightbox.index = i;
        lb.hidden = false;
        lb.classList.toggle('single', list.length < 2);
        showPhoto();
        $('.lb-close', lb).focus();
    }
    function showPhoto() {
        var p = lightbox.list[lightbox.index];
        if (!p) return;
        var img = $('#lbImg');
        img.src = p.src;
        img.alt = p.caption || '';
        $('#lbCaption').textContent = p.caption || '';
        $('#lbCounter').textContent = lightbox.list.length > 1 ? (lightbox.index + 1) + ' / ' + lightbox.list.length : '';
        // preload neighbours
        [1, -1].forEach(function (d) {
            var n = lightbox.list[(lightbox.index + d + lightbox.list.length) % lightbox.list.length];
            if (n) { var im = new Image(); im.src = n.src; }
        });
    }
    function step(d) {
        if (lightbox.list.length < 2) return;
        lightbox.index = (lightbox.index + d + lightbox.list.length) % lightbox.list.length;
        showPhoto();
    }
    function closeLightbox() {
        lb.hidden = true;
        $('#lbImg').removeAttribute('src');
    }
    function rtl() { return document.documentElement.dir !== 'ltr'; }
    lb.addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-lb]');
        if (b) {
            if (b.dataset.lb === 'close') closeLightbox();
            // Buttons are positioned visually; "next" is always the reading-direction forward.
            if (b.dataset.lb === 'next') step(1);
            if (b.dataset.lb === 'prev') step(-1);
            return;
        }
        if (ev.target === lb || ev.target.classList.contains('lb-figure')) closeLightbox();
    });
    var touchX = null;
    lb.addEventListener('touchstart', function (ev) { touchX = ev.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', function (ev) {
        if (touchX === null) return;
        var dx = ev.changedTouches[0].clientX - touchX;
        touchX = null;
        if (Math.abs(dx) < 50) return;
        // In RTL, swiping right moves forward.
        step((dx > 0) === rtl() ? 1 : -1);
    });

    document.addEventListener('keydown', function (ev) {
        if (!lb.hidden) {
            if (ev.key === 'Escape') closeLightbox();
            else if (ev.key === 'ArrowLeft') step(rtl() ? 1 : -1);
            else if (ev.key === 'ArrowRight') step(rtl() ? -1 : 1);
            return;
        }
        if (!$('#actModal').hidden && ev.key === 'Escape') hideModal();
    });

    /* ---------- routing ---------- */
    var baseTitle = document.title;
    function route() {
        var h = decodeURIComponent(location.hash.slice(1));
        if (h.indexOf('event-') === 0) {
            if (!loaded) return;
            var id = h.slice(6);
            var e = events.filter(function (x) { return x.id === id; })[0];
            if (e) {
                var tab = isUpcoming(e) ? 'upcoming' : e.category;
                if (tab !== currentTab) { currentTab = tab; renderTab(); }
                showModal(e);
                return;
            }
            history.replaceState(null, '', '#' + currentTab);
            hideModal(false);
            return;
        }
        hideModal(false);
        var next = TABS.indexOf(h) > -1 ? h : 'upcoming';
        if (next !== currentTab || !$('#actContent').dataset.ready) {
            currentTab = next;
            $('#actContent').dataset.ready = '1';
            renderTab();
        }
    }
    window.addEventListener('hashchange', route);

    $('#actTabs').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-tab]');
        if (!b) return;
        if (location.hash === '#' + b.dataset.tab) return;
        location.hash = b.dataset.tab;
        b.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        // If the reader has scrolled down, bring the new section's top into view.
        var tabs = document.querySelector('.act-tabs');
        var sectionTop = document.querySelector('.act-section').getBoundingClientRect().top;
        var offset = tabs.getBoundingClientRect().bottom;
        if (sectionTop < offset) window.scrollTo({ top: window.pageYOffset + sectionTop - offset, behavior: 'smooth' });
    });
    $('#actTabs').addEventListener('keydown', function (ev) {
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
        var i = TABS.indexOf(currentTab);
        var forward = (ev.key === 'ArrowLeft') === rtl();
        var n = TABS[(i + (forward ? 1 : -1) + TABS.length) % TABS.length];
        location.hash = n;
        var btn = $('#actTabs [data-tab="' + n + '"]');
        btn.focus();
    });

    window.addEventListener('languageChanged', function () {
        renderTab();
        if (openEvent) showModal(openEvent);
    });

    /* ---------- load ---------- */
    // Keep the sticky tabs right under the fixed site header.
    function syncHeader() {
        var h = document.getElementById('header');
        if (h) document.documentElement.style.setProperty('--act-header-h', h.offsetHeight + 'px');
    }
    window.addEventListener('resize', syncHeader);

    function start() {
        syncHeader();
        route();
        fetch('api/events.php', { cache: 'no-store' })
            .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
            .then(function (j) {
                events = (j.events || []).map(function (e) {
                    e.photos = e.photos || [];
                    e.videos = e.videos || [];
                    return e;
                });
                loaded = true;
                // Open the first tab with content when nothing is announced and no tab was chosen.
                if (!location.hash && !listFor('upcoming').length) {
                    for (var i = 1; i < TABS.length; i++) {
                        if (listFor(TABS[i]).length) { history.replaceState(null, '', '#' + TABS[i]); currentTab = TABS[i]; break; }
                    }
                }
                renderTab();
                route();
            })
            .catch(function () { failed = true; renderTab(); });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
