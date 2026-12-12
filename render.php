<?php
/**
 * Serves the site pages with the edits made in the admin panel applied.
 * .htaccess routes the page URLs here. If anything goes wrong, the original
 * HTML page is served unchanged, so the site never goes down because of it.
 */
define('KNOUZ_APP', true);

$page = isset($_GET['page']) ? (string)$_GET['page'] : 'index';
$file = __DIR__ . '/' . basename($page) . '.html';

require __DIR__ . '/api/lib.php';
require __DIR__ . '/api/content-lib.php';

if (!array_key_exists($page, KNOUZ_PAGES) || !is_file($file)) {
    http_response_code(404);
    readfile(__DIR__ . '/404.html');
    exit;
}

header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-cache, must-revalidate');

$html = (string)file_get_contents($file);
try {
    $out = knouz_render_html($page, preg_replace('/^\xEF\xBB\xBF/', '', $html), knouz_read_content());
    echo is_string($out) && $out !== '' ? $out : $html;
} catch (Throwable $e) {
    error_log('knouz render: ' . $e->getMessage());
    echo $html;
}
