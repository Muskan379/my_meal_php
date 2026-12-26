<?php
declare(strict_types=1);

function handleExpensesRoute(string $method, string $subPath, array $config): bool
{
    $auth = Security::requireAuth($config);
    Security::requireVerified($auth);
    $bizOid = MongoDb::objectId((string)$auth['user']['businessId']);

    if ($method === 'GET' && ($subPath === '' || $subPath === '/')) {
        $expenses = MongoDb::collection('expenses')->findMany(
            ['businessId' => $bizOid],
            ['sort' => ['date' => -1]]
        );
        $users = MongoDb::collection('users')->findMany(['businessId' => $bizOid]);
        $userById = [];
        foreach ($users as $u) {
            $userById[$u['id']] = ['id' => $u['id'], 'name' => $u['name']];
        }
        foreach ($expenses as &$e) {
            $cid = (string)($e['createdById'] ?? '');
            $e['createdBy'] = $cid !== '' ? ($userById[$cid] ?? null) : null;
        }
        unset($e);
        Security::jsonResponse(200, ['expenses' => $expenses]);
    }

    if ($method === 'POST' && ($subPath === '' || $subPath === '/')) {
        Security::requireRole($auth, ['OWNER', 'MANAGER', 'STAFF']);
        $body = Security::jsonBody();
        $title = Security::cleanString($body['title'] ?? '', 160);
        if ($title === '') {
            throw new AppError(400, 'Expense title is required');
        }
        $amount = round((float)($body['amount'] ?? 0), 2);
        if ($amount <= 0) {
            throw new AppError(400, 'Expense amount must be greater than zero');
        }
        $rawPaid = isset($body['paidAmount']) && $body['paidAmount'] !== '' ? (float)$body['paidAmount'] : $amount;
        if ($rawPaid < 0) {
            throw new AppError(400, 'Paid amount cannot be negative');
        }
        $paidAmount = min($amount, max(0.0, round($rawPaid, 2)));
        $dueAmount = max(0.0, round($amount - $paidAmount, 2));
        $paymentStatus = $dueAmount <= 0 ? 'PAID' : ($paidAmount > 0 ? 'PARTIAL' : 'UNPAID');

        $category = Security::cleanString($body['category'] ?? 'General', 80) ?: 'General';
        $vendor = Security::cleanString($body['vendor'] ?? '', 160);
        $note = Security::cleanString($body['note'] ?? '', 500);
        $dateUtc = MongoDb::utcDateFromIso(isset($body['date']) ? (string)$body['date'] : null);

        $id = MongoDb::collection('expenses')->insertOne([
            'businessId' => $bizOid,
            'createdById' => MongoDb::objectId($auth['user']['id']),
            'title' => $title,
            'category' => $category,
            'amount' => $amount,
            'paidAmount' => $paidAmount,
            'dueAmount' => $dueAmount,
            'paymentStatus' => $paymentStatus,
            'vendor' => $vendor,
            'note' => $note,
            'date' => $dateUtc,
            'createdAt' => MongoDb::utcDate(),
        ]);

        $expense = MongoDb::collection('expenses')->findOne(['_id' => MongoDb::objectId($id)]);
        $expense['createdBy'] = ['id' => $auth['user']['id'], 'name' => $auth['user']['name']];
        Security::jsonResponse(201, ['expense' => $expense]);
    }

    if ($method === 'POST' && preg_match('#^/([a-f0-9]{24})/pay$#i', $subPath, $m)) {
        Security::requireRole($auth, ['OWNER', 'MANAGER', 'STAFF']);
        $body = Security::jsonBody();
        $amount = (float)($body['amount'] ?? 0);
        if ($amount <= 0) {
            throw new AppError(400, 'Payment amount must be greater than zero');
        }

        $expOid = MongoDb::objectId($m[1]);
        $col = MongoDb::collection('expenses');
        $existing = $col->findOne(['_id' => $expOid, 'businessId' => $bizOid]);
        if (!$existing) {
            throw new AppError(404, 'Expense not found.');
        }
        $due = (float)($existing['dueAmount'] ?? 0);
        if ($due <= 0) {
            throw new AppError(400, 'Expense is already fully paid.');
        }

        $applied = min($due, round($amount, 2));
        $paidAmount = round((float)$existing['paidAmount'] + $applied, 2);
        $dueAmount = max(0.0, round((float)$existing['amount'] - $paidAmount, 2));
        $paymentStatus = $dueAmount <= 0 ? 'PAID' : 'PARTIAL';

        $col->updateOne(
            ['_id' => $expOid],
            ['$set' => [
                'paidAmount' => $paidAmount,
                'dueAmount' => $dueAmount,
                'paymentStatus' => $paymentStatus,
            ]]
        );
        $expense = $col->findOne(['_id' => $expOid]);
        Security::jsonResponse(200, ['expense' => $expense]);
    }

    if ($method === 'DELETE' && preg_match('#^/([a-f0-9]{24})$#i', $subPath, $m)) {
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $expOid = MongoDb::objectId($m[1]);
        $col = MongoDb::collection('expenses');
        $existing = $col->findOne(['_id' => $expOid, 'businessId' => $bizOid]);
        if (!$existing) {
            throw new AppError(404, 'Expense not found.');
        }
        $col->deleteOne(['_id' => $expOid]);
        Security::jsonResponse(200, ['ok' => true]);
    }

    return false;
}
