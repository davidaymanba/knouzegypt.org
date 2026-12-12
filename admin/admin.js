/* Knouz – Activities admin panel */
(function () {
  'use strict';

  var CATEGORIES = {
    conferences: 'المؤتمرات',
    trips: 'الرحلات',
    celebrations: 'الحفلات والاحتفالات',
    servants: 'لقاءات وتدريبات الخدام',
    women: 'لقاءات السيدات',
    development: 'مجموعات التنمية'
  };
  var STATUSES = { active: 'نشط', closed: 'انتهى التسجيل', ended: 'انتهى الحدث' };
  var MAX_IMAGE_SIDE = 2000;

  var state = { csrf: '', maxUpload: 0, events: [], view: 'all', cat: '', q: '', editing: null, uploads: 0 };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------------- helpers ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function media(path) { return '../' + path; }
  function fmtDate(d) {
    if (!d) return '';
    try {
      return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d + 'T00:00:00'));
    } catch (e) { return d; }
  }
  function dateRange(e) {
    if (!e.date_start) return '';
    return e.date_end && e.date_end !== e.date_start ? fmtDate(e.date_start) + ' – ' + fmtDate(e.date_end) : fmtDate(e.date_start);
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function fmtSize(b) { return b >= 1048576 ? Math.round(b / 1048576) + ' ميجا' : Math.round(b / 1024) + ' ك.ب'; }

  var toastTimer;
  function toast(msg, isError) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 3200);
  }

  function api(action, data, method) {
    var opts = { method: method || (data ? 'POST' : 'GET'), credentials: 'same-origin', headers: { 'X-CSRF-Token': state.csrf } };
    if (data) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(data);
    }
    return fetch('api.php?action=' + action, opts).then(function (r) {
      return r.json().catch(function () { return { error: 'استجابة غير متوقعة من السيرفر' }; }).then(function (j) {
        if (r.status === 401 && j.auth === false && action !== 'login') { sessionExpired(); }
        if (!r.ok || j.error) { throw new Error(j.error || 'حدث خطأ'); }
        return j;
      });
    }, function () { throw new Error('تعذر الاتصال بالسيرفر، تأكد من الإنترنت'); });
  }

  /* ---------------- image resize before upload ---------------- */
  function shrinkImage(file) {
    return new Promise(function (resolve) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return resolve(file);
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var w = img.naturalWidth, h = img.naturalHeight;
        var scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(w, h));
        if (scale === 1 && file.size < 1.5 * 1048576) return resolve(file);
        var c = document.createElement('canvas');
        c.width = Math.round(w * scale);
        c.height = Math.round(h * scale);
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (blob) {
          if (!blob || blob.size >= file.size) return resolve(file);
          resolve(new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }));
        }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  // opts.target: 'site' for page images; opts.full: resolve with {path, w, h}
  function upload(file, onProgress, opts) {
    opts = opts || {};
    var prep = /^image\//.test(file.type) ? shrinkImage(file) : Promise.resolve(file);
    return prep.then(function (f) {
      if (state.maxUpload && f.size > state.maxUpload) {
        throw new Error('حجم الملف (' + fmtSize(f.size) + ') أكبر من المسموح على الاستضافة (' + fmtSize(state.maxUpload) + ')');
      }
      return new Promise(function (resolve, reject) {
        var fd = new FormData();
        fd.append('file', f);
        var xhr = new XMLHttpRequest();
        xhr.open('POST', 'api.php?action=upload' + (opts.target ? '&target=' + encodeURIComponent(opts.target) : ''));
        xhr.setRequestHeader('X-CSRF-Token', state.csrf);
        xhr.upload.onprogress = function (e) { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
        xhr.onload = function () {
          var j = {};
          try { j = JSON.parse(xhr.responseText); } catch (e) { j = { error: xhr.status === 413 ? 'حجم الملف أكبر من المسموح على الاستضافة' : 'فشل الرفع' }; }
          if (xhr.status >= 200 && xhr.status < 300 && j.path) resolve(opts.full ? j : j.path);
          else reject(new Error(j.error || 'فشل الرفع'));
        };
        xhr.onerror = function () { reject(new Error('انقطع الاتصال أثناء الرفع')); };
        xhr.send(fd);
      });
    });
  }

  function trackUpload(p) {
    state.uploads++;
    updateSaveBtn();
    return p.then(function (v) { state.uploads--; updateSaveBtn(); return v; },
      function (e) { state.uploads--; updateSaveBtn(); throw e; });
  }
  function updateSaveBtn() {
    var b = $('#saveBtn');
    b.disabled = state.uploads > 0;
    b.innerHTML = state.uploads > 0 ? '<i class="fas fa-spinner fa-spin"></i> جاري رفع ' + state.uploads + ' ملف…' : '<i class="fas fa-save"></i> حفظ';
  }

  /* ---------------- auth ---------------- */
  // The server session ended: get a fresh token, then ask for the password again.
  function sessionExpired() {
    fetch('api.php?action=session', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) {
      state.csrf = s.csrf;
      showAuth(!!s.setup);
      $('#authError').textContent = 'انتهت الجلسة، سجّل الدخول مرة أخرى';
    }, function () { showAuth(false); });
  }

  var setupMode = false;
  function showAuth(setup) {
    setupMode = setup;
    $('#appView').hidden = true;
    closeDrawer('#editor'); closeDrawer('#pwDialog');
    $('#authView').hidden = false;
    $('#authConfirmWrap').hidden = !setup;
    $('#authConfirm').required = setup;
    $('#authPassword').setAttribute('autocomplete', setup ? 'new-password' : 'current-password');
    $('#authHint').textContent = setup ? 'أول استخدام: أنشئ كلمة مرور للوحة التحكم (8 أحرف على الأقل). احتفظ بها في مكان آمن.' : 'ادخل كلمة المرور للمتابعة';
    $('#authSubmit').textContent = setup ? 'إنشاء كلمة المرور والدخول' : 'دخول';
    $('#authError').textContent = '';
    $('#authPassword').value = '';
    $('#authPassword').focus();
  }

  $('#authForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var pw = $('#authPassword').value;
    var err = $('#authError');
    err.textContent = '';
    if (setupMode) {
      if (pw.length < 8) { err.textContent = 'كلمة المرور يجب أن تكون 8 أحرف على الأقل'; return; }
      if (pw !== $('#authConfirm').value) { err.textContent = 'كلمتا المرور غير متطابقتين'; return; }
    }
    var btn = $('#authSubmit');
    btn.disabled = true;
    api(setupMode ? 'setup' : 'login', { password: pw }).then(function () {
      return boot();
    }).catch(function (ex) { err.textContent = ex.message; }).then(function () { btn.disabled = false; });
  });

  $('#logoutBtn').addEventListener('click', function () {
    api('logout', {}).catch(function () {}).then(function () { return boot(); });
  });

  /* ---------------- password ---------------- */
  $('#pwBtn').addEventListener('click', function () {
    $('#pwForm').reset();
    $('#pwError').textContent = '';
    openDrawer('#pwDialog');
  });
  $('#pwForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    if (f.new.value !== f.confirm.value) { $('#pwError').textContent = 'كلمتا المرور غير متطابقتين'; return; }
    api('password', { current: f.current.value, new: f.new.value }).then(function () {
      closeDrawer('#pwDialog');
      toast('تم تغيير كلمة المرور');
    }).catch(function (ex) { $('#pwError').textContent = ex.message; });
  });

  /* ---------------- list ---------------- */
  function isUpcoming(e) { return e.announce && e.status !== 'ended'; }

  function renderStats() {
    var ev = state.events;
    var up = ev.filter(function (e) { return e.published && isUpcoming(e); }).length;
    var albums = ev.filter(function (e) { return e.published && !isUpcoming(e); }).length;
    var photos = ev.reduce(function (n, e) { return n + e.photos.length; }, 0);
    var hidden = ev.filter(function (e) { return !e.published; }).length;
    $('#stats').innerHTML =
      '<div class="stat"><b>' + up + '</b><span>إعلانات قادمة ظاهرة</span></div>' +
      '<div class="stat"><b>' + albums + '</b><span>ألبومات وأرشيف</span></div>' +
      '<div class="stat"><b>' + photos + '</b><span>صورة مرفوعة</span></div>' +
      '<div class="stat"><b>' + hidden + '</b><span>مخفي عن الزوار</span></div>';
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return state.events.filter(function (e) {
      if (state.view === 'upcoming' && !(e.published && isUpcoming(e))) return false;
      if (state.view === 'archive' && !(e.published && !isUpcoming(e))) return false;
      if (state.view === 'hidden' && e.published) return false;
      if (state.cat && e.category !== state.cat) return false;
      if (q && (e.title + ' ' + e.title_en + ' ' + e.location).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  function thumbOf(e) {
    return e.cover || e.poster || (e.photos[0] && e.photos[0].src) || '';
  }

  function renderList() {
    renderStats();
    var list = filtered();
    var box = $('#list');
    if (!state.events.length) {
      box.innerHTML = '<div class="empty"><i class="fas fa-calendar-plus"></i><strong>لا توجد فعاليات بعد</strong><p>ابدأ بإضافة إعلان فعالية قادمة أو ألبوم لفعالية سابقة.</p></div>';
      return;
    }
    if (!list.length) {
      box.innerHTML = '<div class="empty"><i class="fas fa-search"></i>لا توجد نتائج مطابقة</div>';
      return;
    }
    var t = today();
    box.innerHTML = list.map(function (e) {
      var thumb = thumbOf(e);
      var badges = '<span class="badge badge-cat">' + esc(CATEGORIES[e.category] || '') + '</span>';
      if (isUpcoming(e)) badges += '<span class="badge badge-up"><i class="fas fa-bullhorn"></i> في الإعلانات القادمة</span>';
      else badges += '<span class="badge"><i class="fas fa-images"></i> في الألبومات</span>';
      if (!e.published) badges += '<span class="badge"><i class="fas fa-eye-slash"></i> مخفي</span>';
      var last = e.date_end || e.date_start;
      if (isUpcoming(e) && last && last < t) badges += '<span class="badge badge-warn"><i class="fas fa-exclamation-triangle"></i> التاريخ عدى – غيّر الحالة إلى «انتهى الحدث»</span>';
      if (e.status === 'ended' && !e.photos.length && !e.videos.length) badges += '<span class="badge badge-warn"><i class="fas fa-camera"></i> لم تُضف صور بعد</span>';

      var meta = [];
      if (e.date_start) meta.push('<span><i class="far fa-calendar"></i>' + esc(dateRange(e)) + '</span>');
      if (e.location) meta.push('<span><i class="fas fa-map-marker-alt"></i>' + esc(e.location) + '</span>');
      if (e.photos.length) meta.push('<span><i class="far fa-images"></i>' + e.photos.length + ' صورة</span>');
      if (e.videos.length) meta.push('<span><i class="fas fa-video"></i>' + e.videos.length + ' فيديو</span>');

      var statusSel = '<select data-act="status" data-id="' + e.id + '" class="sel-' + e.status + '" aria-label="الحالة">' +
        Object.keys(STATUSES).map(function (k) {
          return '<option value="' + k + '"' + (k === e.status ? ' selected' : '') + '>' + STATUSES[k] + '</option>';
        }).join('') + '</select>';

      var toAlbum = isUpcoming(e)
        ? '<button type="button" class="btn btn-secondary btn-sm" data-act="album" data-id="' + e.id + '"><i class="fas fa-images"></i> تحويل لألبوم</button>'
        : '<button type="button" class="btn btn-secondary btn-sm" data-act="photos" data-id="' + e.id + '"><i class="fas fa-plus"></i> إضافة صور</button>';

      return '<article class="item' + (e.published ? '' : ' is-hidden') + '">' +
        '<div class="item-thumb">' + (thumb ? '<img src="' + esc(media(thumb)) + '" alt="" loading="lazy" />' : '<i class="far fa-image"></i>') + '</div>' +
        '<div class="item-info"><h3>' + esc(e.title) + '</h3><div class="item-meta">' + meta.join('') + '</div><div class="badges">' + badges + '</div></div>' +
        '<div class="item-actions">' + statusSel +
          '<div class="row"><button type="button" class="btn btn-ghost btn-sm" data-act="edit" data-id="' + e.id + '"><i class="fas fa-pen"></i> تعديل</button>' + toAlbum + '</div>' +
          '<div class="row"><button type="button" class="btn btn-ghost btn-sm" data-act="publish" data-id="' + e.id + '">' + (e.published ? '<i class="fas fa-eye-slash"></i> إخفاء' : '<i class="fas fa-eye"></i> إظهار') + '</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-act="delete" data-id="' + e.id + '"><i class="fas fa-trash"></i> حذف</button></div>' +
        '</div></article>';
    }).join('');
  }

  function findEvent(id) {
    for (var i = 0; i < state.events.length; i++) if (state.events[i].id === id) return state.events[i];
    return null;
  }
  function replaceEvent(ev) {
    var found = false;
    state.events = state.events.map(function (e) { if (e.id === ev.id) { found = true; return ev; } return e; });
    if (!found) state.events.unshift(ev);
  }

  function quick(id, data, msg) {
    data.id = id;
    return api('quick', data).then(function (j) {
      replaceEvent(j.event);
      renderList();
      toast(msg);
    }).catch(function (ex) { toast(ex.message, true); renderList(); });
  }

  $('#list').addEventListener('change', function (e) {
    var sel = e.target.closest('[data-act="status"]');
    if (!sel) return;
    var msg = sel.value === 'ended' ? 'تم – انتقلت الفعالية إلى الألبومات' : 'تم تحديث الحالة إلى «' + STATUSES[sel.value] + '»';
    quick(sel.dataset.id, { status: sel.value }, msg);
  });

  $('#list').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var ev = findEvent(btn.dataset.id);
    if (!ev) return;
    switch (btn.dataset.act) {
      case 'edit': openEditor(ev); break;
      case 'album':
        if (confirm('تحويل «' + ev.title + '» إلى ألبوم؟\nستتغير حالته إلى «انتهى الحدث» ويختفي من الإعلانات القادمة ويظهر في ألبومات قسم «' + CATEGORIES[ev.category] + '».')) {
          var copy = JSON.parse(JSON.stringify(ev));
          copy.status = 'ended';
          openEditor(copy, true);
          toast('أضف صور الفعالية ثم اضغط حفظ');
        }
        break;
      case 'photos': openEditor(ev, true); break;
      case 'publish':
        quick(ev.id, { published: !ev.published }, ev.published ? 'تم إخفاء الفعالية عن الزوار' : 'الفعالية ظاهرة الآن للزوار');
        break;
      case 'delete':
        if (confirm('حذف «' + ev.title + '» نهائيًا مع كل صوره وفيديوهاته؟\nلا يمكن التراجع.')) {
          api('delete', { id: ev.id }).then(function () {
            state.events = state.events.filter(function (x) { return x.id !== ev.id; });
            renderList();
            toast('تم الحذف');
          }).catch(function (ex) { toast(ex.message, true); });
        }
        break;
    }
  });

  $('#viewTabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-view]');
    if (!b) return;
    $$('#viewTabs button').forEach(function (x) { x.classList.toggle('active', x === b); });
    state.view = b.dataset.view;
    renderList();
  });
  $('#catFilter').addEventListener('change', function (e) { state.cat = e.target.value; renderList(); });
  $('#searchBox').addEventListener('input', function (e) { state.q = e.target.value; renderList(); });

  /* ---------------- editor ---------------- */
  var form = $('#editorForm');
  var draft = null;

  function blankEvent(kind) {
    var album = kind === 'album';
    return {
      id: '', category: state.cat || 'conferences', status: album ? 'ended' : 'active', announce: !album, published: true,
      title: '', title_en: '', date_start: '', date_end: '', time: '', location: '', summary: '', details: '', details_en: '',
      price: '', registration: '', register_url: '', contact_phone: '', poster: '', cover: '', photos: [], videos: []
    };
  }

  function openDrawer(sel) {
    $(sel).hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeDrawer(sel) {
    $(sel).hidden = true;
    if ($('#editor').hidden && $('#pwDialog').hidden) document.body.style.overflow = '';
  }
  $$('.drawer').forEach(function (d) {
    d.addEventListener('click', function (e) {
      if (e.target.closest('[data-close]')) {
        if (d.id === 'editor' && !confirmDiscard()) return;
        closeDrawer('#' + d.id);
      }
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('#pwDialog').hidden) closeDrawer('#pwDialog');
    else if (!$('#editor').hidden && confirmDiscard()) closeDrawer('#editor');
  });

  var dirty = false;
  form.addEventListener('input', function () { dirty = true; });
  function confirmDiscard() {
    if (state.uploads > 0) return confirm('لا يزال هناك ملفات جاري رفعها. هل تريد الإغلاق؟');
    return !dirty || confirm('هناك تعديلات لم تُحفظ. هل تريد الإغلاق بدون حفظ؟');
  }
  window.addEventListener('beforeunload', function (e) {
    if (!$('#editor').hidden && (dirty || state.uploads)) { e.preventDefault(); e.returnValue = ''; }
  });

  function openEditor(ev, focusAlbum) {
    draft = JSON.parse(JSON.stringify(ev));
    dirty = !!focusAlbum && ev.status !== (findEvent(ev.id) || {}).status;
    $('#editorTitle').textContent = ev.id ? 'تعديل: ' + ev.title : (ev.announce ? 'إعلان فعالية قادمة' : 'ألبوم فعالية سابقة');
    $('#editorError').textContent = '';
    ['title', 'title_en', 'date_start', 'date_end', 'time', 'location', 'summary', 'details', 'details_en', 'price', 'registration', 'register_url', 'contact_phone'].forEach(function (k) {
      form.elements[k].value = draft[k] || '';
    });
    form.elements.category.value = draft.category;
    form.elements.announce.checked = !!draft.announce;
    form.elements.published.checked = !!draft.published;
    $$('input[name="status"]', form).forEach(function (r) { r.checked = r.value === draft.status; });
    renderSingle('poster');
    renderSingle('cover');
    renderPhotos();
    renderVideos();
    state.uploads = 0;
    updateSaveBtn();
    openDrawer('#editor');
    var body = $('.drawer-body', form);
    body.scrollTop = 0;
    if (focusAlbum) setTimeout(function () { $('#albumCard').scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
    else if (!ev.id) setTimeout(function () { form.elements.title.focus(); }, 60);
  }

  $$('[data-new]').forEach(function (b) {
    b.addEventListener('click', function () { openEditor(blankEvent(b.dataset.new)); });
  });

  /* poster / cover */
  function renderSingle(key) {
    var box = $('[data-media="' + key + '"]', form);
    var path = draft[key];
    box.innerHTML = (path ? '<img class="preview" src="' + esc(media(path)) + '" alt="" />' : '<div class="empty-prev"><i class="far fa-image"></i></div>') +
      '<div class="btns"><label class="btn btn-ghost btn-sm"><i class="fas fa-upload"></i> ' + (path ? 'تغيير الصورة' : 'رفع صورة') +
      '<input type="file" accept="image/*" hidden /></label>' +
      (path ? '<button type="button" class="btn btn-danger btn-sm" data-remove><i class="fas fa-times"></i> إزالة</button>' : '') + '</div>';
    $('input[type=file]', box).addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      box.querySelector('.btns').innerHTML = '<span class="hint"><i class="fas fa-spinner fa-spin"></i> جاري الرفع…</span>';
      trackUpload(upload(file)).then(function (p) {
        draft[key] = p; dirty = true; renderSingle(key);
      }).catch(function (ex) { toast(ex.message, true); renderSingle(key); });
    });
    var rm = $('[data-remove]', box);
    if (rm) rm.addEventListener('click', function () { draft[key] = ''; dirty = true; renderSingle(key); });
  }

  /* photos */
  function renderPhotos() {
    var grid = $('#photoGrid');
    var pending = $$('.ph.uploading, .ph.failed', grid);
    grid.innerHTML = draft.photos.map(function (p, i) {
      var isCover = draft.cover ? draft.cover === p.src : i === 0;
      return '<div class="ph' + (isCover ? ' is-cover' : '') + '" data-i="' + i + '">' +
        '<img src="' + esc(media(p.src)) + '" alt="" loading="lazy" />' +
        (isCover ? '<span class="ph-tag">الغلاف</span>' : '') +
        '<div class="ph-tools">' +
          '<span><button type="button" data-ph="prev" title="تقديم"><i class="fas fa-arrow-right"></i></button> ' +
          '<button type="button" data-ph="next" title="تأخير"><i class="fas fa-arrow-left"></i></button></span>' +
          '<span><button type="button" data-ph="cover" title="اجعلها الغلاف"><i class="fas fa-star"></i></button> ' +
          '<button type="button" class="del" data-ph="del" title="حذف"><i class="fas fa-trash"></i></button></span>' +
        '</div></div>';
    }).join('');
    pending.forEach(function (n) { grid.appendChild(n); });
    $('#photoCount').textContent = draft.photos.length ? '(' + draft.photos.length + ' صورة)' : '';
  }

  $('#photoGrid').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-ph]');
    if (!b) return;
    var i = +b.closest('.ph').dataset.i;
    var ph = draft.photos;
    switch (b.dataset.ph) {
      case 'prev': if (i > 0) ph.splice(i - 1, 0, ph.splice(i, 1)[0]); break;
      case 'next': if (i < ph.length - 1) ph.splice(i + 1, 0, ph.splice(i, 1)[0]); break;
      case 'cover': draft.cover = ph[i].src; renderSingle('cover'); break;
      case 'del':
        if (draft.cover === ph[i].src) { draft.cover = ''; renderSingle('cover'); }
        ph.splice(i, 1);
        break;
    }
    dirty = true;
    renderPhotos();
  });

  function addPhotos(files) {
    files = Array.prototype.filter.call(files, function (f) { return /^image\//.test(f.type); });
    if (!files.length) return;
    var grid = $('#photoGrid');
    var queue = files.map(function (f) {
      var node = document.createElement('div');
      node.className = 'ph uploading';
      node.innerHTML = '<span>في الانتظار</span><span class="bar" style="width:0"></span>';
      grid.appendChild(node);
      return { file: f, node: node };
    });
    var idx = 0;
    function next() {
      if (idx >= queue.length) return Promise.resolve();
      var job = queue[idx++];
      job.node.firstChild.textContent = 'جاري الرفع';
      return trackUpload(upload(job.file, function (p) { job.node.lastChild.style.width = Math.round(p * 100) + '%'; }))
        .then(function (path) {
          job.node.remove();
          draft.photos.push({ src: path, caption: '' });
          dirty = true;
          renderPhotos();
        }, function (ex) {
          job.node.className = 'ph failed';
          job.node.textContent = job.file.name + ': ' + ex.message;
          job.node.title = 'اضغط للإخفاء';
          job.node.addEventListener('click', function () { job.node.remove(); });
        }).then(next);
    }
    // three parallel uploads
    next(); next(); next();
  }

  $('#photoInput').addEventListener('change', function (e) { addPhotos(e.target.files); e.target.value = ''; });
  var drop = $('#photoDrop');
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('drag'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('drag'); }); });
  drop.addEventListener('drop', function (e) { addPhotos(e.dataTransfer.files); });

  /* videos */
  function renderVideos() {
    $('#videoList').innerHTML = draft.videos.map(function (v, i) {
      return '<li data-i="' + i + '"><i class="fas ' + (v.type === 'file' ? 'fa-file-video' : 'fa-play-circle') + '"></i>' +
        '<span class="v-src">' + esc(v.type === 'file' ? v.src.split('/').pop() : v.src) + '</span>' +
        '<input type="text" data-vtitle placeholder="عنوان الفيديو (اختياري)" value="' + esc(v.title) + '" />' +
        '<button type="button" class="icon-btn" data-vdel aria-label="حذف"><i class="fas fa-trash" style="color:var(--red)"></i></button></li>';
    }).join('');
    $('#videoHint').textContent = 'يُفضّل رفع الفيديوهات على يوتيوب ولصق الرابط هنا (أسرع للزوار).' +
      (state.maxUpload ? ' أقصى حجم لرفع فيديو مباشر: ' + fmtSize(state.maxUpload) + '.' : '');
  }
  $('#videoList').addEventListener('input', function (e) {
    if (!e.target.matches('[data-vtitle]')) return;
    draft.videos[+e.target.closest('li').dataset.i].title = e.target.value;
  });
  $('#videoList').addEventListener('click', function (e) {
    if (!e.target.closest('[data-vdel]')) return;
    draft.videos.splice(+e.target.closest('li').dataset.i, 1);
    dirty = true;
    renderVideos();
  });
  $('#videoAddBtn').addEventListener('click', function () {
    var input = $('#videoUrl');
    var url = input.value.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) { toast('الصق رابط فيديو صحيح يبدأ بـ https://', true); return; }
    draft.videos.push({ type: 'link', src: url, title: '' });
    input.value = '';
    dirty = true;
    renderVideos();
  });
  $('#videoUrl').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('#videoAddBtn').click(); } });
  $('#videoInput').addEventListener('change', function (e) {
    var file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    toast('جاري رفع الفيديو…');
    trackUpload(upload(file)).then(function (p) {
      draft.videos.push({ type: 'file', src: p, title: '' });
      dirty = true;
      renderVideos();
      toast('تم رفع الفيديو');
    }).catch(function (ex) { toast(ex.message, true); });
  });

  /* save */
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (state.uploads > 0) return;
    var err = $('#editorError');
    err.textContent = '';
    ['title', 'title_en', 'date_start', 'date_end', 'time', 'location', 'summary', 'details', 'details_en', 'price', 'registration', 'register_url', 'contact_phone'].forEach(function (k) {
      draft[k] = form.elements[k].value.trim();
    });
    draft.category = form.elements.category.value;
    draft.announce = form.elements.announce.checked;
    draft.published = form.elements.published.checked;
    var st = $('input[name="status"]:checked', form);
    draft.status = st ? st.value : 'active';

    if (!draft.title) { err.textContent = 'اكتب اسم الفعالية'; form.elements.title.focus(); return; }
    if (draft.date_end && draft.date_start && draft.date_end < draft.date_start) { err.textContent = 'تاريخ النهاية قبل تاريخ البداية'; return; }
    if (draft.register_url && !/^https?:\/\//i.test(draft.register_url)) { err.textContent = 'رابط التسجيل يجب أن يبدأ بـ https://'; return; }

    var btn = $('#saveBtn');
    btn.disabled = true;
    api('save', { event: draft }).then(function (j) {
      replaceEvent(j.event);
      state.events.sort(function (a, b) {
        var da = a.date_start || a.created_at.slice(0, 10), db = b.date_start || b.created_at.slice(0, 10);
        return da === db ? (b.created_at > a.created_at ? 1 : -1) : (db > da ? 1 : -1);
      });
      dirty = false;
      closeDrawer('#editor');
      renderList();
      var where = !j.event.published ? 'محفوظة كمخفية' : (isUpcoming(j.event) ? 'ظاهرة في الإعلانات القادمة' : 'ظاهرة في ألبومات ' + CATEGORIES[j.event.category]);
      toast('تم الحفظ ✓ – ' + where);
    }).catch(function (ex) { err.textContent = ex.message; }).then(function () { btn.disabled = false; updateSaveBtn(); });
  });

  /* ---------------- boot ---------------- */
  function fillCategories() {
    var opts = Object.keys(CATEGORIES).map(function (k) { return '<option value="' + k + '">' + CATEGORIES[k] + '</option>'; }).join('');
    $('#fCategory').innerHTML = opts;
    $('#catFilter').innerHTML = '<option value="">كل الأقسام</option>' + opts;
  }

  function boot() {
    return api('session').then(function (s) {
      state.csrf = s.csrf;
      state.maxUpload = s.max_upload || 0;
      if (!s.auth) { showAuth(!!s.setup); return; }
      $('#authView').hidden = true;
      $('#appView').hidden = false;
      return api('list').then(function (j) {
        state.events = j.events || [];
        renderList();
        document.dispatchEvent(new CustomEvent('ka:ready'));
      });
    }).catch(function (ex) {
      document.body.innerHTML = '<div class="empty" style="margin:2rem">' + esc(ex.message) + '<br><small>تأكد أن الاستضافة تدعم PHP.</small></div>';
    });
  }

  // Shared helpers for pages.js
  window.KA = { api: api, upload: upload, toast: toast, esc: esc, fmtSize: fmtSize, shrinkImage: shrinkImage };

  fillCategories();
  boot();
})();
