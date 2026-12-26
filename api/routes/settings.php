<?php
declare(strict_types=1);

function handleSettingsRoute(string $method, string $subPath, array $config): bool
{
    $auth = Security::requireAuth($config);
    Security::requireVerified($auth);
    $bizId = (string)$auth['user']['businessId'];
    $bizOid = MongoDb::objectId($bizId);

    if ($method === 'GET' && ($subPath === '' || $subPath === '/')) {
        $b = MongoDb::collection('businesses')->findOne(['_id' => $bizOid]);
        Security::jsonResponse(200, [
            'settings' => [
                'businessName' => $b['name'] ?? 'Stock. Go',
                'ownerName' => $b['ownerName'] ?? '',
                'currency' => $b['currency'] ?? '$',
                'lowStockGlobal' => (int)($b['lowStockGlobal'] ?? 10),
            ],
        ]);
    }

    if ($method === 'PUT' && ($subPath === '' || $subPath === '/')) {
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $body = Security::jsonBody();
        $businessName = Security::cleanString($body['businessName'] ?? '', 120);
        if ($businessName === '') {
            throw new AppError(400, 'Business name is required');
        }
        $ownerName = Security::cleanString($body['ownerName'] ?? '', 120);
        $currency = (string)($body['currency'] ?? '$');
        if (!in_array($currency, ['$', '€', '£', '₹', '¥', 'R'], true)) {
            $currency = '$';
        }
        $lowStockGlobal = min(100000, max(0, (int)($body['lowStockGlobal'] ?? 10)));

        MongoDb::collection('businesses')->updateOne(
            ['_id' => $bizOid],
            ['$set' => [
                'name' => $businessName,
                'ownerName' => $ownerName,
                'currency' => $currency,
                'lowStockGlobal' => $lowStockGlobal,
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        Audit::log($bizId, $auth['user']['id'], 'UPDATE_SETTINGS', 'Business', $bizId, "Updated business settings ($businessName, $currency)");

        Security::jsonResponse(200, [
            'settings' => [
                'businessName' => $businessName,
                'ownerName' => $ownerName,
                'currency' => $currency,
                'lowStockGlobal' => $lowStockGlobal,
            ],
        ]);
    }

    if ($method === 'GET' && $subPath === '/team') {
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $members = MongoDb::collection('users')->findMany(
            ['businessId' => $bizOid],
            [
                'sort' => ['createdAt' => 1],
                'projection' => ['name' => 1, 'email' => 1, 'role' => 1, 'emailVerified' => 1, 'createdAt' => 1],
            ]
        );
        $adminCount = 0;
        foreach ($members as $m) {
            if (($m['role'] ?? '') === 'OWNER') {
                $adminCount++;
            }
        }
        Security::jsonResponse(200, ['members' => $members, 'adminCount' => $adminCount, 'maxAdmins' => 2]);
    }

    if ($method === 'POST' && $subPath === '/team') {
        Security::requireRole($auth, ['OWNER']);
        $body = Security::jsonBody();
        $name = Security::cleanString($body['name'] ?? '', 120);
        if (mb_strlen($name) < 2) {
            throw new AppError(400, 'Name must be at least 2 characters');
        }
        $email = Security::validateEmail($body['email'] ?? '');
        $password = Security::validatePassword($body['password'] ?? '');
        $role = (string)($body['role'] ?? 'STAFF');
        if (!in_array($role, ['MANAGER', 'STAFF'], true)) {
            throw new AppError(400, 'Role must be MANAGER or STAFF');
        }

        $usersCol = MongoDb::collection('users');
        if ($usersCol->findOne(['email' => $email])) {
            throw new AppError(409, 'An account with this email already exists.');
        }

        $id = $usersCol->insertOne([
            'name' => $name,
            'email' => $email,
            'passwordHash' => Security::hashPassword($password),
            'role' => $role,
            'emailVerified' => true,
            'emailVerifiedAt' => MongoDb::utcDate(),
            'verificationTokenHash' => null,
            'verificationExpires' => null,
            'resetTokenHash' => null,
            'resetExpires' => null,
            'loginOtpHash' => null,
            'loginOtpExpires' => null,
            'loginOtpAttempts' => 0,
            'businessId' => $bizOid,
            'createdAt' => MongoDb::utcDate(),
            'updatedAt' => MongoDb::utcDate(),
        ]);

        $member = $usersCol->findOne(
            ['_id' => MongoDb::objectId($id)],
            ['projection' => ['name' => 1, 'email' => 1, 'role' => 1, 'emailVerified' => 1, 'createdAt' => 1]]
        );
        Audit::log($bizId, $auth['user']['id'], 'ADD_TEAM_MEMBER', 'User', $id, "Added $role $email");
        Security::jsonResponse(201, ['member' => $member]);
    }

    if ($method === 'DELETE' && preg_match('#^/team/([a-f0-9]{24})$#i', $subPath, $m)) {
        Security::requireRole($auth, ['OWNER']);
        $targetId = $m[1];
        if ($targetId === $auth['user']['id']) {
            throw new AppError(400, 'You cannot remove your own owner account.');
        }
        $usersCol = MongoDb::collection('users');
        $target = $usersCol->findOne(['_id' => MongoDb::objectId($targetId), 'businessId' => $bizOid]);
        if (!$target) {
            throw new AppError(404, 'Team member not found.');
        }
        if (($target['role'] ?? '') === 'OWNER') {
            throw new AppError(403, 'Cannot delete another owner.');
        }
        $usersCol->deleteOne(['_id' => MongoDb::objectId($targetId)]);
        Security::jsonResponse(200, ['ok' => true]);
    }

    // ==================== 2-ADMIN OTP SYSTEM ====================
    if ($method === 'POST' && $subPath === '/admins/request-otp') {
        Security::requireRole($auth, ['OWNER']);
        $body = Security::jsonBody();
        $name = Security::cleanString($body['name'] ?? '', 120);
        if (mb_strlen($name) < 2) {
            throw new AppError(400, 'Admin name must be at least 2 characters');
        }
        $email = Security::validateEmail($body['email'] ?? '');
        $password = Security::validatePassword($body['password'] ?? '');

        $usersCol = MongoDb::collection('users');
        $currentAdmins = $usersCol->count(['businessId' => $bizOid, 'role' => 'OWNER']);
        if ($currentAdmins >= 2) {
            throw new AppError(400, 'Maximum 2 admins are allowed per business account.');
        }
        if ($usersCol->findOne(['email' => $email])) {
            throw new AppError(409, 'An account with this email already exists.');
        }

        $otpCode = Security::generateOtpCode();
        $passwordHash = Security::hashPassword($password);

        MongoDb::collection('businesses')->updateOne(
            ['_id' => $bizOid],
            ['$set' => [
                'pendingAdminAction' => 'ADD_ADMIN',
                'pendingAdminPayload' => json_encode(['name' => $name, 'email' => $email, 'passwordHash' => $passwordHash]),
                'pendingAdminOtpHash' => Security::sha256($otpCode),
                'pendingAdminOtpExpires' => MongoDb::utcDate((int)((time() + 10 * 60) * 1000)),
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        $bizName = $auth['business']['name'] ?? 'Stock. Go';
        $mailResult = Mailer::sendAuthEmail($config, [
            'to' => $auth['user']['email'],
            'subject' => 'Stock. Go — Authorize 2nd Admin OTP',
            'text' => "Your 6-digit OTP to authorize $name ($email) as 2nd Admin for $bizName is: $otpCode (valid 10 minutes).",
            'html' => "<p>Use this 6-digit OTP to grant full <strong>2nd Admin</strong> access for <strong>$name</strong> ($email) on <strong>$bizName</strong>:</p><h2 style=\"letter-spacing:4px;color:#0d4f84\">$otpCode</h2><p>This code expires in 10 minutes.</p>",
            'devToken' => $otpCode,
        ]);

        Audit::log($bizId, $auth['user']['id'], 'ADMIN_INVITE_OTP_REQUEST', 'Business', $bizId, "Requested OTP to authorize 2nd Admin $email");

        $resp = [
            'message' => $mailResult['delivered']
                ? "A 6-digit authorization OTP has been sent to {$auth['user']['email']}."
                : 'SMTP email could not be delivered (check Gmail App Password) — use the 6-digit OTP shown below.',
            'emailDelivery' => $mailResult['delivered'] ? 'sent' : 'dev_preview',
        ];
        if (!empty($mailResult['devToken'])) {
            $resp['devAdminOtp'] = $mailResult['devToken'];
        }
        Security::jsonResponse(200, $resp);
    }

    if ($method === 'POST' && $subPath === '/admins/remove-otp') {
        Security::requireRole($auth, ['OWNER']);
        $body = Security::jsonBody();
        $adminId = trim((string)($body['adminId'] ?? ''));
        $adminOid = MongoDb::tryObjectId($adminId);
        if (!$adminOid) {
            throw new AppError(400, 'Admin ID is required');
        }
        if ($adminId === $auth['user']['id']) {
            throw new AppError(400, 'You cannot remove your own active admin account.');
        }

        $target = MongoDb::collection('users')->findOne(['_id' => $adminOid, 'businessId' => $bizOid, 'role' => 'OWNER']);
        if (!$target) {
            throw new AppError(404, 'Second admin not found.');
        }

        $otpCode = Security::generateOtpCode();
        MongoDb::collection('businesses')->updateOne(
            ['_id' => $bizOid],
            ['$set' => [
                'pendingAdminAction' => 'REMOVE_ADMIN',
                'pendingAdminPayload' => json_encode(['targetUserId' => $target['id'], 'targetEmail' => $target['email']]),
                'pendingAdminOtpHash' => Security::sha256($otpCode),
                'pendingAdminOtpExpires' => MongoDb::utcDate((int)((time() + 10 * 60) * 1000)),
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        $mailResult = Mailer::sendAuthEmail($config, [
            'to' => $auth['user']['email'],
            'subject' => 'Stock. Go — Remove 2nd Admin OTP',
            'text' => "Your 6-digit OTP to remove admin access for {$target['email']} is: $otpCode (valid 10 minutes).",
            'html' => "<p>Use this 6-digit OTP to remove admin access for <strong>{$target['email']}</strong>:</p><h2 style=\"letter-spacing:4px;color:#0d4f84\">$otpCode</h2>",
            'devToken' => $otpCode,
        ]);

        $resp = [
            'message' => $mailResult['delivered']
                ? "A 6-digit confirmation OTP has been sent to {$auth['user']['email']}."
                : 'SMTP email could not be delivered (check Gmail App Password) — use the 6-digit OTP shown below.',
            'emailDelivery' => $mailResult['delivered'] ? 'sent' : 'dev_preview',
        ];
        if (!empty($mailResult['devToken'])) {
            $resp['devAdminOtp'] = $mailResult['devToken'];
        }
        Security::jsonResponse(200, $resp);
    }

    if ($method === 'POST' && $subPath === '/admins/confirm-otp') {
        Security::requireRole($auth, ['OWNER']);
        $body = Security::jsonBody();
        $otp = trim((string)($body['otp'] ?? ''));
        if (!preg_match('/^\d{6}$/', $otp)) {
            throw new AppError(400, 'Enter the 6-digit authorization OTP');
        }

        $bizCol = MongoDb::collection('businesses');
        $business = $bizCol->findOne(['_id' => $bizOid]);
        $expTs = $business && !empty($business['pendingAdminOtpExpires'])
            ? (strtotime((string)$business['pendingAdminOtpExpires']) ?: 0)
            : 0;

        if (
            !$business ||
            empty($business['pendingAdminAction']) ||
            empty($business['pendingAdminPayload']) ||
            empty($business['pendingAdminOtpHash']) ||
            $expTs <= time()
        ) {
            throw new AppError(400, 'Admin authorization OTP is missing or has expired. Request a new OTP.');
        }

        if (!hash_equals((string)$business['pendingAdminOtpHash'], Security::sha256($otp))) {
            throw new AppError(401, 'Incorrect 6-digit authorization OTP.');
        }

        $payload = json_decode((string)$business['pendingAdminPayload'], true);
        $usersCol = MongoDb::collection('users');

        if ($business['pendingAdminAction'] === 'ADD_ADMIN') {
            $currentAdmins = $usersCol->count(['businessId' => $bizOid, 'role' => 'OWNER']);
            if ($currentAdmins >= 2) {
                throw new AppError(400, 'Maximum 2 admins are allowed per business account.');
            }
            if ($usersCol->findOne(['email' => $payload['email']])) {
                throw new AppError(409, 'An account with this email already exists.');
            }

            $adminId = $usersCol->insertOne([
                'name' => $payload['name'],
                'email' => $payload['email'],
                'passwordHash' => $payload['passwordHash'],
                'role' => 'OWNER',
                'emailVerified' => true,
                'emailVerifiedAt' => MongoDb::utcDate(),
                'verificationTokenHash' => null,
                'verificationExpires' => null,
                'resetTokenHash' => null,
                'resetExpires' => null,
                'loginOtpHash' => null,
                'loginOtpExpires' => null,
                'loginOtpAttempts' => 0,
                'businessId' => $bizOid,
                'createdAt' => MongoDb::utcDate(),
                'updatedAt' => MongoDb::utcDate(),
            ]);

            $bizCol->updateOne(
                ['_id' => $bizOid],
                ['$set' => [
                    'pendingAdminAction' => null,
                    'pendingAdminPayload' => null,
                    'pendingAdminOtpHash' => null,
                    'pendingAdminOtpExpires' => null,
                    'updatedAt' => MongoDb::utcDate(),
                ]]
            );

            $admin = $usersCol->findOne(
                ['_id' => MongoDb::objectId($adminId)],
                ['projection' => ['name' => 1, 'email' => 1, 'role' => 1, 'emailVerified' => 1, 'createdAt' => 1]]
            );

            Audit::log($bizId, $auth['user']['id'], 'ADD_SECOND_ADMIN', 'User', $adminId, "Authorized 2nd Admin {$admin['email']} via OTP");

            try {
                Mailer::sendAuthEmail($config, [
                    'to' => $admin['email'],
                    'subject' => "You are now a 2nd Admin on {$business['name']}",
                    'text' => "{$auth['user']['name']} added you as a 2nd Admin for {$business['name']} on Stock. Go. You can sign in with your password or Email OTP at {$config['appUrl']}.",
                    'html' => "<p><strong>{$auth['user']['name']}</strong> added you as a <strong>2nd Admin</strong> for <strong>{$business['name']}</strong> on Stock. Go.</p><p>You have shared admin access and can sign in with your password or Email OTP.</p>",
                ]);
            } catch (Throwable) {
                // ignore non-fatal welcome mail error
            }

            Security::jsonResponse(201, [
                'message' => "{$admin['name']} added as 2nd Admin with shared business access.",
                'admin' => $admin,
            ]);
        }

        if ($business['pendingAdminAction'] === 'REMOVE_ADMIN') {
            $currentAdmins = $usersCol->count(['businessId' => $bizOid, 'role' => 'OWNER']);
            if ($currentAdmins <= 1) {
                throw new AppError(400, 'Cannot remove the only remaining admin.');
            }
            $targetOid = MongoDb::objectId((string)$payload['targetUserId']);
            $usersCol->deleteMany(['_id' => $targetOid, 'businessId' => $bizOid, 'role' => 'OWNER']);
            MongoDb::collection('sessions')->updateMany(
                ['userId' => $targetOid, 'revokedAt' => null],
                ['$set' => ['revokedAt' => MongoDb::utcDate()]]
            );

            $bizCol->updateOne(
                ['_id' => $bizOid],
                ['$set' => [
                    'pendingAdminAction' => null,
                    'pendingAdminPayload' => null,
                    'pendingAdminOtpHash' => null,
                    'pendingAdminOtpExpires' => null,
                    'updatedAt' => MongoDb::utcDate(),
                ]]
            );

            Audit::log($bizId, $auth['user']['id'], 'REMOVE_SECOND_ADMIN', 'User', (string)$payload['targetUserId'], "Removed 2nd Admin {$payload['targetEmail']} via OTP");
            Security::jsonResponse(200, ['message' => 'Second admin removed.', 'removedId' => $payload['targetUserId']]);
        }

        throw new AppError(400, 'Unknown pending admin action.');
    }

    if ($method === 'GET' && $subPath === '/audit') {
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $logs = MongoDb::collection('auditLogs')->findMany(
            ['businessId' => $bizOid],
            ['sort' => ['createdAt' => -1], 'limit' => 40]
        );
        $users = MongoDb::collection('users')->findMany(['businessId' => $bizOid]);
        $userById = [];
        foreach ($users as $u) {
            $userById[$u['id']] = ['name' => $u['name'], 'email' => $u['email'], 'role' => $u['role']];
        }
        foreach ($logs as &$l) {
            $uid = (string)($l['userId'] ?? '');
            $l['user'] = $uid !== '' ? ($userById[$uid] ?? null) : null;
        }
        unset($l);
        Security::jsonResponse(200, ['logs' => $logs]);
    }

    return false;
}
