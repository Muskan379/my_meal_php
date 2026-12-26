<?php
declare(strict_types=1);

/**
 * End-to-end API integration test suite for Stock. Go (PHP + MongoDB).
 * Runs against a local test HTTP server pointed at the configured MongoDB database,
 * exercising clean test tenants and cleaning up all created test documents afterwards.
 */

$baseUrl = $argv[1] ?? 'http://127.0.0.1:18080';

require_once __DIR__ . '/../api/lib/Mongo.php';
$config = require __DIR__ . '/../config/env.php';
MongoDb::init($config);

$passed = 0;
$failed = 0;
$createdBizIds = [];

function assertTrue(bool $cond, string $label): void
{
    global $passed, $failed;
    if ($cond) {
        $passed++;
        echo "  [PASS] $label\n";
    } else {
        $failed++;
        echo "  [FAIL] $label\n";
    }
}

function httpCall(string $method, string $path, ?array $body = null, ?string $token = null): array
{
    global $baseUrl;
    $ch = curl_init($baseUrl . $path);
    $headers = ['Accept: application/json'];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
    }
    if ($token !== null) {
        $headers[] = 'Authorization: Bearer ' . $token;
    }

    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_TIMEOUT, 15);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }

    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    if ($raw === false) {
        throw new RuntimeException("HTTP error for $method $path: $err");
    }
    $decoded = json_decode($raw, true);
    return ['status' => $status, 'raw' => $raw, 'json' => is_array($decoded) ? $decoded : null];
}

function extractOtpForUser(string $email, string $fieldHash, string $salt = ''): string
{
    // Used only if SMTP delivered an email externally instead of returning a dev OTP.
    // Wait: SHA256(6-digit) can't be reversed except via known small space in test harness if needed,
    // so during test server startup we can also read dev* keys or override hash with known OTP in test DB.
    return $salt;
}

echo "Running Stock. Go PHP + MongoDB E2E Suite against $baseUrl\n\n";

