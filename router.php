<?php
declare(strict_types=1);

$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if ($uriPath === '/api' || str_starts_with($uriPath, '/api/')) {
    require __DIR__ . '/api/index.php';
    return true;
}

$publicDir = __DIR__ . DIRECTORY_SEPARATOR . 'public';
$publicRoot = realpath($publicDir);
$target = realpath($publicDir . $uriPath);

if ($target !== false && $publicRoot !== false && str_starts_with($target, $publicRoot) && is_file($target)) {
    $ext = strtolower(pathinfo($target, PATHINFO_EXTENSION));
    $mimes = [
        'html' => 'text/html; charset=utf-8',
        'css' => 'text/css; charset=utf-8',
        'js' => 'application/javascript; charset=utf-8',
        'mjs' => 'application/javascript; charset=utf-8',
        'webmanifest' => 'application/manifest+json; charset=utf-8',
        'svg' => 'image/svg+xml',
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'ico' => 'image/x-icon',
        'json' => 'application/json; charset=utf-8',
    ];
    if (isset($mimes[$ext])) {
        header('Content-Type: ' . $mimes[$ext]);
    }

    $mtime = @filemtime($target) ?: 0;
    $size = @filesize($target) ?: 0;
    $etag = '"' . md5($target . '|' . $mtime . '|' . $size) . '"';
    $maxAge = str_contains($uriPath, '/assets/vendor/') ? 86400 : 0;
    header($maxAge > 0 ? "Cache-Control: public, max-age=$maxAge" : 'Cache-Control: no-cache, must-revalidate');
    header("ETag: $etag");
    if ($mtime > 0) {
        header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $mtime) . ' GMT');
    }

    $ifNoneMatch = $_SERVER['HTTP_IF_NONE_MATCH'] ?? '';
    if ($ifNoneMatch !== '' && trim($ifNoneMatch) === $etag) {
        http_response_code(304);
        return true;
    }

    readfile($target);
    return true;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
readfile($publicDir . DIRECTORY_SEPARATOR . 'index.html');
return true;
