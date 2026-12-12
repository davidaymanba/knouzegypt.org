<?php
/**
 * Knouz – Activities & Events: shared storage and helpers.
 * Data lives in /data (blocked from the web), uploads in /uploads.
 */

if (!defined('KNOUZ_APP')) {
    http_response_code(403);
    exit;
}

define('KNOUZ_ROOT', dirname(__DIR__));
define('KNOUZ_DATA', KNOUZ_ROOT . '/data');
define('KNOUZ_UPLOADS', KNOUZ_ROOT . '/uploads');
define('KNOUZ_EVENTS_FILE', KNOUZ_DATA . '/events.json');
define('KNOUZ_CONFIG_FILE', KNOUZ_DATA . '/config.php');

const KNOUZ_CATEGORIES = ['conferences', 'trips', 'celebrations', 'servants', 'women', 'development'];
const KNOUZ_STATUSES = ['active', 'closed', 'ended'];

function knouz_json($data, $code = 200)
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function knouz_ensure_dirs()
{
    foreach ([KNOUZ_DATA, KNOUZ_UPLOADS] as $dir) {
        if (!is_dir($dir)) {
            @mkdir($dir, 0755, true);
        }
    }
}

/** Read all events (never throws; empty list when missing). */
function knouz_read_events()
{
    if (!is_file(KNOUZ_EVENTS_FILE)) {
        return [];
    }
    $fh = fopen(KNOUZ_EVENTS_FILE, 'r');
    if (!$fh) {
        return [];
    }
    flock($fh, LOCK_SH);
    $raw = stream_get_contents($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

/**
 * Read-modify-write the events list under an exclusive lock.
 * $fn receives the list and returns the new list.
 */
function knouz_update_events(callable $fn)
{
    knouz_ensure_dirs();
    $lock = fopen(KNOUZ_DATA . '/events.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) {
        knouz_json(['error' => 'تعذر حفظ البيانات، حاول مرة أخرى'], 500);
    }
    $events = knouz_read_events();
    $result = $fn($events);
    $tmp = KNOUZ_EVENTS_FILE . '.tmp';
    $json = json_encode(array_values($result['events']), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if ($json === false || file_put_contents($tmp, $json) === false || !rename($tmp, KNOUZ_EVENTS_FILE)) {
        flock($lock, LOCK_UN);
        fclose($lock);
        knouz_json(['error' => 'تعذر حفظ البيانات (صلاحيات الكتابة على مجلد data)'], 500);
    }
    // Keep a rolling daily backup so a mistaken delete can be recovered.
    $backup = KNOUZ_DATA . '/events-backup-' . date('Y-m-d') . '.json';
    if (!is_file($backup)) {
        @copy(KNOUZ_EVENTS_FILE, $backup);
        foreach (glob(KNOUZ_DATA . '/events-backup-*.json') ?: [] as $old) {
            if (filemtime($old) < time() - 30 * 86400) {
                @unlink($old);
            }
        }
    }
    flock($lock, LOCK_UN);
    fclose($lock);
    return $result['return'] ?? null;
}

function knouz_str($value, $max = 500)
{
    $value = is_string($value) ? trim($value) : '';
    $value = str_replace("\0", '', $value);
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $max, 'UTF-8');
    }
    return substr($value, 0, $max);
}

function knouz_date($value)
{
    $value = knouz_str($value, 10);
    return preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) ? $value : '';
}

function knouz_url($value)
{
    $value = knouz_str($value, 1000);
    if ($value === '') {
        return '';
    }
    if (!preg_match('#^https?://#i', $value)) {
        return '';
    }
    return filter_var($value, FILTER_VALIDATE_URL) ? $value : '';
}

/** Only accept media paths that point into our own uploads folder. */
function knouz_media_path($value)
{
    $value = knouz_str($value, 300);
    return preg_match('#^uploads/[A-Za-z0-9/_\-]+\.(jpe?g|png|webp|gif|mp4|webm|mov)$#i', $value) && strpos($value, '..') === false ? $value : '';
}

