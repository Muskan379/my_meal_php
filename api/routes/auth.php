<?php
declare(strict_types=1);

const DEFAULT_CATEGORIES = [
    'Groceries', 'Beverages', 'Dairy', 'Snacks', 'Household',
    'Personal Care', 'Stationery', 'Bakery', 'Frozen Foods', 'Spices',
];

const ALLOWED_CURRENCIES = ['$', '€', '£', '₹', '¥', 'R'];

function sanitizeUser(array $user, ?array $business): array
{
    $out = [
        'id' => $user['id'],
        'name' => $user['name'],
        'email' => $user['email'],
        'role' => $user['role'],
        'emailVerified' => (bool)($user['emailVerified'] ?? false),
        'businessId' => (string)$user['businessId'],
    ];
    if ($business !== null) {
        $out['business'] = [
            'id' => $business['id'],
            'name' => $business['name'],
            'ownerName' => $business['ownerName'] ?? '',
            'currency' => $business['currency'] ?? '$',
            'lowStockGlobal' => (int)($business['lowStockGlobal'] ?? 10),
        ];
    }
    return $out;
}

function createSessionForUser(array $user, array $config): string
{
    $token = Security::signSessionToken([
        'userId' => $user['id'],
        'businessId' => (string)$user['businessId'],
        'role' => $user['role'],
    ], $config);
    $tokenHash = Security::sha256($token);
    $expMs = (int)((time() + $config['sessionTtlHours'] * 3600) * 1000);

    MongoDb::collection('sessions')->insertOne([
        'userId' => MongoDb::objectId($user['id']),
        'tokenHash' => $tokenHash,
        'userAgent' => mb_substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 250),
        'ipAddress' => mb_substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 64),
        'expiresAt' => MongoDb::utcDate($expMs),
        'revokedAt' => null,
        'createdAt' => MongoDb::utcDate(),
    ]);

    Security::setSessionCookie($token, $config);
    return $token;
}

