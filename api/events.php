<?php
/** Public, read-only feed of published activities & events. */
define('KNOUZ_APP', true);
require __DIR__ . '/lib.php';

$events = array_filter(knouz_read_events(), function ($e) {
    return !empty($e['published']);
});
$events = array_map(function ($e) {
    unset($e['published'], $e['created_at'], $e['updated_at']);
    return $e;
}, knouz_sort_events(array_values($events)));

knouz_json(['events' => $events]);
