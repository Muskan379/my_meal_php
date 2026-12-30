<?php
declare(strict_types=1);

function loadDotEnv(string $path): void
{
    if (!is_file($path)) {
        return;
    }
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if ($lines === false) {
        return;
    }
    foreach ($lines as $line) {
        $trimmed = trim($line);
        if ($trimmed === '' || str_starts_with($trimmed, '#')) {
            continue;
        }
        $pos = strpos($trimmed, '=');
        if ($pos === false) {
            continue;
        }
        $key = trim(substr($trimmed, 0, $pos));
        $val = trim(substr($trimmed, $pos + 1));
        if ((str_starts_with($val, '"') && str_ends_with($val, '"')) ||
            (str_starts_with($val, "'") && str_ends_with($val, "'"))) {
            $val = substr($val, 1, -1);
        }
        if ($key !== '' && getenv($key) === false) {
            putenv("$key=$val");
            $_ENV[$key] = $val;
        }
    }
}

loadDotEnv(dirname(__DIR__) . DIRECTORY_SEPARATOR . '.env');

function envVal(string $key, string $default = ''): string
{
    $v = getenv($key);
    if ($v !== false && $v !== '') {
        return (string)$v;
    }
    return isset($_ENV[$key]) && $_ENV[$key] !== '' ? (string)$_ENV[$key] : $default;
}

$mongoUri = envVal('MONGO_URI', envVal('MONGO_URL', 'mongodb://127.0.0.1:27017/stockgo'));
$uriPathDb = trim((string)(parse_url($mongoUri, PHP_URL_PATH) ?: ''), '/');
$mongoDb = envVal('MONGO_DB', $uriPathDb !== '' ? $uriPathDb : 'stockgo');

return [
    'appEnv' => envVal('APP_ENV', 'development'),
    'appUrl' => rtrim(envVal('APP_URL', 'http://localhost:8000'), '/'),
    'appSecret' => envVal('APP_SECRET', 'stockgo-dev-secret-change-in-production-min-32-chars'),
    'sessionTtlHours' => max(1, (int)envVal('SESSION_TTL_HOURS', '168')),
    'allowOtpPreview' => strtolower(envVal('ALLOW_OTP_PREVIEW', 'false')) === 'true',
    'mongoUri' => $mongoUri,
    'mongoDb' => $mongoDb,
    'mailApi' => [
        'brevoKey' => envVal('BREVO_API_KEY', ''),
        'resendKey' => envVal('RESEND_API_KEY', ''),
        'webhookUrl' => envVal('MAIL_WEBHOOK_URL', ''),
    ],
    'smtp' => [
        'host' => envVal('SMTP_HOST', ''),
        'port' => (int)envVal('SMTP_PORT', '587'),
        'secure' => strtolower(envVal('SMTP_SECURE', 'false')) === 'true',
        'user' => envVal('SMTP_USER', ''),
        'pass' => envVal('SMTP_PASS', ''),
        'from' => envVal('SMTP_FROM', 'StockGo <no-reply@stockgo.local>'),
    ],
];