function handleAuthRoute(string $method, string $subPath, array $config): bool
{
    if ($method === 'POST' && $subPath === '/signup') {
        $body = Security::jsonBody();
        $name = Security::cleanString($body['name'] ?? '', 120);
        $businessName = Security::cleanString($body['businessName'] ?? '', 120);
        $email = Security::validateEmail($body['email'] ?? '');
        $password = Security::validatePassword($body['password'] ?? '');
        $currency = (string)($body['currency'] ?? '$');
        if (!in_array($currency, ALLOWED_CURRENCIES, true)) {
            $currency = '$';
        }
        if (mb_strlen($name) < 2) {
            throw new AppError(400, 'Full name must be at least 2 characters');
        }
        if (mb_strlen($businessName) < 2) {
            throw new AppError(400, 'Business name must be at least 2 characters');
        }

        $usersCol = MongoDb::collection('users');
        if ($usersCol->findOne(['email' => $email])) {
            throw new AppError(409, 'An account with this email already exists.');
        }

        $passwordHash = Security::hashPassword($password);
        $otpCode = Security::generateOtpCode();
        $verifyExpMs = (int)((time() + 15 * 60) * 1000);

        $bizId = MongoDb::collection('businesses')->insertOne([
            'name' => $businessName,
            'ownerName' => $name,
            'currency' => $currency,
            'lowStockGlobal' => 10,
            'pendingAdminAction' => null,
            'pendingAdminPayload' => null,
            'pendingAdminOtpHash' => null,
            'pendingAdminOtpExpires' => null,
            'createdAt' => MongoDb::utcDate(),
            'updatedAt' => MongoDb::utcDate(),
        ]);
        $bizOid = MongoDb::objectId($bizId);

        $catDocs = [];
        foreach (DEFAULT_CATEGORIES as $catName) {
            $catDocs[] = [
                'businessId' => $bizOid,
                'name' => $catName,
                'nameLower' => strtolower($catName),
                'createdAt' => MongoDb::utcDate(),
                'updatedAt' => MongoDb::utcDate(),
            ];
        }
        MongoDb::collection('categories')->insertMany($catDocs);

        $userId = $usersCol->insertOne([
            'name' => $name,
            'email' => $email,
            'passwordHash' => $passwordHash,
            'role' => 'OWNER',
            'emailVerified' => false,
            'emailVerifiedAt' => null,
            'verificationTokenHash' => Security::sha256($otpCode),
            'verificationExpires' => MongoDb::utcDate($verifyExpMs),
            'resetTokenHash' => null,
            'resetExpires' => null,
            'loginOtpHash' => null,
            'loginOtpExpires' => null,
            'loginOtpAttempts' => 0,
            'businessId' => $bizOid,
            'createdAt' => MongoDb::utcDate(),
            'updatedAt' => MongoDb::utcDate(),
        ]);

        $business = MongoDb::collection('businesses')->findOne(['_id' => $bizOid]);
        $user = $usersCol->findOne(['_id' => MongoDb::objectId($userId)]);

        Audit::log($bizId, $userId, 'SIGNUP', 'User', $userId, "Owner $email registered business \"$businessName\"");

        $verifyLink = $config['appUrl'] . '/?verifyEmail=' . urlencode($email) . '&verifyOtp=' . $otpCode;
        $mailResult = Mailer::sendAuthEmail($config, [
            'to' => $email,
            'subject' => 'Your Stock. Go Verification OTP',
            'text' => "Welcome to Stock. Go! Your 6-digit verification OTP is: $otpCode (valid for 15 minutes). Or open: $verifyLink",
            'html' => "<p>Welcome to <strong>Stock. Go</strong>!</p><p>Your 6-digit verification OTP is:</p><h2 style=\"letter-spacing:4px;color:#0d4f84\">$otpCode</h2><p>This code expires in 15 minutes. Or click <a href=\"$verifyLink\">Verify Email</a>.</p>",
            'devToken' => $otpCode,
            'devLink' => $verifyLink,
        ]);

        $resp = [
            'message' => $mailResult['delivered']
                ? 'Account created. A 6-digit OTP has been sent to your email.'
                : 'Account created. SMTP email could not be delivered (check Gmail App Password) — use the 6-digit OTP shown below.',
            'user' => sanitizeUser($user, $business),
            'emailDelivery' => $mailResult['delivered'] ? 'sent' : 'dev_preview',
        ];
        if (!empty($mailResult['devToken'])) {
            $resp['devVerificationToken'] = $mailResult['devToken'];
            $resp['devVerificationLink'] = $mailResult['devLink'] ?? $verifyLink;
        }
        Security::jsonResponse(201, $resp);
    }

    if ($method === 'POST' && $subPath === '/verify-email') {
        $body = Security::jsonBody();
        $email = Security::optionalEmail($body['email'] ?? '');
        $code = trim((string)($body['otp'] ?? $body['token'] ?? ''));
        if (strlen($code) < 6 || strlen($code) > 128) {
            throw new AppError(400, 'Enter the 6-digit OTP');
        }

        $filter = [
            'emailVerified' => false,
            'verificationTokenHash' => Security::sha256($code),
            'verificationExpires' => ['$gt' => MongoDb::utcDate()],
        ];
        if ($email !== null) {
            $filter['email'] = $email;
        }

        $usersCol = MongoDb::collection('users');
        $user = $usersCol->findOne($filter);
        if (!$user) {
            throw new AppError(400, 'Verification OTP is invalid or has expired.');
        }

        $usersCol->updateOne(
            ['_id' => MongoDb::objectId($user['id'])],
            ['$set' => [
                'emailVerified' => true,
                'emailVerifiedAt' => MongoDb::utcDate(),
                'verificationTokenHash' => null,
                'verificationExpires' => null,
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        $updated = $usersCol->findOne(['_id' => MongoDb::objectId($user['id'])]);
        $business = MongoDb::collection('businesses')->findOne(['_id' => MongoDb::objectId((string)$updated['businessId'])]);
        $sessionToken = createSessionForUser($updated, $config);

        Audit::log((string)$updated['businessId'], $updated['id'], 'VERIFY_EMAIL', 'User', $updated['id'], 'Email verified');

        Security::jsonResponse(200, [
            'message' => 'Email verified successfully. Welcome to Stock. Go!',
            'token' => $sessionToken,
            'user' => sanitizeUser($updated, $business),
        ]);
    }

    if ($method === 'POST' && $subPath === '/resend-verification') {
        $body = Security::jsonBody();
        $email = Security::validateEmail($body['email'] ?? '');
        $usersCol = MongoDb::collection('users');
        $user = $usersCol->findOne(['email' => $email]);

        if (!$user || !empty($user['emailVerified'])) {
            Security::jsonResponse(200, [
                'message' => 'If an unverified account exists for this email, a 6-digit OTP has been sent. (Check for email typos if you do not receive it.)',
            ]);
        }

        $otpCode = Security::generateOtpCode();
        $usersCol->updateOne(
            ['_id' => MongoDb::objectId($user['id'])],
            ['$set' => [
                'verificationTokenHash' => Security::sha256($otpCode),
                'verificationExpires' => MongoDb::utcDate((int)((time() + 15 * 60) * 1000)),
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        $verifyLink = $config['appUrl'] . '/?verifyEmail=' . urlencode($email) . '&verifyOtp=' . $otpCode;
        $mailResult = Mailer::sendAuthEmail($config, [
            'to' => $email,
            'subject' => 'Your Stock. Go Verification OTP',
            'text' => "Your 6-digit verification OTP is: $otpCode (valid for 15 minutes). Or open: $verifyLink",
            'html' => "<p>Your 6-digit verification OTP is:</p><h2 style=\"letter-spacing:4px;color:#0d4f84\">$otpCode</h2><p>Or click <a href=\"$verifyLink\">Verify Email</a>.</p>",
            'devToken' => $otpCode,
            'devLink' => $verifyLink,
        ]);

        $resp = [
            'message' => $mailResult['delivered']
                ? 'A new 6-digit OTP has been sent to your email.'
                : 'SMTP email could not be delivered (check Gmail App Password) — use the 6-digit OTP shown below.',
            'emailDelivery' => $mailResult['delivered'] ? 'sent' : 'dev_preview',
        ];
        if (!empty($mailResult['devToken'])) {
            $resp['devVerificationToken'] = $mailResult['devToken'];
            $resp['devVerificationLink'] = $mailResult['devLink'] ?? $verifyLink;
        }
        Security::jsonResponse(200, $resp);
    }

    if ($method === 'POST' && $subPath === '/login') {
        $body = Security::jsonBody();
        $email = Security::validateEmail($body['email'] ?? '');
        $password = (string)($body['password'] ?? '');
        if ($password === '' || strlen($password) > 128) {
            throw new AppError(400, 'Password is required');
        }

        $user = MongoDb::collection('users')->findOne(['email' => $email]);
        if (!$user || !Security::verifyPassword($password, (string)($user['passwordHash'] ?? ''))) {
            throw new AppError(401, 'Invalid email or password.');
        }

        if (empty($user['emailVerified'])) {
            Security::jsonResponse(403, [
                'error' => 'Please verify your email address before signing in.',
                'code' => 'EMAIL_NOT_VERIFIED',
                'email' => $user['email'],
            ]);
        }

        $business = MongoDb::collection('businesses')->findOne(['_id' => MongoDb::objectId((string)$user['businessId'])]);
        $token = createSessionForUser($user, $config);

        Audit::log((string)$user['businessId'], $user['id'], 'LOGIN', 'Session', null, "{$user['email']} signed in");

        Security::jsonResponse(200, [
            'message' => 'Signed in successfully.',
            'token' => $token,
            'user' => sanitizeUser($user, $business),
        ]);
    }

    if ($method === 'POST' && $subPath === '/login-otp/request') {
        $body = Security::jsonBody();
        $email = Security::validateEmail($body['email'] ?? '');
        $usersCol = MongoDb::collection('users');
        $user = $usersCol->findOne(['email' => $email]);

        if (!$user) {
            Security::jsonResponse(200, [
                'message' => 'If a verified account exists for this email, a 6-digit login OTP has been sent.',
            ]);
        }

        if (empty($user['emailVerified'])) {
            Security::jsonResponse(403, [
                'error' => 'Please verify your email address first before signing in.',
                'code' => 'EMAIL_NOT_VERIFIED',
                'email' => $user['email'],
            ]);
        }

        $otpCode = Security::generateOtpCode();
        $usersCol->updateOne(
            ['_id' => MongoDb::objectId($user['id'])],
            ['$set' => [
                'loginOtpHash' => Security::sha256($otpCode),
                'loginOtpExpires' => MongoDb::utcDate((int)((time() + 10 * 60) * 1000)),
                'loginOtpAttempts' => 0,
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        $mailResult = Mailer::sendAuthEmail($config, [
            'to' => $email,
            'subject' => 'Your Stock. Go Login OTP',
            'text' => "Your 6-digit login OTP is: $otpCode (valid for 10 minutes). Do not share this code with anyone.",
            'html' => "<p>Use this 6-digit OTP to sign in to <strong>Stock. Go</strong> without your password:</p><h2 style=\"letter-spacing:4px;color:#0d4f84\">$otpCode</h2><p>This code expires in 10 minutes.</p>",
            'devToken' => $otpCode,
        ]);

        Audit::log((string)$user['businessId'], $user['id'], 'LOGIN_OTP_REQUEST', 'User', $user['id'], 'Passwordless login OTP requested');

        $resp = [
            'message' => $mailResult['delivered']
                ? 'A 6-digit login OTP has been sent to your email.'
                : 'SMTP email could not be delivered (check Gmail App Password) — use the 6-digit login OTP shown below.',
            'emailDelivery' => $mailResult['delivered'] ? 'sent' : 'dev_preview',
        ];
        if (!empty($mailResult['devToken'])) {
            $resp['devLoginOtp'] = $mailResult['devToken'];
        }
        Security::jsonResponse(200, $resp);
    }

    if ($method === 'POST' && $subPath === '/login-otp/verify') {
        $body = Security::jsonBody();
        $email = Security::validateEmail($body['email'] ?? '');
        $otp = trim((string)($body['otp'] ?? ''));
        if (!preg_match('/^\d{6}$/', $otp)) {
            throw new AppError(400, 'Enter a valid 6-digit OTP');
        }

        $usersCol = MongoDb::collection('users');
        $user = $usersCol->findOne(['email' => $email]);
        $expTs = $user && !empty($user['loginOtpExpires']) ? (strtotime((string)$user['loginOtpExpires']) ?: 0) : 0;

        if (!$user || empty($user['loginOtpHash']) || $expTs <= time()) {
            throw new AppError(400, 'Login OTP is invalid or has expired. Request a new code.');
        }

        if (empty($user['emailVerified'])) {
            Security::jsonResponse(403, [
                'error' => 'Please verify your email address first.',
                'code' => 'EMAIL_NOT_VERIFIED',
                'email' => $user['email'],
            ]);
        }

        if (!hash_equals((string)$user['loginOtpHash'], Security::sha256($otp))) {
            $attempts = (int)($user['loginOtpAttempts'] ?? 0) + 1;
            $update = $attempts >= 5
                ? ['loginOtpHash' => null, 'loginOtpExpires' => null, 'loginOtpAttempts' => 0]
                : ['loginOtpAttempts' => $attempts];
            $usersCol->updateOne(['_id' => MongoDb::objectId($user['id'])], ['$set' => $update]);
            throw new AppError(
                401,
                $attempts >= 5
                    ? 'Too many incorrect OTP attempts. Please request a new login OTP.'
                    : 'Incorrect 6-digit OTP. Please try again.'
            );
        }

        $usersCol->updateOne(
            ['_id' => MongoDb::objectId($user['id'])],
            ['$set' => ['loginOtpHash' => null, 'loginOtpExpires' => null, 'loginOtpAttempts' => 0]]
        );

        $business = MongoDb::collection('businesses')->findOne(['_id' => MongoDb::objectId((string)$user['businessId'])]);
        $token = createSessionForUser($user, $config);

        Audit::log((string)$user['businessId'], $user['id'], 'LOGIN_OTP', 'Session', null, "{$user['email']} signed in with Email OTP");

        Security::jsonResponse(200, [
            'message' => 'Signed in with Email OTP.',
            'token' => $token,
            'user' => sanitizeUser($user, $business),
        ]);
    }

    if ($method === 'POST' && $subPath === '/logout') {
        $auth = Security::requireAuth($config);
        MongoDb::collection('sessions')->updateOne(
            ['_id' => MongoDb::objectId($auth['sessionId'])],
            ['$set' => ['revokedAt' => MongoDb::utcDate()]]
        );
        Security::clearSessionCookie();
        Security::jsonResponse(200, ['message' => 'Logged out successfully.']);
    }

    if ($method === 'POST' && $subPath === '/logout-all') {
        $auth = Security::requireAuth($config);
        MongoDb::collection('sessions')->updateMany(
            ['userId' => MongoDb::objectId($auth['user']['id']), 'revokedAt' => null],
            ['$set' => ['revokedAt' => MongoDb::utcDate()]]
        );
        Security::clearSessionCookie();
        Security::jsonResponse(200, ['message' => 'All active sessions have been signed out.']);
    }

    if ($method === 'POST' && $subPath === '/forgot-password') {
        $body = Security::jsonBody();
        $email = Security::validateEmail($body['email'] ?? '');
        $usersCol = MongoDb::collection('users');
        $user = $usersCol->findOne(['email' => $email]);

        if (!$user) {
            Security::jsonResponse(200, [
                'message' => 'If an account exists with this email, a password reset link has been sent.',
            ]);
        }

        $otpCode = Security::generateOtpCode();
        $usersCol->updateOne(
            ['_id' => MongoDb::objectId($user['id'])],
            ['$set' => [
                'resetTokenHash' => Security::sha256($otpCode),
                'resetExpires' => MongoDb::utcDate((int)((time() + 15 * 60) * 1000)),
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        $resetLink = $config['appUrl'] . '/?resetEmail=' . urlencode($email) . '&resetOtp=' . $otpCode;
        $mailResult = Mailer::sendAuthEmail($config, [
            'to' => $email,
            'subject' => 'Your Stock. Go Password Reset OTP',
            'text' => "Your 6-digit password reset OTP is: $otpCode (valid 15 minutes) or open $resetLink",
            'html' => "<p>Your 6-digit password reset OTP is:</p><h2 style=\"letter-spacing:4px;color:#0d4f84\">$otpCode</h2><p>Or click <a href=\"$resetLink\">Reset Password</a>.</p>",
            'devToken' => $otpCode,
            'devLink' => $resetLink,
        ]);

        Audit::log((string)$user['businessId'], $user['id'], 'FORGOT_PASSWORD', 'User', $user['id'], 'Password reset requested');

        $resp = [
            'message' => $mailResult['delivered']
                ? 'A 6-digit password reset OTP has been sent to your email.'
                : 'SMTP email could not be delivered (check Gmail App Password) — use the 6-digit OTP shown below.',
            'emailDelivery' => $mailResult['delivered'] ? 'sent' : 'dev_preview',
        ];
        if (!empty($mailResult['devToken'])) {
            $resp['devResetToken'] = $mailResult['devToken'];
            $resp['devResetLink'] = $mailResult['devLink'] ?? $resetLink;
        }
        Security::jsonResponse(200, $resp);
    }

    if ($method === 'POST' && $subPath === '/reset-password') {
        $body = Security::jsonBody();
        $email = Security::optionalEmail($body['email'] ?? '');
        $code = trim((string)($body['otp'] ?? $body['token'] ?? ''));
        if (strlen($code) < 6 || strlen($code) > 128) {
            throw new AppError(400, 'Enter the 6-digit OTP');
        }
        $password = Security::validatePassword($body['password'] ?? '');

        $filter = [
            'resetTokenHash' => Security::sha256($code),
            'resetExpires' => ['$gt' => MongoDb::utcDate()],
        ];
        if ($email !== null) {
            $filter['email'] = $email;
        }

        $usersCol = MongoDb::collection('users');
        $user = $usersCol->findOne($filter);
        if (!$user) {
            throw new AppError(400, 'Password reset OTP is invalid or has expired.');
        }

        $usersCol->updateOne(
            ['_id' => MongoDb::objectId($user['id'])],
            ['$set' => [
                'passwordHash' => Security::hashPassword($password),
                'resetTokenHash' => null,
                'resetExpires' => null,
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );
        MongoDb::collection('sessions')->updateMany(
            ['userId' => MongoDb::objectId($user['id']), 'revokedAt' => null],
            ['$set' => ['revokedAt' => MongoDb::utcDate()]]
        );

        Audit::log((string)$user['businessId'], $user['id'], 'RESET_PASSWORD', 'User', $user['id'], 'Password reset completed and sessions revoked');

        Security::jsonResponse(200, ['message' => 'Password updated successfully. Please sign in with your new password.']);
    }

    if ($method === 'GET' && $subPath === '/me') {
        $auth = Security::requireAuth($config);
        $sessions = MongoDb::collection('sessions')->findMany(
            [
                'userId' => MongoDb::objectId($auth['user']['id']),
                'revokedAt' => null,
                'expiresAt' => ['$gt' => MongoDb::utcDate()],
            ],
            [
                'sort' => ['createdAt' => -1],
                'projection' => ['userAgent' => 1, 'ipAddress' => 1, 'createdAt' => 1, 'expiresAt' => 1],
            ]
        );
        Security::jsonResponse(200, [
            'user' => sanitizeUser($auth['user'], $auth['business']),
            'activeSessionsCount' => count($sessions),
            'sessions' => $sessions,
        ]);
    }

    if ($method === 'POST' && $subPath === '/change-password') {
        $auth = Security::requireAuth($config);
        $body = Security::jsonBody();
        $currentPassword = (string)($body['currentPassword'] ?? '');
        $newPassword = Security::validatePassword($body['newPassword'] ?? '', 'New password');
        if ($currentPassword === '') {
            throw new AppError(400, 'Current password is required');
        }

        if (!Security::verifyPassword($currentPassword, (string)($auth['user']['passwordHash'] ?? ''))) {
            throw new AppError(400, 'Current password is incorrect.');
        }

        MongoDb::collection('users')->updateOne(
            ['_id' => MongoDb::objectId($auth['user']['id'])],
            ['$set' => [
                'passwordHash' => Security::hashPassword($newPassword),
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        Audit::log((string)$auth['user']['businessId'], $auth['user']['id'], 'CHANGE_PASSWORD', 'User', $auth['user']['id'], 'Password changed from settings');

        Security::jsonResponse(200, ['message' => 'Password updated successfully.']);
    }

    return false;
}
