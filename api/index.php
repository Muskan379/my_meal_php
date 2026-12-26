<?php
declare(strict_types=1);

$config = require dirname(__DIR__) . '/config/env.php';

require_once __DIR__ . '/lib/Mongo.php';
require_once __DIR__ . '/lib/Security.php';
require_once __DIR__ . '/lib/Mailer.php';
require_once __DIR__ . '/lib/Audit.php';
require_once __DIR__ . '/lib/AnalyticsService.php';
require_once __DIR__ . '/routes/auth.php';
require_once __DIR__ . '/routes/inventory.php';
require_once __DIR__ . '/routes/expenses.php';
require_once __DIR__ . '/routes/analytics.php';
require_once __DIR__ . '/routes/reports.php';
require_once __DIR__ . '/routes/backup.php';
require_once __DIR__ . '/routes/settings.php';

MongoDb::init($config);

// Security & CORS headers
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');
header('Referrer-Policy: strict-origin-when-cross-origin');

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = [
    $config['appUrl'],
    'http://localhost:8000',
    'http://127.0.0.1:8000',
];
if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
    header("Access-Control-Allow-Origin: $origin");
    header('Access-Control-Allow-Credentials: true');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
}

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function dispatchApi(array $config): void
{
    $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    $uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    $subPath = str_starts_with($uriPath, '/api') ? substr($uriPath, 4) : $uriPath;
    if ($subPath === '') {
        $subPath = '/';
    }

    if ($method === 'GET' && $subPath === '/health') {
        try {
            MongoDb::ping();
            Security::jsonResponse(200, [
                'status' => 'ok',
                'db' => 'connected',
                'engine' => 'mongodb',
                'php' => PHP_VERSION,
                'time' => gmdate('Y-m-d\TH:i:s.000\Z'),
            ]);
        } catch (Throwable $err) {
            Security::jsonResponse(503, [
                'status' => 'error',
                'db' => 'disconnected',
                'message' => $err->getMessage(),
            ]);
        }
    }

    if (str_starts_with($subPath, '/auth/')) {
        Security::checkRateLimit('auth', 60, 900);
        if (handleAuthRoute($method, substr($subPath, 5), $config)) {
            return;
        }
    }

    Security::checkRateLimit('api', 300, 60);

    if ($subPath === '/expenses' || str_starts_with($subPath, '/expenses/')) {
        $tail = $subPath === '/expenses' ? '' : substr($subPath, 9);
        if (handleExpensesRoute($method, $tail, $config)) {
            return;
        }
    }

    if (str_starts_with($subPath, '/analytics/')) {
        if (handleAnalyticsRoute($method, substr($subPath, 10), $config)) {
            return;
        }
    }

    if (str_starts_with($subPath, '/reports/')) {
        if (handleReportsRoute($method, substr($subPath, 8), $config)) {
            return;
        }
    }

    if (str_starts_with($subPath, '/backup/')) {
        if (handleBackupRoute($method, substr($subPath, 7), $config)) {
            return;
        }
    }

    if ($subPath === '/settings' || str_starts_with($subPath, '/settings/')) {
        $tail = $subPath === '/settings' ? '' : substr($subPath, 9);
        if (handleSettingsRoute($method, $tail, $config)) {
            return;
        }
    }

    if (handleInventoryRoute($method, $subPath, $config)) {
        return;
    }

    Security::jsonResponse(404, ['error' => "Route not found: $method $uriPath"]);
}

try {
    dispatchApi($config);
} catch (AppError $err) {
    Security::jsonResponse($err->status, array_merge(
        ['error' => $err->getMessage()],
        $err->errorCode ? ['code' => $err->errorCode] : [],
        $err->extra
    ));
} catch (MongoDB\Driver\Exception\BulkWriteException $err) {
    $msg = $err->getMessage();
    if (str_contains($msg, 'E11000')) {
        Security::jsonResponse(409, ['error' => 'A record with this unique value already exists.', 'code' => 'CONFLICT']);
    }
    error_log('[StockGo Mongo Error] ' . $msg);
    Security::jsonResponse(500, ['error' => $config['appEnv'] === 'production' ? 'Internal server error' : $msg]);
} catch (Throwable $err) {
    error_log('[StockGo PHP API Error] ' . $err->getMessage());
    Security::jsonResponse(500, [
        'error' => ($config['appEnv'] ?? 'development') === 'production'
            ? 'Internal server error'
            : $err->getMessage(),
    ]);
}
