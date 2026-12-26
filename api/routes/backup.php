<?php
declare(strict_types=1);

function handleBackupRoute(string $method, string $subPath, array $config): bool
{
    $auth = Security::requireAuth($config);
    Security::requireVerified($auth);
    $bizId = (string)$auth['user']['businessId'];
    $bizOid = MongoDb::objectId($bizId);
    $userOid = MongoDb::objectId($auth['user']['id']);

    if ($method === 'GET' && $subPath === '/export') {
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $business = MongoDb::collection('businesses')->findOne(['_id' => $bizOid]);
        $categories = MongoDb::collection('categories')->findMany(['businessId' => $bizOid], ['sort' => ['name' => 1]]);
        $catById = [];
        foreach ($categories as $c) {
            $catById[$c['id']] = $c['name'];
        }
        $products = MongoDb::collection('products')->findMany(['businessId' => $bizOid], ['sort' => ['name' => 1]]);
        $transactions = MongoDb::collection('transactions')->findMany(['businessId' => $bizOid], ['sort' => ['date' => -1]]);
        $payments = MongoDb::collection('payments')->findMany(['businessId' => $bizOid], ['sort' => ['paidAt' => -1]]);
        $expenses = MongoDb::collection('expenses')->findMany(['businessId' => $bizOid], ['sort' => ['date' => -1]]);

        Audit::log(
            $bizId,
            $auth['user']['id'],
            'BACKUP_EXPORT',
            'Business',
            $bizId,
            'Exported ' . count($products) . ' products, ' . count($transactions) . ' transactions, ' . count($expenses) . ' expenses'
        );

        Security::jsonResponse(200, [
            'app' => 'Stock. Go',
            'version' => 2,
            'exportedAt' => gmdate('Y-m-d\TH:i:s.000\Z'),
            'data' => [
                'settings' => [
                    'businessName' => $business['name'] ?? 'Stock. Go',
                    'ownerName' => $business['ownerName'] ?? '',
                    'currency' => $business['currency'] ?? '$',
                    'lowStockGlobal' => (int)($business['lowStockGlobal'] ?? 10),
                ],
                'categories' => array_map(static fn(array $c): string => $c['name'], $categories),
                'products' => array_map(static fn(array $p): array => [
                    'id' => $p['id'],
                    'name' => $p['name'],
                    'sku' => $p['sku'] ?? '',
                    'category' => $catById[(string)($p['categoryId'] ?? '')] ?? 'General',
                    'unit' => $p['unit'] ?? 'Piece',
                    'purchasePrice' => (float)($p['purchasePrice'] ?? 0),
                    'sellingPrice' => (float)($p['sellingPrice'] ?? 0),
                    'quantity' => (int)($p['quantity'] ?? 0),
                    'lowStockLimit' => (int)($p['lowStockLimit'] ?? 5),
                    'supplier' => $p['supplier'] ?? '',
                    'notes' => $p['notes'] ?? '',
                    'createdAt' => $p['createdAt'] ?? null,
                    'updatedAt' => $p['updatedAt'] ?? null,
                ], $products),
                'transactions' => $transactions,
                'payments' => $payments,
                'expenses' => $expenses,
            ],
        ]);
    }

    if ($method === 'POST' && $subPath === '/restore') {
        Security::requireRole($auth, ['OWNER']);
        $body = Security::jsonBody();
        $data = $body['data'] ?? null;
        if (!is_array($data) || !isset($data['products']) || !is_array($data['products'])) {
            throw new AppError(400, 'This file is not a Stock. Go backup file.');
        }

        $categories = is_array($data['categories'] ?? null) ? $data['categories'] : [];
        $products = $data['products'];
        $transactions = is_array($data['transactions'] ?? null) ? $data['transactions'] : [];
        $expenses = is_array($data['expenses'] ?? null) ? $data['expenses'] : [];
        $settings = is_array($data['settings'] ?? null) ? $data['settings'] : null;

        // Clear isolated business collections
        MongoDb::collection('payments')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('transactions')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('expenses')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('products')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('categories')->deleteMany(['businessId' => $bizOid]);

        if ($settings !== null) {
            $cur = (string)($settings['currency'] ?? ($auth['business']['currency'] ?? '$'));
            if (!in_array($cur, ['$', '€', '£', '₹', '¥', 'R'], true)) {
                $cur = '$';
            }
            MongoDb::collection('businesses')->updateOne(
                ['_id' => $bizOid],
                ['$set' => [
                    'name' => Security::cleanString($settings['businessName'] ?? $auth['business']['name'], 120) ?: 'Stock. Go',
                    'ownerName' => Security::cleanString($settings['ownerName'] ?? ($auth['business']['ownerName'] ?? ''), 120),
                    'currency' => $cur,
                    'lowStockGlobal' => max(0, (int)($settings['lowStockGlobal'] ?? 10)),
                    'updatedAt' => MongoDb::utcDate(),
                ]]
            );
        }

        $catNames = [];
        foreach ($categories as $c) {
            $cName = is_string($c) ? trim($c) : trim((string)($c['name'] ?? ''));
            if ($cName !== '') {
                $catNames[strtolower($cName)] = $cName;
            }
        }
        foreach ($products as $p) {
            $cName = trim((string)($p['category'] ?? '')) ?: 'General';
            $catNames[strtolower($cName)] = $cName;
        }
        if (empty($catNames)) {
            $catNames['general'] = 'General';
        }

        $catMap = [];
        $catCol = MongoDb::collection('categories');
        foreach ($catNames as $lower => $cName) {
            $cid = $catCol->insertOne([
                'businessId' => $bizOid,
                'name' => $cName,
                'nameLower' => $lower,
                'createdAt' => MongoDb::utcDate(),
                'updatedAt' => MongoDb::utcDate(),
            ]);
            $catMap[$lower] = MongoDb::objectId($cid);
        }

        $prodCol = MongoDb::collection('products');
        $prodOldToNew = [];
        $restoredProducts = 0;
        foreach ($products as $p) {
            $pName = trim((string)($p['name'] ?? ''));
            if ($pName === '') {
                continue;
            }
            $cName = trim((string)($p['category'] ?? '')) ?: 'General';
            $catOid = $catMap[strtolower($cName)] ?? reset($catMap);
            $pid = $prodCol->insertOne([
                'businessId' => $bizOid,
                'categoryId' => $catOid,
                'name' => $pName,
                'nameLower' => strtolower($pName),
                'sku' => (string)($p['sku'] ?? ''),
                'unit' => (string)($p['unit'] ?? 'Piece'),
                'purchasePrice' => max(0.0, (float)($p['purchasePrice'] ?? 0)),
                'sellingPrice' => max(0.0, (float)($p['sellingPrice'] ?? 0)),
                'quantity' => max(0, (int)($p['quantity'] ?? 0)),
                'lowStockLimit' => max(0, (int)($p['lowStockLimit'] ?? 5)),
                'supplier' => (string)($p['supplier'] ?? ''),
                'notes' => (string)($p['notes'] ?? ''),
                'createdAt' => MongoDb::utcDate(),
                'updatedAt' => MongoDb::utcDate(),
            ]);
            $newOid = MongoDb::objectId($pid);
            if (!empty($p['id'])) {
                $prodOldToNew[(string)$p['id']] = $newOid;
            }
            $prodOldToNew[strtolower($pName)] = $newOid;
            $restoredProducts++;
        }

        $txnCol = MongoDb::collection('transactions');
        $restoredTxns = 0;
        foreach ($transactions as $t) {
            $qty = max(1, (int)($t['quantity'] ?? 1));
            $rate = max(0.0, (float)($t['rate'] ?? 0));
            $total = max(0.0, (float)($t['totalAmount'] ?? ($qty * $rate)));
            $paid = isset($t['paidAmount']) ? min($total, max(0.0, (float)$t['paidAmount'])) : $total;
            $due = max(0.0, $total - $paid);
            $status = $due <= 0 ? 'PAID' : ($paid > 0 ? 'PARTIAL' : 'UNPAID');
            $mappedProdOid = null;
            if (!empty($t['productId']) && isset($prodOldToNew[(string)$t['productId']])) {
                $mappedProdOid = $prodOldToNew[(string)$t['productId']];
            } elseif (!empty($t['productName']) && isset($prodOldToNew[strtolower((string)$t['productName'])])) {
                $mappedProdOid = $prodOldToNew[strtolower((string)$t['productName'])];
            }
            $tType = in_array($t['type'] ?? '', ['in', 'out', 'adjustment'], true) ? $t['type'] : 'in';

            $txnCol->insertOne([
                'businessId' => $bizOid,
                'productId' => $mappedProdOid,
                'createdById' => $userOid,
                'type' => $tType,
                'productName' => (string)($t['productName'] ?? 'Item'),
                'quantity' => $qty,
                'unit' => (string)($t['unit'] ?? 'Piece'),
                'rate' => $rate,
                'costRate' => (float)($t['costRate'] ?? $rate),
                'totalAmount' => $total,
                'paidAmount' => $paid,
                'dueAmount' => $due,
                'paymentStatus' => $status,
                'counterparty' => (string)($t['counterparty'] ?? ''),
                'reference' => (string)($t['reference'] ?? ''),
                'note' => (string)($t['note'] ?? ''),
                'date' => MongoDb::utcDateFromIso(isset($t['date']) ? (string)$t['date'] : null),
                'createdAt' => MongoDb::utcDate(),
            ]);
            $restoredTxns++;
        }

        $expCol = MongoDb::collection('expenses');
        $restoredExpenses = 0;
        foreach ($expenses as $e) {
            $amt = max(0.0, (float)($e['amount'] ?? 0));
            if ($amt <= 0) {
                continue;
            }
            $paid = isset($e['paidAmount']) ? min($amt, max(0.0, (float)$e['paidAmount'])) : $amt;
            $due = max(0.0, $amt - $paid);
            $expCol->insertOne([
                'businessId' => $bizOid,
                'createdById' => $userOid,
                'title' => (string)($e['title'] ?? 'Expense'),
                'category' => (string)($e['category'] ?? 'General'),
                'amount' => $amt,
                'paidAmount' => $paid,
                'dueAmount' => $due,
                'paymentStatus' => $due <= 0 ? 'PAID' : ($paid > 0 ? 'PARTIAL' : 'UNPAID'),
                'vendor' => (string)($e['vendor'] ?? ''),
                'note' => (string)($e['note'] ?? ''),
                'date' => MongoDb::utcDateFromIso(isset($e['date']) ? (string)$e['date'] : null),
                'createdAt' => MongoDb::utcDate(),
            ]);
            $restoredExpenses++;
        }

        Audit::log($bizId, $auth['user']['id'], 'BACKUP_RESTORE', 'Business', $bizId, "Restored $restoredProducts products, $restoredTxns transactions, $restoredExpenses expenses");
        Security::jsonResponse(200, [
            'ok' => true,
            'products' => $restoredProducts,
            'transactions' => $restoredTxns,
            'expenses' => $restoredExpenses,
        ]);
    }

    if ($method === 'POST' && $subPath === '/import-products') {
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $body = Security::jsonBody();
        $items = $body['products'] ?? null;
        if (!is_array($items) || count($items) < 1 || count($items) > 500) {
            throw new AppError(400, 'Provide between 1 and 500 products');
        }

        $parsed = array_map('validateProductPayload', $items);
        $prodCol = MongoDb::collection('products');
        $txnCol = MongoDb::collection('transactions');
        $added = 0;
        $updated = 0;

        foreach ($parsed as $item) {
            $cat = resolveOrCreateCategory($bizId, $item['category']);
            $existing = $prodCol->findOne(['businessId' => $bizOid, 'nameLower' => $item['nameLower']]);
            if ($existing) {
                $prodCol->updateOne(
                    ['_id' => MongoDb::objectId($existing['id'])],
                    ['$set' => [
                        'categoryId' => MongoDb::objectId($cat['id']),
                        'sku' => $item['sku'],
                        'unit' => $item['unit'],
                        'purchasePrice' => $item['purchasePrice'],
                        'sellingPrice' => $item['sellingPrice'],
                        'quantity' => $item['quantity'],
                        'lowStockLimit' => $item['lowStockLimit'],
                        'supplier' => $item['supplier'],
                        'notes' => $item['notes'],
                        'updatedAt' => MongoDb::utcDate(),
                    ]]
                );
                $diff = $item['quantity'] - (int)$existing['quantity'];
                if ($diff !== 0) {
                    $rate = $diff > 0 ? $item['purchasePrice'] : $item['sellingPrice'];
                    $total = round(abs($diff) * $rate, 2);
                    $txnCol->insertOne([
                        'businessId' => $bizOid,
                        'productId' => MongoDb::objectId($existing['id']),
                        'createdById' => $userOid,
                        'type' => $diff > 0 ? 'in' : 'out',
                        'productName' => $item['name'],
                        'quantity' => abs($diff),
                        'unit' => $item['unit'],
                        'rate' => $rate,
                        'costRate' => $item['purchasePrice'],
                        'totalAmount' => $total,
                        'paidAmount' => $total,
                        'dueAmount' => 0.0,
                        'paymentStatus' => 'PAID',
                        'counterparty' => '',
                        'reference' => 'ADJ',
                        'note' => 'CSV import adjustment',
                        'date' => MongoDb::utcDate(),
                        'createdAt' => MongoDb::utcDate(),
                    ]);
                }
                $updated++;
            } else {
                $pid = $prodCol->insertOne([
                    'businessId' => $bizOid,
                    'categoryId' => MongoDb::objectId($cat['id']),
                    'name' => $item['name'],
                    'nameLower' => $item['nameLower'],
                    'sku' => $item['sku'],
                    'unit' => $item['unit'],
                    'purchasePrice' => $item['purchasePrice'],
                    'sellingPrice' => $item['sellingPrice'],
                    'quantity' => $item['quantity'],
                    'lowStockLimit' => $item['lowStockLimit'],
                    'supplier' => $item['supplier'],
                    'notes' => $item['notes'],
                    'createdAt' => MongoDb::utcDate(),
                    'updatedAt' => MongoDb::utcDate(),
                ]);
                if ($item['quantity'] > 0) {
                    $total = round($item['quantity'] * $item['purchasePrice'], 2);
                    $txnCol->insertOne([
                        'businessId' => $bizOid,
                        'productId' => MongoDb::objectId($pid),
                        'createdById' => $userOid,
                        'type' => 'in',
                        'productName' => $item['name'],
                        'quantity' => $item['quantity'],
                        'unit' => $item['unit'],
                        'rate' => $item['purchasePrice'],
                        'costRate' => $item['purchasePrice'],
                        'totalAmount' => $total,
                        'paidAmount' => $total,
                        'dueAmount' => 0.0,
                        'paymentStatus' => 'PAID',
                        'counterparty' => $item['supplier'],
                        'reference' => 'OPEN',
                        'note' => 'Opening stock (CSV import)',
                        'date' => MongoDb::utcDate(),
                        'createdAt' => MongoDb::utcDate(),
                    ]);
                }
                $added++;
            }
        }

        Security::jsonResponse(200, ['ok' => true, 'added' => $added, 'updated' => $updated]);
    }

    if ($method === 'POST' && $subPath === '/reset') {
        Security::requireRole($auth, ['OWNER']);
        MongoDb::collection('payments')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('transactions')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('expenses')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('products')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('categories')->deleteMany(['businessId' => $bizOid]);
        MongoDb::collection('categories')->insertOne([
            'businessId' => $bizOid,
            'name' => 'General',
            'nameLower' => 'general',
            'createdAt' => MongoDb::utcDate(),
            'updatedAt' => MongoDb::utcDate(),
        ]);

        Audit::log($bizId, $auth['user']['id'], 'RESET_DATA', 'Business', $bizId, 'All business inventory, transactions, and expenses cleared by owner');
        Security::jsonResponse(200, ['ok' => true]);
    }

    return false;
}
