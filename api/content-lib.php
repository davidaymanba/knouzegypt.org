<?php
/**
 * Knouz – site content managed from the admin panel.
 *
 * The HTML pages stay the source of the layout and default content. Edits
 * made in the admin panel live in data/content.json and are applied to the
 * page on the way out (render.php), so code deploys never overwrite them.
 *
 * Hooks in the HTML:
 *   data-i18n="key"            text (Arabic in HTML, both languages via translations)
 *   data-i18n-placeholder=""   input placeholder
 *   data-edit-img="key"        a single image
 *   data-edit-gallery="key"    a photo grid (<figure><img>[<figcaption>]</figure>…)
 *   data-set="phone|email|instapay"            text from the site settings
 *   data-set-href="facebook|…"                  link from the site settings
 *   data-set-wa                                 WhatsApp button
 *   data-set-video                              home page YouTube video
 */

if (!defined('KNOUZ_APP')) {
    http_response_code(403);
    exit;
}

define('KNOUZ_CONTENT_FILE', KNOUZ_DATA . '/content.json');

const KNOUZ_PAGES = [
    'index' => 'الرئيسية',
    'about' => 'من نحن',
    'vision' => 'رؤيتنا',
    'values' => 'مبادئنا',
    'services' => 'خدماتنا',
    'children' => 'خدمات الأطفال',
    'women' => 'خدمات السيدات',
    'servants' => 'خدمات الخدام',
    'activities' => 'الأنشطة والفعاليات',
    'contact' => 'تواصل معنا',
];

function knouz_default_settings()
{
    return [
        'phone' => '01228483723',
        'email' => 'knouzministry@gmail.com',
        'whatsapp' => '201228483723',
        'instapay' => '01228483723',
        'facebook' => 'https://www.facebook.com/share/1D9j5HsZWC/',
        'instagram' => '',
        'youtube' => 'https://www.youtube.com/@knouzministry',
        'twitter' => '',
        'venmo' => 'https://venmo.com/u/Knouz',
        'paypal' => 'https://www.paypal.com/donate/?hosted_button_id=Z3DZ8TVL3PLT6',
        'video' => 'https://www.youtube.com/watch?v=cbjfbwX0FgQ',
    ];
}

function knouz_read_content()
{
    $c = is_file(KNOUZ_CONTENT_FILE) ? json_decode((string)file_get_contents(KNOUZ_CONTENT_FILE), true) : null;
    $c = is_array($c) ? $c : [];
    foreach (['text', 'images', 'galleries', 'seo', 'settings'] as $k) {
        if (!isset($c[$k]) || !is_array($c[$k])) {
            $c[$k] = [];
        }
    }
    return $c;
}

