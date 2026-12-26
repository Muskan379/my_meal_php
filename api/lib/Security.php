<?php
declare(strict_types=1);

final class AppError extends RuntimeException
{
    public function __construct(
        public readonly int $status,
        string $message,
        public readonly ?string $errorCode = null,
        public readonly array $extra = []
    ) {
        parent::__construct($message);
    }
}

final class Security
{
    public const SESSION_COOKIE = 'stockgo_session';

    public static function jsonResponse(int $status, mixed $payload): never
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function jsonBody(): array
    {
        $raw = file_get_contents('php://input');
        if ($raw === false || trim($raw) === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            throw new AppError(400, 'Invalid JSON request payload');
        }
        return $decoded;
    }

    public static function cleanString(mixed $val, int $max = 200): string
    {
        $s = trim((string)($val ?? ''));
        if (mb_strlen($s) > $max) {
            return mb_substr($s, 0, $max);
        }
        return $s;
    }

    public static function validateEmail(mixed $val, string $msg = 'Enter a valid email address'): string
    {
        $email = strtolower(trim((string)($val ?? '')));
        if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new AppError(400, $msg);
        }
        return $email;
    }

    public static function optionalEmail(mixed $val): ?string
    {
        $s = trim((string)($val ?? ''));
        if ($s === '') {
            return null;
        }
        return self::validateEmail($s);
    }

    public static function validatePassword(mixed $val, string $label = 'Password'): string
    {
        $pw = (string)($val ?? '');
        if (strlen($pw) < 8) {
            throw new AppError(400, "$label must be at least 8 characters");
        }
        if (strlen($pw) > 128) {
            throw new AppError(400, "$label must be at most 128 characters");
        }
        if (!preg_match('/[A-Za-z]/', $pw)) {
            throw new AppError(400, "$label must include a letter");
        }
        if (!preg_match('/[0-9]/', $pw)) {
            throw new AppError(400, "$label must include a number");
        }
        return $pw;
    }

    public static function hashPassword(string $password): string
    {
        return password_hash($password, PASSWORD_BCRYPT, ['cost' => 12]);
    }

    public static function verifyPassword(string $password, string $hash): bool
    {
        return password_verify($password, $hash);
    }

    public static function generateOtpCode(): string
    {
        return (string)random_int(100000, 999999);
    }

    public static function sha256(string $value): string
    {
        return hash('sha256', $value);
    }

    private static function base64UrlEncode(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }

    private static function base64UrlDecode(string $data): string|false
    {
        $pad = strlen($data) % 4;
        if ($pad > 0) {
            $data .= str_repeat('=', 4 - $pad);
        }
        return base64_decode(strtr($data, '-_', '+/'), true);
    }

    public static function signSessionToken(array $payload, array $config): string
    {
        $now = time();
        $ttl = $config['sessionTtlHours'] * 3600;
        $header = self::base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $claims = self::base64UrlEncode(json_encode(array_merge($payload, [
            'iat' => $now,
            'exp' => $now + $ttl,
            'jti' => bin2hex(random_bytes(12)),
        ])));
        $sig = self::base64UrlEncode(hash_hmac('sha256', "$header.$claims", $config['appSecret'], true));
        return "$header.$claims.$sig";
    }

    public static function verifySessionToken(string $token, array $config): array
    {
        $parts = explode('.', $token);
        if (count($parts) !== 3) {
            throw new AppError(401, 'Invalid or expired session token');
        }
        [$header, $claims, $sig] = $parts;
        $expected = self::base64UrlEncode(hash_hmac('sha256', "$header.$claims", $config['appSecret'], true));
        if (!hash_equals($expected, $sig)) {
            throw new AppError(401, 'Invalid or expired session token');
        }
        $decoded = json_decode((string)self::base64UrlDecode($claims), true);
        if (!is_array($decoded) || ($decoded['exp'] ?? 0) < time()) {
            throw new AppError(401, 'Invalid or expired session token');
        }
        return $decoded;
    }

    public static function extractToken(): ?string
    {
        $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
        if (str_starts_with($authHeader, 'Bearer ')) {
            $tok = trim(substr($authHeader, 7));
            if ($tok !== '') {
                return $tok;
            }
        }
        if (!empty($_COOKIE[self::SESSION_COOKIE])) {
            return (string)$_COOKIE[self::SESSION_COOKIE];
        }
        return null;
    }

    public static function setSessionCookie(string $token, array $config): void
    {
        setcookie(self::SESSION_COOKIE, $token, [
            'expires' => time() + $config['sessionTtlHours'] * 3600,
            'path' => '/',
            'httponly' => true,
            'samesite' => 'Lax',
            'secure' => $config['appEnv'] === 'production',
        ]);
    }

    public static function clearSessionCookie(): void
    {
        setcookie(self::SESSION_COOKIE, '', [
            'expires' => time() - 3600,
            'path' => '/',
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    public static function requireAuth(array $config): array
    {
        $rawToken = self::extractToken();
        if ($rawToken === null) {
            throw new AppError(401, 'Authentication required');
        }

        $decoded = self::verifySessionToken($rawToken, $config);
        $tokenHash = self::sha256($rawToken);

        $session = MongoDb::collection('sessions')->findOne(['tokenHash' => $tokenHash]);
        if (!$session || !empty($session['revokedAt'])) {
            throw new AppError(401, 'Session expired or logged out');
        }
        $expTs = strtotime((string)($session['expiresAt'] ?? '')) ?: 0;
        if ($expTs < time()) {
            throw new AppError(401, 'Session expired or logged out');
        }

        $userOid = MongoDb::tryObjectId((string)($session['userId'] ?? ''));
        if (!$userOid || (string)$userOid !== ($decoded['userId'] ?? '')) {
            throw new AppError(401, 'Invalid session identity');
        }

        $user = MongoDb::collection('users')->findOne(['_id' => $userOid]);
        if (!$user) {
            throw new AppError(401, 'Invalid session identity');
        }

        $bizOid = MongoDb::tryObjectId((string)($user['businessId'] ?? ''));
        $business = $bizOid ? MongoDb::collection('businesses')->findOne(['_id' => $bizOid]) : null;
        if (!$business) {
            throw new AppError(401, 'Business workspace not found');
        }

        return [
            'sessionId' => $session['id'],
            'rawToken' => $rawToken,
            'user' => $user,
            'business' => $business,
        ];
    }

    public static function requireVerified(array $auth): void
    {
        if (empty($auth['user']['emailVerified'])) {
            throw new AppError(
                403,
                'Please verify your email address before accessing business data.',
                'EMAIL_NOT_VERIFIED'
            );
        }
    }

    public static function requireRole(array $auth, array $allowedRoles): void
    {
        $role = $auth['user']['role'] ?? '';
        if (!in_array($role, $allowedRoles, true)) {
            throw new AppError(
                403,
                'You do not have permission to perform this action.',
                'FORBIDDEN_ROLE'
            );
        }
    }

    public static function checkRateLimit(string $bucket, int $maxHits, int $windowSeconds): void
    {
        $ip = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
        $key = $bucket . ':' . $ip;
        $col = MongoDb::collection('rateLimits');
        $nowMs = (int)(microtime(true) * 1000);
        $expMs = $nowMs + ($windowSeconds * 1000);

        $existing = $col->findOne(['key' => $key]);
        if (!$existing || (strtotime((string)($existing['expiresAt'] ?? '')) ?: 0) * 1000 < $nowMs) {
            $col->updateOne(
                ['key' => $key],
                ['$set' => [
                    'key' => $key,
                    'count' => 1,
                    'expiresAt' => MongoDb::utcDate($expMs),
                ]],
                ['upsert' => true]
            );
            return;
        }

        $count = (int)($existing['count'] ?? 0) + 1;
        if ($count > $maxHits) {
            throw new AppError(429, 'Too many requests. Please try again shortly.');
        }
        $col->updateOne(['key' => $key], ['$inc' => ['count' => 1]]);
    }
}
