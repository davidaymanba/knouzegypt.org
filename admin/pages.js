/* Knouz admin – site pages editor & contact settings.
 * Each page's original HTML is read and turned into a form: every piece of
 * text (Arabic + English), every editable image and every photo gallery,
 * grouped by the page's sections. Only differences from the original are saved. */
(function () {
  'use strict';

  var KA = window.KA;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = KA.esc;
  var T = (typeof translations !== 'undefined') ? translations : { ar: {}, en: {} };
  var SHARED = '_shared';

  var state = {
    pages: {}, content: null, defaults: {}, page: null,
    model: null, dirty: false, uploads: 0, view: 'events'
  };

  /* ---------------- helpers ---------------- */
  function media(src) { return /^https?:/.test(src) ? src : '../' + src; }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function autosize(t) { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }

  function tagLabel(el) {
    var tag = el.tagName.toLowerCase();
    if (tag === 'h1') return 'العنوان الرئيسي';
    if (tag === 'h2') return 'عنوان القسم';
    if (/^h[3-6]$/.test(tag)) return 'عنوان';
    if (tag === 'p' || tag === 'blockquote') return 'فقرة';
    if (tag === 'figcaption') return 'تعليق صورة';
    if (tag === 'label') return 'اسم حقل';
    if (tag === 'option') return 'اختيار';
    if (tag === 'button' || el.classList.contains('btn')) return 'زر';
    if (tag === 'a' || el.closest('a')) return 'رابط';
    if (el.closest('li')) return 'عنصر في قائمة';
    return 'نص';
  }

  function blockTitle(block, i) {
    if (block.matches('header.header, header')) return 'القائمة العلوية';
    if (block.matches('footer')) return 'الفوتر (أسفل الصفحة)';
    if (block.matches('.whatsapp-float')) return 'زر الواتساب';
    if (block.matches('.page-header')) return 'رأس الصفحة';
    if (block.matches('.hero-slider')) return 'السلايدر الرئيسي';
    if (block.matches('.partners')) return 'شريط الكلمات (كنوز · حب · …)';
    if (block.matches('.children-services')) return 'كروت الخدمات';
    if (block.matches('.act-tabs')) return 'أسماء الأقسام (التابات)';
    var h = block.querySelector('h1[data-i18n], h2[data-i18n], h3[data-i18n]');
    if (h) {
      var key = h.getAttribute('data-i18n');
      return T.ar[key] || h.textContent.trim();
    }
    return 'قسم ' + (i + 1);
  }

  function isShared(block) {
    return block.matches('header, footer, .whatsapp-float, .scroll-top');
  }

  /* ---------------- build the model from the page HTML ---------------- */
  function buildModel(page, html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var c = state.content;
    var sections = [];
    var seen = {};
    var blocks = Array.prototype.slice.call(doc.body.children).filter(function (b) {
      return page === SHARED ? isShared(b) : !isShared(b);
    });

    blocks.forEach(function (block, bi) {
      var fields = [];
      var nodes = [block].concat($$('*', block));
      nodes.forEach(function (el) {
        if (el.hasAttribute && el.hasAttribute('data-edit-gallery')) {
          var gk = el.getAttribute('data-edit-gallery');
          if (seen['g:' + gk]) return;
          seen['g:' + gk] = 1;
          var def = $$('figure', el).map(function (fig) {
            var img = $('img', fig) || {};
            var cap = $('figcaption', fig);
            var capKey = cap && cap.getAttribute('data-i18n');
            return {
              src: img.getAttribute ? img.getAttribute('src') : '',
              alt: img.getAttribute ? (img.getAttribute('alt') || '') : '',
              w: img.getAttribute ? (+img.getAttribute('width') || 0) : 0,
              h: img.getAttribute ? (+img.getAttribute('height') || 0) : 0,
              cap_ar: cap ? ((capKey && T.ar[capKey]) || cap.textContent.trim()) : '',
              cap_en: cap ? ((capKey && T.en[capKey]) || '') : ''
            };
          });
          fields.push({
            type: 'gallery', key: gk, captions: !!$('figcaption', el),
            def: def, cur: clone(c.galleries[gk] || def)
          });
          return;
        }
        if (el.closest && el.closest('[data-edit-gallery]')) return;

        if (el.hasAttribute && el.hasAttribute('data-edit-img')) {
          var ik = el.getAttribute('data-edit-img');
          if (seen['i:' + ik]) return;
          seen['i:' + ik] = 1;
          var idef = { src: el.getAttribute('src') || '', alt: el.getAttribute('alt') || '', w: +el.getAttribute('width') || 0, h: +el.getAttribute('height') || 0 };
          fields.push({ type: 'image', key: ik, def: idef, cur: clone(c.images[ik] || idef) });
          return;
        }

        var key = el.getAttribute && (el.getAttribute('data-i18n') || el.getAttribute('data-i18n-placeholder'));
        if (!key || seen['t:' + key]) return;
        seen['t:' + key] = 1;
        var defAr = T.ar[key] != null ? T.ar[key] : (el.getAttribute('data-i18n') ? el.textContent.trim() : (el.getAttribute('placeholder') || ''));
        var defEn = T.en[key] != null ? T.en[key] : '';
        var o = c.text[key] || {};
        fields.push({
          type: 'text', key: key,
          label: el.hasAttribute('data-i18n-placeholder') ? 'نص توضيحي داخل حقل' : tagLabel(el),
          defAr: defAr, defEn: defEn,
          ar: o.ar || defAr, en: o.en || defEn
        });
      });
      if (fields.length) sections.push({ title: blockTitle(block, bi), fields: fields });
    });

    var seo = null;
    if (page !== SHARED) {
      var titleEl = doc.querySelector('title');
      var descEl = doc.querySelector('meta[name="description"]');
      var defSeo = { title: titleEl ? titleEl.textContent.trim() : '', description: descEl ? descEl.getAttribute('content') || '' : '' };
      var cur = c.seo[page] || {};
      seo = { def: defSeo, title: cur.title || defSeo.title, description: cur.description || defSeo.description };
    }
    return { page: page, sections: sections, seo: seo };
  }

  /* ---------------- render the editor ---------------- */
  function renderNav() {
    var nav = $('#pagesNav');
    var items = Object.keys(state.pages).map(function (k) { return [k, state.pages[k]]; });
    items.push([SHARED, 'الهيدر والفوتر']);
    nav.innerHTML = '<h3>الصفحات</h3>' + items.map(function (it) {
      var icon = it[0] === SHARED ? 'fa-layer-group' : (it[0] === 'index' ? 'fa-home' : 'fa-file-alt');
      return '<button type="button" data-page="' + it[0] + '" class="' + (state.page === it[0] ? 'active' : '') + '"><i class="fas ' + icon + '"></i> ' + esc(it[1]) + '</button>';
    }).join('');
  }

  function textField(f, si, fi) {
    var changed = f.ar !== f.defAr || f.en !== f.defEn;
    return '<div class="tf' + (changed ? ' changed' : '') + '" data-s="' + si + '" data-f="' + fi + '">' +
      '<div class="tf-head"><span class="tf-label">' + esc(f.label) + '</span>' +
      '<button type="button" class="link-btn" data-reset-text' + (changed ? '' : ' hidden') + '><i class="fas fa-undo"></i> استعادة الأصل</button></div>' +
      '<div class="tf-langs">' +
        '<label><small>عربي</small><textarea rows="1" dir="rtl" data-lang="ar">' + esc(f.ar) + '</textarea></label>' +
        '<label><small>English</small><textarea rows="1" dir="ltr" data-lang="en">' + esc(f.en) + '</textarea></label>' +
      '</div></div>';
  }

  function imageField(f, si, fi) {
    var changed = !same(f.cur, f.def);
    return '<div class="imf' + (changed ? ' changed' : '') + '" data-s="' + si + '" data-f="' + fi + '">' +
      '<img src="' + esc(media(f.cur.src)) + '" alt="" loading="lazy" />' +
      '<div class="imf-body"><span class="tf-label">صورة</span>' +
        '<label class="field"><small>وصف الصورة (لمحركات البحث وقارئات الشاشة)</small><input type="text" data-alt value="' + esc(f.cur.alt) + '" /></label>' +
        '<div class="imf-actions"><label class="btn btn-ghost btn-sm"><i class="fas fa-upload"></i> تغيير الصورة<input type="file" accept="image/*" hidden data-img-file /></label>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-reset-img' + (changed ? '' : ' hidden') + '><i class="fas fa-undo"></i> الصورة الأصلية</button></div>' +
      '</div></div>';
  }

  function galleryField(f, si, fi) {
    var changed = !same(f.cur, f.def);
    var items = f.cur.map(function (it, i) {
      return '<div class="gi" data-i="' + i + '"><div class="ph"><img src="' + esc(media(it.src)) + '" alt="" loading="lazy" />' +
        '<div class="ph-tools"><span><button type="button" data-g="prev" title="تقديم"><i class="fas fa-arrow-right"></i></button>' +
        '<button type="button" data-g="next" title="تأخير"><i class="fas fa-arrow-left"></i></button></span>' +
        '<span><button type="button" class="del" data-g="del" title="حذف"><i class="fas fa-trash"></i></button></span></div></div>' +
        (f.captions
          ? '<input type="text" data-cap="ar" placeholder="تعليق بالعربي" value="' + esc(it.cap_ar) + '" />' +
            '<input type="text" data-cap="en" dir="ltr" placeholder="Caption (English)" value="' + esc(it.cap_en) + '" />'
          : '<input type="text" data-cap="alt" placeholder="وصف الصورة" value="' + esc(it.alt) + '" />') +
        '</div>';
    }).join('');
    return '<div class="gf' + (changed ? ' changed' : '') + '" data-s="' + si + '" data-f="' + fi + '">' +
      '<div class="tf-head"><span class="tf-label">معرض صور (' + f.cur.length + ' صورة)</span>' +
      '<button type="button" class="link-btn" data-reset-gallery' + (changed ? '' : ' hidden') + '><i class="fas fa-undo"></i> استعادة الصور الأصلية</button></div>' +
      '<div class="gal-grid">' + items + '</div>' +
      '<label class="dropzone dropzone-sm"><input type="file" accept="image/*" multiple data-gal-file />' +
      '<i class="fas fa-cloud-upload-alt"></i><strong>إضافة صور للمعرض</strong><small>تقدر تختار صور كثيرة مرة واحدة</small></label>' +
      '</div>';
  }

  function renderEditor() {
    var m = state.model;
    var name = m.page === SHARED ? 'الهيدر والفوتر' : state.pages[m.page];
    var url = m.page === SHARED ? '../index.html' : '../' + m.page + '.html';
    var html = '<div class="pe-head"><div><h2>' + esc(name) + '</h2>' +
      '<p class="hint">' + (m.page === SHARED ? 'التعديلات هنا تظهر في كل صفحات الموقع.' : 'عدّل النص بالعربي والإنجليزي، أو غيّر الصور، ثم اضغط «حفظ ونشر».') + '</p></div>' +
      '<div class="pe-tools"><input type="search" id="fieldSearch" placeholder="ابحث في نصوص الصفحة…" />' +
      '<a class="btn btn-ghost" href="' + url + '" target="_blank" rel="noopener"><i class="fas fa-external-link-alt"></i> فتح الصفحة</a></div></div>';

    if (m.seo) {
      html += '<fieldset class="card"><legend><i class="fas fa-search"></i> الظهور في جوجل ومشاركة الرابط</legend>' +
        '<label class="field"><span>عنوان الصفحة <small>(يظهر في تبويب المتصفح ونتائج جوجل)</small></span><input type="text" data-seo="title" maxlength="200" value="' + esc(m.seo.title) + '" /></label>' +
        '<label class="field"><span>وصف الصفحة <small>(يظهر تحت العنوان في نتائج جوجل وعند مشاركة الرابط)</small></span><textarea data-seo="description" rows="2" maxlength="400">' + esc(m.seo.description) + '</textarea></label>' +
        '</fieldset>';
    }

    m.sections.forEach(function (sec, si) {
      html += '<fieldset class="card pe-section"><legend><i class="fas fa-puzzle-piece"></i> ' + esc(sec.title) + '</legend>';
      sec.fields.forEach(function (f, fi) {
        html += f.type === 'text' ? textField(f, si, fi) : f.type === 'image' ? imageField(f, si, fi) : galleryField(f, si, fi);
      });
      html += '</fieldset>';
    });
    if (!m.sections.length) html += '<div class="empty">لا توجد نصوص قابلة للتعديل في هذه الصفحة</div>';

    var ed = $('#pagesEditor');
    ed.innerHTML = html;
    $$('textarea', ed).forEach(autosize);
    $('#pagesSavebar').hidden = false;
    updateStatus();
  }

  function fieldOf(node) {
    var box = node.closest('[data-s]');
    if (!box) return null;
    return { box: box, f: state.model.sections[+box.dataset.s].fields[+box.dataset.f] };
  }

  function markDirty() {
    state.dirty = true;
    updateStatus();
  }

  function countChanges() {
    var n = 0, m = state.model;
    if (!m) return 0;
    m.sections.forEach(function (s) {
      s.fields.forEach(function (f) {
        if (f.type === 'text' ? (f.ar !== f.defAr || f.en !== f.defEn) : !same(f.cur, f.def)) n++;
      });
    });
    return n;
  }

  function updateStatus() {
    var st = $('#pagesStatus');
    var save = $('#pagesSave');
    if (state.uploads) {
      st.innerHTML = '<i class="fas fa-spinner fa-spin"></i> جاري رفع ' + state.uploads + ' صورة…';
    } else if (state.dirty) {
      st.innerHTML = '<i class="fas fa-circle" style="color:#D97706"></i> تعديلات غير محفوظة';
    } else {
      var n = countChanges();
      st.innerHTML = n ? '<i class="fas fa-check-circle" style="color:#16A34A"></i> محفوظ · ' + n + ' عنصر معدّل عن الأصل' : '<i class="fas fa-check-circle" style="color:#16A34A"></i> لا توجد تعديلات';
    }
    save.disabled = !state.dirty || state.uploads > 0;
    $('#pagesDiscard').hidden = !state.dirty;
  }

  /* ---------------- events inside the editor ---------------- */
  var editor = $('#pagesEditor');

  editor.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'fieldSearch') { filterFields(t.value); return; }
    if (t.matches('[data-seo]')) {
      state.model.seo[t.dataset.seo] = t.value;
      if (t.tagName === 'TEXTAREA') autosize(t);
      markDirty();
      return;
    }
    var ref = fieldOf(t);
    if (!ref) return;
    var f = ref.f;
    if (t.matches('textarea[data-lang]')) {
      f[t.dataset.lang] = t.value;
      autosize(t);
      var ch = f.ar !== f.defAr || f.en !== f.defEn;
      ref.box.classList.toggle('changed', ch);
      $('[data-reset-text]', ref.box).hidden = !ch;
    } else if (t.matches('[data-alt]')) {
      f.cur.alt = t.value;
      ref.box.classList.toggle('changed', !same(f.cur, f.def));
    } else if (t.matches('[data-cap]')) {
      var it = f.cur[+t.closest('.gi').dataset.i];
      if (t.dataset.cap === 'alt') it.alt = t.value;
      else { it['cap_' + t.dataset.cap] = t.value; if (t.dataset.cap === 'ar') it.alt = t.value; }
    }
    markDirty();
  });

  editor.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var ref = fieldOf(b);
    if (!ref) return;
    var f = ref.f;
    if (b.hasAttribute('data-reset-text')) {
      f.ar = f.defAr; f.en = f.defEn;
      $('textarea[data-lang="ar"]', ref.box).value = f.ar;
      $('textarea[data-lang="en"]', ref.box).value = f.en;
      $$('textarea', ref.box).forEach(autosize);
      ref.box.classList.remove('changed');
      b.hidden = true;
      markDirty();
    } else if (b.hasAttribute('data-reset-img')) {
      f.cur = clone(f.def);
      rerenderField(ref);
      markDirty();
    } else if (b.hasAttribute('data-reset-gallery')) {
      if (!confirm('استعادة صور المعرض الأصلية؟ ستُحذف الصور المضافة لهذا المعرض بعد الحفظ.')) return;
      f.cur = clone(f.def);
      rerenderField(ref);
      markDirty();
    } else if (b.dataset.g) {
      var i = +b.closest('.gi').dataset.i;
      var list = f.cur;
      if (b.dataset.g === 'prev' && i > 0) list.splice(i - 1, 0, list.splice(i, 1)[0]);
      else if (b.dataset.g === 'next' && i < list.length - 1) list.splice(i + 1, 0, list.splice(i, 1)[0]);
      else if (b.dataset.g === 'del') list.splice(i, 1);
      else return;
      rerenderField(ref);
      markDirty();
    }
  });

  editor.addEventListener('change', function (e) {
    var t = e.target;
    var ref = fieldOf(t);
    if (!ref || !t.files || !t.files.length) return;
    var f = ref.f;
    var files = Array.prototype.slice.call(t.files);
    t.value = '';
    if (t.hasAttribute('data-img-file')) {
      uploadOne(files[0]).then(function (j) {
        f.cur = { src: j.path, alt: f.cur.alt, w: j.w, h: j.h };
        var r = refFor(f);
        if (r) rerenderField(r);
        markDirty();
      }).catch(function (ex) { KA.toast(ex.message, true); });
    } else if (t.hasAttribute('data-gal-file')) {
      // Sequential to keep the chosen order; three at a time would reorder them.
      files.filter(function (x) { return /^image\//.test(x.type); }).reduce(function (p, file) {
        return p.then(function () {
          return uploadOne(file).then(function (j) {
            var ref2 = refFor(f);
            f.cur.push({ src: j.path, alt: '', w: j.w, h: j.h, cap_ar: '', cap_en: '' });
            if (ref2) rerenderField(ref2);
            markDirty();
          }, function (ex) { KA.toast(file.name + ': ' + ex.message, true); });
        });
      }, Promise.resolve());
    }
  });

  function refFor(f) {
    var m = state.model;
    for (var si = 0; si < m.sections.length; si++) {
      var fi = m.sections[si].fields.indexOf(f);
      if (fi > -1) {
        var box = editor.querySelector('[data-s="' + si + '"][data-f="' + fi + '"]');
        return box ? { box: box, f: f } : null;
      }
    }
    return null;
  }

  function uploadOne(file) {
    state.uploads++;
    updateStatus();
    return KA.upload(file, null, { target: 'site', full: true }).then(function (j) {
      state.uploads--; updateStatus(); return j;
    }, function (ex) { state.uploads--; updateStatus(); throw ex; });
  }

  function rerenderField(ref) {
    var si = +ref.box.dataset.s, fi = +ref.box.dataset.f;
    var html = ref.f.type === 'image' ? imageField(ref.f, si, fi) : galleryField(ref.f, si, fi);
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    ref.box.replaceWith(tmp.firstChild);
  }

  function filterFields(q) {
    q = q.trim().toLowerCase();
    $$('.pe-section', editor).forEach(function (sec) {
      var any = false;
      $$('.tf, .imf, .gf', sec).forEach(function (box) {
        var ref = fieldOf(box);
        var hay = ref.f.type === 'text' ? (ref.f.ar + ' ' + ref.f.en) : (ref.f.type === 'image' ? ref.f.cur.alt : '');
        var show = !q || hay.toLowerCase().indexOf(q) > -1;
        box.hidden = !show;
        if (show) any = true;
      });
      sec.hidden = !any;
    });
  }

  /* ---------------- load / save ---------------- */
  function openPage(page) {
    if (page === state.page) return;
    if (!confirmLeave()) return;
    state.page = page;
    state.dirty = false;
    renderNav();
    $('#pagesEditor').innerHTML = '<div class="empty"><i class="fas fa-spinner fa-spin"></i> جاري تحميل الصفحة…</div>';
    KA.api('template&page=' + (page === SHARED ? 'index' : page)).then(function (j) {
      if (state.page !== page) return;
      state.model = buildModel(page, j.html);
      renderEditor();
      window.scrollTo(0, 0);
    }).catch(function (ex) {
      $('#pagesEditor').innerHTML = '<div class="empty">' + esc(ex.message) + '</div>';
    });
  }

  function confirmLeave() {
    if (state.uploads) return confirm('لا يزال هناك صور جاري رفعها. هل تريد المتابعة؟');
    return !state.dirty || confirm('هناك تعديلات لم تُحفظ في هذه الصفحة. هل تريد تركها بدون حفظ؟');
  }

  function payload() {
    var m = state.model;
    var p = { page: m.page, text: {}, images: {}, galleries: {} };
    m.sections.forEach(function (s) {
      s.fields.forEach(function (f) {
        if (f.type === 'text') {
          p.text[f.key] = { ar: f.ar.trim() !== f.defAr.trim() ? f.ar : '', en: f.en.trim() !== f.defEn.trim() ? f.en : '' };
        } else if (f.type === 'image') {
          p.images[f.key] = same(f.cur, f.def) ? null : f.cur;
        } else {
          p.galleries[f.key] = same(f.cur, f.def) ? null : f.cur;
        }
      });
    });
    if (m.seo) {
      p.seo = {
        title: m.seo.title.trim() !== m.seo.def.title ? m.seo.title : '',
        description: m.seo.description.trim() !== m.seo.def.description ? m.seo.description : ''
      };
    }
    return p;
  }

  $('#pagesSave').addEventListener('click', function () {
    var btn = this;
    btn.disabled = true;
    KA.api('content_save', payload()).then(function (j) {
      state.content = j.content;
      state.dirty = false;
      updateStatus();
      KA.toast('تم الحفظ ✓ – التعديلات ظاهرة الآن على الموقع');
    }).catch(function (ex) { KA.toast(ex.message, true); updateStatus(); });
  });

  $('#pagesDiscard').addEventListener('click', function () {
    if (!confirm('التراجع عن كل التعديلات غير المحفوظة في هذه الصفحة؟')) return;
    var page = state.page;
    state.dirty = false;
    state.page = null;
    openPage(page);
  });

  $('#pagesNav').addEventListener('click', function (e) {
    var b = e.target.closest('[data-page]');
    if (b) openPage(b.dataset.page);
  });

  /* ---------------- contact settings ---------------- */
  var sform = $('#settingsForm');
  function fillSettings() {
    var s = Object.assign({}, state.defaults, state.content.settings || {});
    Object.keys(state.defaults).forEach(function (k) {
      if (sform.elements[k]) sform.elements[k].value = s[k] || '';
    });
  }
  sform.addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('#settingsError');
    err.textContent = '';
    var data = {};
    Object.keys(state.defaults).forEach(function (k) { if (sform.elements[k]) data[k] = sform.elements[k].value.trim(); });
    var bad = ['facebook', 'instagram', 'youtube', 'twitter', 'venmo', 'paypal', 'video'].filter(function (k) {
      return data[k] && !/^https?:\/\/\S+$/i.test(data[k]);
    });
    if (bad.length) { err.textContent = 'الروابط لازم تبدأ بـ https://'; sform.elements[bad[0]].focus(); return; }
    if (data.video && !/(youtube\.com|youtu\.be)\//i.test(data.video)) { err.textContent = 'رابط الفيديو لازم يكون من يوتيوب'; return; }
    KA.api('settings_save', { settings: data }).then(function (j) {
      state.content = j.content;
      fillSettings();
      KA.toast('تم حفظ بيانات التواصل ✓');
    }).catch(function (ex) { err.textContent = ex.message; });
  });

  /* ---------------- top navigation ---------------- */
  function showView(view) {
    if (state.view === 'pages' && view !== 'pages' && !confirmLeave()) return;
    if (view !== 'pages') { state.dirty = false; }
    state.view = view;
    $$('#mainNav button').forEach(function (b) { b.classList.toggle('active', b.dataset.view === view); });
    $('#eventsView').hidden = view !== 'events';
    $('#pagesView').hidden = view !== 'pages';
    $('#settingsView').hidden = view !== 'settings';
    if (view === 'pages' && !state.page) openPage('index');
    if (view === 'settings') fillSettings();
    try { sessionStorage.setItem('kaView', view); } catch (err) { /* private mode */ }
  }
  $('#mainNav').addEventListener('click', function (e) {
    var b = e.target.closest('[data-view]');
    if (b && b.dataset.view !== state.view) showView(b.dataset.view);
  });

  window.addEventListener('beforeunload', function (e) {
    if (state.dirty || state.uploads) { e.preventDefault(); e.returnValue = ''; }
  });

  document.addEventListener('ka:ready', function () {
    KA.api('content').then(function (j) {
      state.content = j.content;
      state.pages = j.pages;
      state.defaults = j.default_settings;
      renderNav();
      var v = 'events';
      try { v = sessionStorage.getItem('kaView') || 'events'; } catch (err) { /* ignore */ }
      state.view = 'events';
      if (v !== 'events') showView(v);
    }).catch(function (ex) { KA.toast(ex.message, true); });
  });
})();