/** Read-modify-write content.json under a lock, with a daily backup. */
function knouz_update_content(callable $fn)
{
    knouz_ensure_dirs();
    $lock = fopen(KNOUZ_DATA . '/content.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) {
        knouz_json(['error' => 'تعذر حفظ البيانات، حاول مرة أخرى'], 500);
    }
    $old = knouz_read_content();
    $new = $fn($old);
    $json = json_encode($new, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    $tmp = KNOUZ_CONTENT_FILE . '.tmp';
    if ($json === false || file_put_contents($tmp, $json) === false || !rename($tmp, KNOUZ_CONTENT_FILE)) {
        flock($lock, LOCK_UN);
        knouz_json(['error' => 'تعذر حفظ البيانات (صلاحيات الكتابة على مجلد data)'], 500);
    }
    $backup = KNOUZ_DATA . '/content-backup-' . date('Y-m-d') . '.json';
    if (!is_file($backup)) {
        @copy(KNOUZ_CONTENT_FILE, $backup);
        foreach (glob(KNOUZ_DATA . '/content-backup-*.json') ?: [] as $f) {
            if (filemtime($f) < time() - 30 * 86400) {
                @unlink($f);
            }
        }
    }
    // Remove site uploads that are no longer used anywhere.
    $before = knouz_content_files($old);
    $after = knouz_content_files($new);
    foreach (array_diff($before, $after) as $f) {
        if (strpos($f, 'uploads/site/') === 0 && knouz_media_path($f) && is_file(KNOUZ_ROOT . '/' . $f)) {
            @unlink(KNOUZ_ROOT . '/' . $f);
        }
    }
    flock($lock, LOCK_UN);
    fclose($lock);
    return $new;
}

function knouz_content_files(array $c)
{
    $files = [];
    foreach ($c['images'] as $img) {
        $files[] = $img['src'] ?? '';
    }
    foreach ($c['galleries'] as $items) {
        foreach ($items as $it) {
            $files[] = $it['src'] ?? '';
        }
    }
    return array_values(array_unique(array_filter($files)));
}

/** Image path: an upload of ours or one of the site's original media files. */
function knouz_site_image($v)
{
    $v = knouz_str($v, 300);
    if (knouz_media_path($v)) {
        return $v;
    }
    if (strpos($v, '..') === false && preg_match('#^media/[A-Za-z0-9%/_\-. ]+\.(jpe?g|png|webp|gif)$#i', $v)) {
        return $v;
    }
    return '';
}

function knouz_clean_image($in)
{
    if (!is_array($in)) {
        return null;
    }
    $src = knouz_site_image($in['src'] ?? '');
    if ($src === '') {
        return null;
    }
    return [
        'src' => $src,
        'alt' => knouz_str($in['alt'] ?? '', 300),
        'w' => max(0, min(10000, (int)($in['w'] ?? 0))),
        'h' => max(0, min(10000, (int)($in['h'] ?? 0))),
    ];
}

function knouz_clean_settings($in)
{
    $d = knouz_default_settings();
    $out = [];
    foreach ($d as $k => $_) {
        $v = knouz_str(is_array($in) ? ($in[$k] ?? '') : '', 500);
        if (in_array($k, ['phone', 'instapay'], true)) {
            $v = preg_replace('/[^0-9+ ]/', '', $v);
        } elseif ($k === 'whatsapp') {
            $v = preg_replace('/\D/', '', $v);
            if (preg_match('/^0\d{10}$/', $v)) {
                $v = '2' . $v; // Egyptian local number -> international
            }
        } elseif ($k === 'email') {
            $v = filter_var($v, FILTER_VALIDATE_EMAIL) ? $v : '';
        } else {
            $v = knouz_url($v);
        }
        $out[$k] = $v;
    }
    return $out;
}

function knouz_settings(array $content)
{
    return array_merge(knouz_default_settings(), $content['settings'] ?? []);
}

function knouz_youtube_id($url)
{
    return preg_match('#(?:youtube(?:-nocookie)?\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/)|youtu\.be/)([\w-]{11})#i', (string)$url, $m) ? $m[1] : '';
}

/* ------------------------------------------------------------------ render */

function knouz_h($s)
{
    return htmlspecialchars((string)$s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** Set (or add) one attribute on a single HTML start tag. */
function knouz_set_attr($tag, $name, $value)
{
    $attr = $name . '="' . knouz_h($value) . '"';
    $re = '/\s' . preg_quote($name, '/') . '="[^"]*"/i';
    if (preg_match($re, $tag)) {
        return preg_replace($re, ' ' . str_replace(['\\', '$'], ['\\\\', '\\$'], $attr), $tag, 1);
    }
    return preg_replace('/\s*(\/?)>$/', ' ' . str_replace(['\\', '$'], ['\\\\', '\\$'], $attr) . '$1>', $tag, 1);
}

function knouz_render_html($page, $html, array $c)
{
    $text = $c['text'];

    // Text (Arabic is what the HTML carries; the client applies both languages).
    $html = preg_replace_callback(
        '/(<([a-z][a-z0-9]*)\b[^>]*\sdata-i18n="([A-Za-z0-9_]+)"[^>]*>)([^<]*)(<\/\2>)/i',
        function ($m) use ($text) {
            $v = $text[$m[3]]['ar'] ?? '';
            return $v !== '' ? $m[1] . knouz_h($v) . $m[5] : $m[0];
        },
        $html
    );
    $html = preg_replace_callback(
        '/<(?:input|textarea)\b[^>]*\sdata-i18n-placeholder="([A-Za-z0-9_]+)"[^>]*>/i',
        function ($m) use ($text) {
            $v = $text[$m[1]]['ar'] ?? '';
            return $v !== '' ? knouz_set_attr($m[0], 'placeholder', $v) : $m[0];
        },
        $html
    );

    // Single images.
    $images = $c['images'];
    $swapped = [];
    $html = preg_replace_callback('/<img\b[^>]*\sdata-edit-img="([A-Za-z0-9_-]+)"[^>]*>/i', function ($m) use ($images, &$swapped) {
        $img = $images[$m[1]] ?? null;
        if (!$img) {
            return $m[0];
        }
        if (preg_match('/\ssrc="([^"]*)"/i', $m[0], $old)) {
            $swapped[$old[1]] = $img['src'];
        }
        $tag = knouz_set_attr($m[0], 'src', $img['src']);
        $tag = knouz_set_attr($tag, 'alt', $img['alt']);
        if ($img['w'] && $img['h']) {
            $tag = knouz_set_attr($tag, 'width', $img['w']);
            $tag = knouz_set_attr($tag, 'height', $img['h']);
        }
        return $tag;
    }, $html);

    // Keep <link rel="preload"> hints pointing at the image actually shown.
    if ($swapped) {
        $html = preg_replace_callback('/<link\b[^>]*rel="preload"[^>]*>/i', function ($m) use ($swapped) {
            if (preg_match('/\shref="([^"]*)"/i', $m[0], $h) && isset($swapped[$h[1]])) {
                return knouz_set_attr($m[0], 'href', $swapped[$h[1]]);
            }
            return $m[0];
        }, $html);
    }

    // Photo galleries.
    $galleries = $c['galleries'];
    $html = preg_replace_callback('/(<div\b[^>]*\sdata-edit-gallery="([A-Za-z0-9_-]+)"[^>]*>)(.*?)(<\/div>)/is', function ($m) use ($galleries) {
        if (!isset($galleries[$m[2]])) {
            return $m[0];
        }
        $out = "\n";
        foreach ($galleries[$m[2]] as $it) {
            $out .= '        <figure><img src="' . knouz_h($it['src']) . '" alt="' . knouz_h($it['alt'] ?? '') . '"'
                . (!empty($it['w']) && !empty($it['h']) ? ' width="' . (int)$it['w'] . '" height="' . (int)$it['h'] . '"' : '')
                . ' loading="lazy" decoding="async">';
            if (($it['cap_ar'] ?? '') !== '' || ($it['cap_en'] ?? '') !== '') {
                $ar = ($it['cap_ar'] ?? '') !== '' ? $it['cap_ar'] : $it['cap_en'];
                $out .= '<figcaption data-cap-ar="' . knouz_h($ar) . '" data-cap-en="' . knouz_h($it['cap_en'] ?? '') . '">' . knouz_h($ar) . '</figcaption>';
            }
            $out .= "</figure>\n";
        }
        return $m[1] . $out . '      ' . $m[4];
    }, $html);

    // Site settings.
    $s = knouz_settings($c);
    $html = preg_replace_callback(
        '/(<([a-z][a-z0-9]*)\b[^>]*\sdata-set="([a-z]+)"[^>]*>)([^<]*)(<\/\2>)/i',
        function ($m) use ($s) {
            return isset($s[$m[3]]) && $s[$m[3]] !== '' ? $m[1] . knouz_h($s[$m[3]]) . $m[5] : $m[0];
        },
        $html
    );
    $html = preg_replace_callback('/<a\b[^>]*\sdata-set-href="([a-z]+)"[^>]*>/i', function ($m) use ($s) {
        if (!array_key_exists($m[1], $s)) {
            return $m[0];
        }
        if ($s[$m[1]] === '') {
            return knouz_set_attr(knouz_set_attr($m[0], 'href', '#'), 'style', 'display:none');
        }
        return knouz_set_attr($m[0], 'href', $s[$m[1]]);
    }, $html);
    if ($s['whatsapp'] !== '') {
        $html = preg_replace_callback('/<a\b[^>]*\sdata-set-wa\b[^>]*>/i', function ($m) use ($s) {
            return preg_replace('#wa\.me/\+?\d+#', 'wa.me/' . $s['whatsapp'], $m[0], 1);
        }, $html);
    }
    $vid = knouz_youtube_id($s['video']);
    if ($vid !== '') {
        $html = preg_replace_callback('/<div\b[^>]*\sdata-set-video\b[^>]*>/i', function ($m) use ($vid) {
            $tag = knouz_set_attr($m[0], 'data-video-id', $vid);
            if ($vid !== 'cbjfbwX0FgQ') {
                $tag = str_replace("url('media/yt-thumb.jpg')", "url('https://i.ytimg.com/vi/" . $vid . "/hqdefault.jpg')", $tag);
            }
            return $tag;
        }, $html);
    }

    // SEO title & description.
    $seo = $c['seo'][$page] ?? [];
    if (($seo['title'] ?? '') !== '') {
        $html = preg_replace_callback('/<title>.*?<\/title>/is', function () use ($seo) {
            return '<title>' . knouz_h($seo['title']) . '</title>';
        }, $html, 1);
        $html = preg_replace_callback('/<meta\s+(?:property|name)="(?:og:title|twitter:title)"[^>]*>/i', function ($m) use ($seo) {
            return knouz_set_attr($m[0], 'content', $seo['title']);
        }, $html);
    }
    if (($seo['description'] ?? '') !== '') {
        $html = preg_replace_callback('/<meta\s+(?:name|property)="(?:description|og:description|twitter:description)"[^>]*>/i', function ($m) use ($seo) {
            return knouz_set_attr($m[0], 'content', $seo['description']);
        }, $html);
    }

    // Hand the text overrides to the browser (both languages), just before main.js runs.
    $client = [];
    foreach ($text as $k => $v) {
        $e = array_filter(['ar' => $v['ar'] ?? '', 'en' => $v['en'] ?? ''], 'strlen');
        if ($e) {
            $client[$k] = $e;
        }
    }
    $inject = '<script>window.KNOUZ_TEXT=' . json_encode((object)$client, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) . ';</script>'
        . "\n  " . '<script src="js/content-apply.js?v=1.0.0" defer></script>' . "\n  ";
    $pos = strpos($html, '<script src="js/main.min.js');
    if ($pos !== false) {
        $html = substr($html, 0, $pos) . $inject . substr($html, $pos);
    }
    return $html;
}