/** Normalise an event coming from the admin form. */
function knouz_clean_event(array $in, $existing = null)
{
    $category = in_array($in['category'] ?? '', KNOUZ_CATEGORIES, true) ? $in['category'] : 'conferences';
    $status = in_array($in['status'] ?? '', KNOUZ_STATUSES, true) ? $in['status'] : 'active';

    $photos = [];
    foreach ((array)($in['photos'] ?? []) as $p) {
        $path = knouz_media_path(is_array($p) ? ($p['src'] ?? '') : $p);
        if ($path) {
            $photos[] = ['src' => $path, 'caption' => knouz_str(is_array($p) ? ($p['caption'] ?? '') : '', 200)];
        }
    }

    $videos = [];
    foreach ((array)($in['videos'] ?? []) as $v) {
        if (!is_array($v)) {
            continue;
        }
        if (($v['type'] ?? '') === 'file') {
            $path = knouz_media_path($v['src'] ?? '');
            if ($path) {
                $videos[] = ['type' => 'file', 'src' => $path, 'title' => knouz_str($v['title'] ?? '', 200)];
            }
        } else {
            $url = knouz_url($v['src'] ?? '');
            if ($url) {
                $videos[] = ['type' => 'link', 'src' => $url, 'title' => knouz_str($v['title'] ?? '', 200)];
            }
        }
    }

    $now = gmdate('c');
    return [
        'id' => $existing['id'] ?? bin2hex(random_bytes(6)),
        'category' => $category,
        'status' => $status,
        'announce' => !empty($in['announce']),
        'published' => !array_key_exists('published', $in) || !empty($in['published']),
        'title' => knouz_str($in['title'] ?? '', 200),
        'title_en' => knouz_str($in['title_en'] ?? '', 200),
        'date_start' => knouz_date($in['date_start'] ?? ''),
        'date_end' => knouz_date($in['date_end'] ?? ''),
        'time' => knouz_str($in['time'] ?? '', 120),
        'location' => knouz_str($in['location'] ?? '', 200),
        'summary' => knouz_str($in['summary'] ?? '', 400),
        'details' => knouz_str($in['details'] ?? '', 6000),
        'details_en' => knouz_str($in['details_en'] ?? '', 6000),
        'price' => knouz_str($in['price'] ?? '', 200),
        'registration' => knouz_str($in['registration'] ?? '', 1000),
        'register_url' => knouz_url($in['register_url'] ?? ''),
        'contact_phone' => preg_replace('/[^0-9+ ]/', '', knouz_str($in['contact_phone'] ?? '', 30)),
        'poster' => knouz_media_path($in['poster'] ?? ''),
        'cover' => knouz_media_path($in['cover'] ?? ''),
        'photos' => array_slice($photos, 0, 500),
        'videos' => array_slice($videos, 0, 50),
        'created_at' => $existing['created_at'] ?? $now,
        'updated_at' => $now,
    ];
}

/** Every uploaded file an event references. */
function knouz_event_files(array $e)
{
    $files = [];
    foreach (['poster', 'cover'] as $k) {
        if (!empty($e[$k])) {
            $files[] = $e[$k];
        }
    }
    foreach ($e['photos'] ?? [] as $p) {
        $files[] = $p['src'];
    }
    foreach ($e['videos'] ?? [] as $v) {
        if (($v['type'] ?? '') === 'file') {
            $files[] = $v['src'];
        }
    }
    return $files;
}

/** Delete uploads no longer referenced by any event. */
function knouz_delete_orphans(array $candidates, array $events)
{
    $used = [];
    foreach ($events as $e) {
        foreach (knouz_event_files($e) as $f) {
            $used[$f] = true;
        }
    }
    foreach (array_unique($candidates) as $f) {
        if (!isset($used[$f]) && knouz_media_path($f)) {
            $full = KNOUZ_ROOT . '/' . $f;
            if (is_file($full)) {
                @unlink($full);
            }
        }
    }
}

/** Newest first: by event date, then by creation time. */
function knouz_sort_events(array $events)
{
    usort($events, function ($a, $b) {
        $da = $a['date_start'] ?: substr($a['created_at'], 0, 10);
        $db = $b['date_start'] ?: substr($b['created_at'], 0, 10);
        if ($da === $db) {
            return strcmp($b['created_at'], $a['created_at']);
        }
        return strcmp($db, $da);
    });
    return $events;
}