try {
    // 1. Static HTML & Health check
    $home = httpCall('GET', '/');
    assertTrue($home['status'] === 200 && str_contains($home['raw'], 'Stock. Go'), 'GET / serves public/index.html');

    $health = httpCall('GET', '/api/health');
    assertTrue($health['status'] === 200 && ($health['json']['status'] ?? '') === 'ok' && ($health['json']['engine'] ?? '') === 'mongodb' && ($health['json']['db'] ?? '') === 'connected', 'GET /api/health returns MongoDB ok');

    // 2. Unauthenticated rejection
    $unauth = httpCall('GET', '/api/products');
    assertTrue($unauth['status'] === 401, 'GET /api/products rejects unauthenticated requests with 401');

    // 3. Signup Tenant A & Tenant B
    $suffix = bin2hex(random_bytes(4));
    $emailA = "owner_a_$suffix@test.local";
    $emailB = "owner_b_$suffix@test.local";
    $passA = 'TestPass#1234';

    $sigA = httpCall('POST', '/api/auth/signup', [
        'name' => 'Test Owner A',
        'businessName' => "Traders Alpha $suffix",
        'email' => $emailA,
        'password' => $passA,
    ]);
    assertTrue($sigA['status'] === 201 && !empty($sigA['json']['user']['id']), 'POST /api/auth/signup creates Tenant A');
    $bizAId = (string)$sigA['json']['user']['businessId'];
    $createdBizIds[] = $bizAId;

    // Ensure known verification OTP if SMTP happened to succeed
    $verifyOtpA = $sigA['json']['devVerificationToken'] ?? null;
    if (!$verifyOtpA) {
        $verifyOtpA = '112233';
        MongoDb::collection('users')->updateOne(
            ['email' => $emailA],
            ['$set' => ['verificationTokenHash' => hash('sha256', $verifyOtpA)]]
        );
    }

    // Verify login blocked before verification
    $preLogin = httpCall('POST', '/api/auth/login', ['email' => $emailA, 'password' => $passA]);
    assertTrue($preLogin['status'] === 403 && ($preLogin['json']['code'] ?? '') === 'EMAIL_NOT_VERIFIED', 'Unverified user blocked with 403 EMAIL_NOT_VERIFIED');

    // 4. Verify Email OTP
    $verA = httpCall('POST', '/api/auth/verify-email', ['email' => $emailA, 'otp' => $verifyOtpA]);
    assertTrue($verA['status'] === 200 && !empty($verA['json']['token']), 'POST /api/auth/verify-email verifies email and returns session token');
    $tokenA = (string)$verA['json']['token'];

    // 5. Passwordless Email OTP Login
    $otpReq = httpCall('POST', '/api/auth/login-otp/request', ['email' => $emailA]);
    assertTrue($otpReq['status'] === 200, 'POST /api/auth/login-otp/request succeeds');
    $loginOtpA = $otpReq['json']['devLoginOtp'] ?? null;
    if (!$loginOtpA) {
        $loginOtpA = '445566';
        MongoDb::collection('users')->updateOne(['email' => $emailA], ['$set' => ['loginOtpHash' => hash('sha256', $loginOtpA)]]);
    }
    $otpVer = httpCall('POST', '/api/auth/login-otp/verify', ['email' => $emailA, 'otp' => $loginOtpA]);
    assertTrue($otpVer['status'] === 200 && !empty($otpVer['json']['token']), 'POST /api/auth/login-otp/verify issues session token');
    $tokenA = (string)$otpVer['json']['token'];

    // 6. Forgot & Reset Password OTP
    $fp = httpCall('POST', '/api/auth/forgot-password', ['email' => $emailA]);
    assertTrue($fp['status'] === 200, 'POST /api/auth/forgot-password succeeds');
    $resetOtp = $fp['json']['devResetToken'] ?? null;
    if (!$resetOtp) {
        $resetOtp = '778899';
        MongoDb::collection('users')->updateOne(['email' => $emailA], ['$set' => ['resetTokenHash' => hash('sha256', $resetOtp)]]);
    }
    $newPassA = 'UpdatedPass#5678';
    $rp = httpCall('POST', '/api/auth/reset-password', ['email' => $emailA, 'otp' => $resetOtp, 'password' => $newPassA]);
    assertTrue($rp['status'] === 200, 'POST /api/auth/reset-password updates password');

    $reLogin = httpCall('POST', '/api/auth/login', ['email' => $emailA, 'password' => $newPassA]);
    assertTrue($reLogin['status'] === 200 && !empty($reLogin['json']['token']), 'Login succeeds with reset password');
    $tokenA = (string)$reLogin['json']['token'];

    // 7. Inventory CRUD: Product, Bulk, Category, Stock Move (Purchase + Partial Sale), Payment Settlement, Expense
    $prodRes = httpCall('POST', '/api/products', [
        'name' => 'Premium Tea 1kg',
        'category' => 'Groceries',
        'unit' => 'Bag',
        'purchasePrice' => 100,
        'sellingPrice' => 150,
        'quantity' => 10,
        'lowStockLimit' => 5,
    ], $tokenA);
    assertTrue($prodRes['status'] === 201 && !empty($prodRes['json']['product']['id']), 'POST /api/products creates product with opening stock');
    $prodId = (string)$prodRes['json']['product']['id'];

    // Purchase 10 more @ 100 (paid 600, due 400)
    $buyRes = httpCall('POST', '/api/transactions/move', [
        'type' => 'in',
        'productId' => $prodId,
        'quantity' => 10,
        'rate' => 100,
        'paidAmount' => 600,
        'counterparty' => 'Assam Estate',
        'reference' => 'PO-1',
    ], $tokenA);
    assertTrue($buyRes['status'] === 201 && ($buyRes['json']['product']['quantity'] ?? 0) === 20, 'Stock In updates quantity to 20');
    assertTrue((float)($buyRes['json']['transaction']['dueAmount'] ?? 0) === 400.0, 'Partial purchase tracks payable dueAmount=400');

    // Sale 5 units @ 150 = 750 revenue, COGS = 5*100 = 500, paid 500, due 250
    $sellRes = httpCall('POST', '/api/transactions/move', [
        'type' => 'out',
        'productId' => $prodId,
        'quantity' => 5,
        'rate' => 150,
        'paidAmount' => 500,
        'counterparty' => 'City Mart',
        'reference' => 'INV-1',
    ], $tokenA);
    assertTrue($sellRes['status'] === 201 && ($sellRes['json']['product']['quantity'] ?? 0) === 15, 'Stock Out updates quantity to 15');
    $saleTxnId = (string)$sellRes['json']['transaction']['id'];

    // Operating Expense: 100
    $expRes = httpCall('POST', '/api/expenses', [
        'title' => 'Shop Delivery',
        'category' => 'Logistics',
        'amount' => 100,
        'paidAmount' => 100,
    ], $tokenA);
    assertTrue($expRes['status'] === 201, 'POST /api/expenses records operating expense');

    // Financial Analytics: Revenue 750, COGS 500, Gross Profit 250, OpExp 100, Net Profit 150, Stock Value 15*100=1500
    $anRes = httpCall('GET', '/api/analytics/financial?period=monthly', null, $tokenA);
    $sum = $anRes['json']['summary'] ?? [];
    assertTrue(
        $anRes['status'] === 200 &&
        (float)($sum['totalSalesRevenue'] ?? -1) === 750.0 &&
        (float)($sum['cogs'] ?? -1) === 500.0 &&
        (float)($sum['grossProfit'] ?? -1) === 250.0 &&
        (float)($sum['netProfit'] ?? -1) === 150.0 &&
        (float)($sum['stockPurchaseValue'] ?? -1) === 1500.0 &&
        (float)($sum['outstandingReceivables'] ?? -1) === 250.0 &&
        (float)($sum['outstandingPayables'] ?? -1) === 400.0,
        'Analytics computes exact Revenue (750), COGS (500), Gross (250), Net (150), Stock (1500), Recv (250), Pay (400)'
    );

    // Settle sale payment (+250 -> due becomes 0)
    $settle = httpCall('POST', "/api/transactions/$saleTxnId/payments", ['amount' => 250, 'method' => 'UPI'], $tokenA);
    assertTrue($settle['status'] === 201 && (float)($settle['json']['transaction']['dueAmount'] ?? -1) === 0.0 && ($settle['json']['transaction']['paymentStatus'] ?? '') === 'PAID', 'Payment settlement clears dueAmount to 0 and status PAID');

    // Reports JSON & CSV
    $repJson = httpCall('GET', '/api/reports/generate?type=sales&format=json&period=monthly', null, $tokenA);
    assertTrue($repJson['status'] === 200 && count($repJson['json']['records'] ?? []) === 1, 'Sales JSON report returns 1 sale');

    $repCsv = httpCall('GET', '/api/reports/generate?type=financial&format=csv&period=monthly', null, $tokenA);
    assertTrue($repCsv['status'] === 200 && str_contains($repCsv['raw'], 'Sales Revenue'), 'Financial CSV report exports CSV headers');

    // 8. Multi-tenant isolation & RBAC STAFF 403
    $sigB = httpCall('POST', '/api/auth/signup', [
        'name' => 'Owner B',
        'businessName' => "Beta Co $suffix",
        'email' => $emailB,
        'password' => $passA,
    ]);
    $createdBizIds[] = (string)$sigB['json']['user']['businessId'];
    $verOtpB = $sigB['json']['devVerificationToken'] ?? '112233';
    if (empty($sigB['json']['devVerificationToken'])) {
        MongoDb::collection('users')->updateOne(['email' => $emailB], ['$set' => ['verificationTokenHash' => hash('sha256', $verOtpB)]]);
    }
    $verB = httpCall('POST', '/api/auth/verify-email', ['email' => $emailB, 'otp' => $verOtpB]);
    $tokenB = (string)$verB['json']['token'];
    $bProds = httpCall('GET', '/api/products', null, $tokenB);
    assertTrue($bProds['status'] === 200 && count($bProds['json']['products'] ?? []) === 0, 'Multi-tenant isolation: Tenant B sees 0 products from Tenant A');

    // Add STAFF member & check 403 on delete product & restore
    $staffEmail = "staff_$suffix@test.local";
    $staffRes = httpCall('POST', '/api/settings/team', [
        'name' => 'Staff One',
        'email' => $staffEmail,
        'password' => 'StaffPass#123',
        'role' => 'STAFF',
    ], $tokenA);
    assertTrue($staffRes['status'] === 201, 'Owner creates STAFF account');
    $staffLogin = httpCall('POST', '/api/auth/login', ['email' => $staffEmail, 'password' => 'StaffPass#123']);
    $staffToken = (string)$staffLogin['json']['token'];
    $staffDel = httpCall('DELETE', "/api/products/$prodId", null, $staffToken);
    assertTrue($staffDel['status'] === 403, 'RBAC: STAFF blocked with 403 when trying to delete product');

    // 9. 2-Admin OTP flow (add 2nd admin, enforce max 2, remove 2nd admin)
    $admin2Email = "admin2_$suffix@test.local";
    $admReq = httpCall('POST', '/api/settings/admins/request-otp', [
        'name' => 'Partner Admin',
        'email' => $admin2Email,
        'password' => 'Partner#1234',
    ], $tokenA);
    assertTrue($admReq['status'] === 200, '2-Admin OTP add requested');
    $admOtp = $admReq['json']['devAdminOtp'] ?? null;
    if (!$admOtp) {
        $admOtp = '246810';
        MongoDb::collection('businesses')->updateOne(['_id' => MongoDb::objectId($bizAId)], ['$set' => ['pendingAdminOtpHash' => hash('sha256', $admOtp)]]);
    }
    $admConf = httpCall('POST', '/api/settings/admins/confirm-otp', ['otp' => $admOtp], $tokenA);
    assertTrue($admConf['status'] === 201 && !empty($admConf['json']['admin']['id']), '2nd Admin authorized via OTP');
    $admin2Id = (string)$admConf['json']['admin']['id'];

    // Cap at 2 admins
    $adm3 = httpCall('POST', '/api/settings/admins/request-otp', [
        'name' => 'Third Admin',
        'email' => "admin3_$suffix@test.local",
        'password' => 'Partner#1234',
    ], $tokenA);
    assertTrue($adm3['status'] === 400, 'Enforces maximum 2 Admins per business');

    // Remove 2nd admin via OTP
    $remReq = httpCall('POST', '/api/settings/admins/remove-otp', ['adminId' => $admin2Id], $tokenA);
    assertTrue($remReq['status'] === 200, '2-Admin OTP removal requested');
    $remOtp = $remReq['json']['devAdminOtp'] ?? null;
    if (!$remOtp) {
        $remOtp = '135790';
        MongoDb::collection('businesses')->updateOne(['_id' => MongoDb::objectId($bizAId)], ['$set' => ['pendingAdminOtpHash' => hash('sha256', $remOtp)]]);
    }
    $remConf = httpCall('POST', '/api/settings/admins/confirm-otp', ['otp' => $remOtp], $tokenA);
    assertTrue($remConf['status'] === 200, '2nd Admin removed via OTP confirmation');

    // 10. Backup Export, Reset & Restore
    $bkExp = httpCall('GET', '/api/backup/export', null, $tokenA);
    assertTrue($bkExp['status'] === 200 && count($bkExp['json']['data']['products'] ?? []) === 1, 'Backup export includes Tenant A product');

    $resetRes = httpCall('POST', '/api/backup/reset', [], $tokenA);
    assertTrue($resetRes['status'] === 200, 'Owner reset succeeds');
    $afterReset = httpCall('GET', '/api/products', null, $tokenA);
    assertTrue(count($afterReset['json']['products'] ?? []) === 0, 'After reset, products count is 0');

    $restoreRes = httpCall('POST', '/api/backup/restore', $bkExp['json'], $tokenA);
    assertTrue($restoreRes['status'] === 200 && ($restoreRes['json']['products'] ?? 0) === 1, 'Backup restore recovers products cleanly');

    // 11. Logout invalidates token
    $outRes = httpCall('POST', '/api/auth/logout', [], $tokenA);
    assertTrue($outRes['status'] === 200, 'POST /api/auth/logout succeeds');
    $afterOut = httpCall('GET', '/api/auth/me', null, $tokenA);
    assertTrue($afterOut['status'] === 401, 'Logged-out session token is rejected with 401');
} finally {
    // Clean up test tenant records from MongoDB
    foreach ($createdBizIds as $bid) {
        try {
            $bOid = MongoDb::objectId($bid);
            foreach (['payments', 'expenses', 'transactions', 'products', 'categories', 'auditLogs', 'sessions', 'users'] as $col) {
                if ($col === 'sessions') {
                    // Sessions tie to userId
                    $uRows = MongoDb::collection('users')->findMany(['businessId' => $bOid]);
                    foreach ($uRows as $u) {
                        MongoDb::collection('sessions')->deleteMany(['userId' => MongoDb::objectId($u['id'])]);
                    }
                    continue;
                }
                MongoDb::collection($col)->deleteMany(['businessId' => $bOid]);
            }
            MongoDb::collection('businesses')->deleteOne(['_id' => $bOid]);
        } catch (Throwable $e) {
            // ignore cleanup errors
        }
    }
}

echo "\nResults: $passed passed, $failed failed.\n";
exit($failed > 0 ? 1 : 0);
