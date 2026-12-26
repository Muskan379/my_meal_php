<?php
declare(strict_types=1);

function formatProductDoc(array $p, array $catById = []): array
{
    $catName = $catById[(string)($p['categoryId'] ?? '')] ?? ($p['categoryName'] ?? 'Uncategorised');
    return [
        'id' => $p['id'],
        'name' => $p['name'],
        'sku' => $p['sku'] ?? '',
        'category' => $catName,
        'categoryId' => (string)($p['categoryId'] ?? ''),
        'unit' => $p['unit'] ?? 'Piece',
        'purchasePrice' => (float)($p['purchasePrice'] ?? 0),
        'sellingPrice' => (float)($p['sellingPrice'] ?? 0),
        'quantity' => (int)($p['quantity'] ?? 0),
        'lowStockLimit' => (int)($p['lowStockLimit'] ?? 5),
        'supplier' => $p['supplier'] ?? '',
        'notes' => $p['notes'] ?? '',
        'createdAt' => $p['createdAt'] ?? null,
        'updatedAt' => $p['updatedAt'] ?? null,
    ];
}

function formatTransactionDoc(array $t, array $userById = [], array $paymentsByTxn = []): array
{
    $creatorId = (string)($t['createdById'] ?? '');
    $creator = $creatorId !== '' && isset($userById[$creatorId]) ? $userById[$creatorId] : null;
    return [
        'id' => $t['id'],
        'type' => $t['type'],
        'productId' => $t['productId'] ?? null,
        'productName' => $t['productName'] ?? '',
        'quantity' => (int)($t['quantity'] ?? 0),
        'unit' => $t['unit'] ?? 'Piece',
        'rate' => (float)($t['rate'] ?? 0),
        'costRate' => (float)($t['costRate'] ?? 0),
        'totalAmount' => (float)($t['totalAmount'] ?? 0),
        'paidAmount' => (float)($t['paidAmount'] ?? 0),
        'dueAmount' => (float)($t['dueAmount'] ?? 0),
        'paymentStatus' => $t['paymentStatus'] ?? 'PAID',
        'counterparty' => $t['counterparty'] ?? '',
        'reference' => $t['reference'] ?? '',
        'note' => $t['note'] ?? '',
        'date' => $t['date'] ?? null,
        'createdBy' => $creator ? ['id' => $creator['id'], 'name' => $creator['name']] : null,
        'payments' => $paymentsByTxn[$t['id']] ?? [],
    ];
}

function resolveOrCreateCategory(string $businessId, string $categoryName): array
{
    $trimmed = trim($categoryName) !== '' ? trim($categoryName) : 'General';
    $trimmed = mb_substr($trimmed, 0, 80);
    $lower = strtolower($trimmed);
    $bizOid = MongoDb::objectId($businessId);
    $col = MongoDb::collection('categories');

    $existing = $col->findOne(['businessId' => $bizOid, 'nameLower' => $lower]);
    if ($existing) {
        return $existing;
    }

    $id = $col->insertOne([
        'businessId' => $bizOid,
        'name' => $trimmed,
        'nameLower' => $lower,
        'createdAt' => MongoDb::utcDate(),
        'updatedAt' => MongoDb::utcDate(),
    ]);
    return $col->findOne(['_id' => MongoDb::objectId($id)]);
}

function validateProductPayload(array $raw): array
{
    $name = Security::cleanString($raw['name'] ?? '', 160);
    if ($name === '') {
        throw new AppError(400, 'Product name is required');
    }
    $category = Security::cleanString($raw['category'] ?? '', 80);
    if ($category === '') {
        throw new AppError(400, 'Category is required');
    }
    $purchasePrice = (float)($raw['purchasePrice'] ?? 0);
    $sellingPrice = (float)($raw['sellingPrice'] ?? 0);
    if ($purchasePrice < 0) {
        throw new AppError(400, 'Purchase price cannot be negative');
    }
    if ($sellingPrice < 0) {
        throw new AppError(400, 'Selling price cannot be negative');
    }
    if (!isset($raw['quantity']) || !is_numeric($raw['quantity']) || (int)$raw['quantity'] != (float)$raw['quantity']) {
        throw new AppError(400, 'Quantity must be a whole number');
    }
    $quantity = (int)$raw['quantity'];
    if ($quantity < 0) {
        throw new AppError(400, 'Quantity cannot be negative');
    }
    $lowLimit = max(0, (int)($raw['lowStockLimit'] ?? 5));
    $unit = Security::cleanString($raw['unit'] ?? 'Piece', 30);
    if ($unit === '') {
        $unit = 'Piece';
    }

    return [
        'name' => $name,
        'nameLower' => strtolower($name),
        'sku' => Security::cleanString($raw['sku'] ?? '', 80),
        'category' => $category,
        'unit' => $unit,
        'purchasePrice' => $purchasePrice,
        'sellingPrice' => $sellingPrice,
        'quantity' => $quantity,
        'lowStockLimit' => $lowLimit,
        'supplier' => Security::cleanString($raw['supplier'] ?? '', 160),
        'notes' => Security::cleanString($raw['notes'] ?? '', 500),
    ];
}

function handleInventoryRoute(string $method, string $path, array $config): bool
{
    // ==================== CATEGORIES ====================
    if ($method === 'GET' && $path === '/categories') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        $cats = MongoDb::collection('categories')->findMany(
            ['businessId' => MongoDb::objectId((string)$auth['user']['businessId'])],
            ['sort' => ['name' => 1]]
        );
        Security::jsonResponse(200, [
            'categories' => array_map(static fn(array $c): string => $c['name'], $cats),
            'items' => $cats,
        ]);
    }

    if ($method === 'POST' && $path === '/categories') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER', 'STAFF']);
        $body = Security::jsonBody();
        $name = Security::cleanString($body['name'] ?? '', 80);
        if ($name === '') {
            throw new AppError(400, 'Category name is required');
        }
        $bizOid = MongoDb::objectId((string)$auth['user']['businessId']);
        $col = MongoDb::collection('categories');
        if ($col->findOne(['businessId' => $bizOid, 'nameLower' => strtolower($name)])) {
            throw new AppError(409, 'This category already exists.');
        }
        $id = $col->insertOne([
            'businessId' => $bizOid,
            'name' => $name,
            'nameLower' => strtolower($name),
            'createdAt' => MongoDb::utcDate(),
            'updatedAt' => MongoDb::utcDate(),
        ]);
        $item = $col->findOne(['_id' => MongoDb::objectId($id)]);
        Security::jsonResponse(201, ['category' => $item['name'], 'item' => $item]);
    }

    if ($method === 'PATCH' && $path === '/categories/rename') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $body = Security::jsonBody();
        $oldName = trim((string)($body['oldName'] ?? ''));
        $newName = Security::cleanString($body['newName'] ?? '', 80);
        if ($newName === '') {
            throw new AppError(400, 'Category name is required');
        }

        $bizOid = MongoDb::objectId((string)$auth['user']['businessId']);
        $col = MongoDb::collection('categories');
        $existing = $col->findOne(['businessId' => $bizOid, 'name' => $oldName]);
        if (!$existing) {
            throw new AppError(404, 'Category not found.');
        }
        if (strtolower($oldName) !== strtolower($newName)) {
            if ($col->findOne(['businessId' => $bizOid, 'nameLower' => strtolower($newName)])) {
                throw new AppError(409, 'This category already exists.');
            }
        }

        $col->updateOne(
            ['_id' => MongoDb::objectId($existing['id'])],
            ['$set' => ['name' => $newName, 'nameLower' => strtolower($newName), 'updatedAt' => MongoDb::utcDate()]]
        );
        $updated = $col->findOne(['_id' => MongoDb::objectId($existing['id'])]);
        Security::jsonResponse(200, ['category' => $updated['name'], 'item' => $updated]);
    }

    if ($method === 'DELETE' && preg_match('#^/categories/(.+)$#', $path, $m)) {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $name = urldecode($m[1]);
        $bizOid = MongoDb::objectId((string)$auth['user']['businessId']);
        $col = MongoDb::collection('categories');
        $cat = $col->findOne(['businessId' => $bizOid, 'name' => $name]);
        if (!$cat) {
            throw new AppError(404, 'Category not found.');
        }
        $prodCount = MongoDb::collection('products')->count([
            'businessId' => $bizOid,
            'categoryId' => MongoDb::objectId($cat['id']),
        ]);
        if ($prodCount > 0) {
            throw new AppError(400, 'Move or delete its products first.');
        }
        $col->deleteOne(['_id' => MongoDb::objectId($cat['id'])]);
        Security::jsonResponse(200, ['ok' => true]);
    }

    // ==================== PRODUCTS ====================
    if ($method === 'GET' && $path === '/products') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        $bizOid = MongoDb::objectId((string)$auth['user']['businessId']);
        $cats = MongoDb::collection('categories')->findMany(['businessId' => $bizOid]);
        $catById = [];
        foreach ($cats as $c) {
            $catById[$c['id']] = $c['name'];
        }
        $products = MongoDb::collection('products')->findMany(
            ['businessId' => $bizOid],
            ['sort' => ['name' => 1]]
        );
        Security::jsonResponse(200, [
            'products' => array_map(static fn(array $p): array => formatProductDoc($p, $catById), $products),
        ]);
    }

    if ($method === 'POST' && $path === '/products') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER', 'STAFF']);
        $input = validateProductPayload(Security::jsonBody());
        $bizId = (string)$auth['user']['businessId'];
        $bizOid = MongoDb::objectId($bizId);
        $prodCol = MongoDb::collection('products');

        if ($prodCol->findOne(['businessId' => $bizOid, 'nameLower' => $input['nameLower']])) {
            throw new AppError(409, 'A product with this name already exists.');
        }

        $cat = resolveOrCreateCategory($bizId, $input['category']);
        $prodId = $prodCol->insertOne([
            'businessId' => $bizOid,
            'categoryId' => MongoDb::objectId($cat['id']),
            'name' => $input['name'],
            'nameLower' => $input['nameLower'],
            'sku' => $input['sku'],
            'unit' => $input['unit'],
            'purchasePrice' => $input['purchasePrice'],
            'sellingPrice' => $input['sellingPrice'],
            'quantity' => $input['quantity'],
            'lowStockLimit' => $input['lowStockLimit'],
            'supplier' => $input['supplier'],
            'notes' => $input['notes'],
            'createdAt' => MongoDb::utcDate(),
            'updatedAt' => MongoDb::utcDate(),
        ]);

        if ($input['quantity'] > 0) {
            $total = round($input['quantity'] * $input['purchasePrice'], 2);
            MongoDb::collection('transactions')->insertOne([
                'businessId' => $bizOid,
                'productId' => MongoDb::objectId($prodId),
                'createdById' => MongoDb::objectId($auth['user']['id']),
                'type' => 'in',
                'productName' => $input['name'],
                'quantity' => $input['quantity'],
                'unit' => $input['unit'],
                'rate' => $input['purchasePrice'],
                'costRate' => $input['purchasePrice'],
                'totalAmount' => $total,
                'paidAmount' => $total,
                'dueAmount' => 0.0,
                'paymentStatus' => 'PAID',
                'counterparty' => $input['supplier'],
                'reference' => 'OPEN',
                'note' => 'Opening stock',
                'date' => MongoDb::utcDate(),
                'createdAt' => MongoDb::utcDate(),
            ]);
        }

        $created = $prodCol->findOne(['_id' => MongoDb::objectId($prodId)]);
        Security::jsonResponse(201, ['product' => formatProductDoc($created, [$cat['id'] => $cat['name']])]);
    }

    if ($method === 'POST' && $path === '/products/bulk') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER', 'STAFF']);
        $body = Security::jsonBody();
        $items = $body['products'] ?? null;
        if (!is_array($items) || count($items) < 1 || count($items) > 500) {
            throw new AppError(400, 'Provide between 1 and 500 products');
        }

        $bizId = (string)$auth['user']['businessId'];
        $bizOid = MongoDb::objectId($bizId);
        $prodCol = MongoDb::collection('products');
        $parsed = array_map('validateProductPayload', $items);

        $seen = [];
        foreach ($parsed as $item) {
            if (isset($seen[$item['nameLower']])) {
                throw new AppError(409, "Duplicate product \"{$item['name']}\" in batch.");
            }
            $seen[$item['nameLower']] = true;
            if ($prodCol->findOne(['businessId' => $bizOid, 'nameLower' => $item['nameLower']])) {
                throw new AppError(409, "Product \"{$item['name']}\" already exists.");
            }
        }

        $saved = [];
        foreach ($parsed as $item) {
            $cat = resolveOrCreateCategory($bizId, $item['category']);
            $prodId = $prodCol->insertOne([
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
                MongoDb::collection('transactions')->insertOne([
                    'businessId' => $bizOid,
                    'productId' => MongoDb::objectId($prodId),
                    'createdById' => MongoDb::objectId($auth['user']['id']),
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
                    'note' => 'Opening stock (sheet entry)',
                    'date' => MongoDb::utcDate(),
                    'createdAt' => MongoDb::utcDate(),
                ]);
            }

            $doc = $prodCol->findOne(['_id' => MongoDb::objectId($prodId)]);
            $saved[] = formatProductDoc($doc, [$cat['id'] => $cat['name']]);
        }

        Security::jsonResponse(201, ['products' => $saved, 'count' => count($saved)]);
    }

    if ($method === 'PUT' && preg_match('#^/products/([a-f0-9]{24})$#i', $path, $m)) {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER', 'STAFF']);
        $input = validateProductPayload(Security::jsonBody());
        $bizId = (string)$auth['user']['businessId'];
        $bizOid = MongoDb::objectId($bizId);
        $prodOid = MongoDb::objectId($m[1]);
        $prodCol = MongoDb::collection('products');

        $existing = $prodCol->findOne(['_id' => $prodOid, 'businessId' => $bizOid]);
        if (!$existing) {
            throw new AppError(404, 'Product not found.');
        }

        $dup = $prodCol->findOne([
            'businessId' => $bizOid,
            '_id' => ['$ne' => $prodOid],
            'nameLower' => $input['nameLower'],
        ]);
        if ($dup) {
            throw new AppError(409, 'A product with this name already exists.');
        }

        $cat = resolveOrCreateCategory($bizId, $input['category']);
        $prodCol->updateOne(
            ['_id' => $prodOid],
            ['$set' => [
                'categoryId' => MongoDb::objectId($cat['id']),
                'name' => $input['name'],
                'nameLower' => $input['nameLower'],
                'sku' => $input['sku'],
                'unit' => $input['unit'],
                'purchasePrice' => $input['purchasePrice'],
                'sellingPrice' => $input['sellingPrice'],
                'quantity' => $input['quantity'],
                'lowStockLimit' => $input['lowStockLimit'],
                'supplier' => $input['supplier'],
                'notes' => $input['notes'],
                'updatedAt' => MongoDb::utcDate(),
            ]]
        );

        $diff = $input['quantity'] - (int)$existing['quantity'];
        if ($diff !== 0) {
            $rate = $diff > 0 ? $input['purchasePrice'] : $input['sellingPrice'];
            $total = round(abs($diff) * $rate, 2);
            MongoDb::collection('transactions')->insertOne([
                'businessId' => $bizOid,
                'productId' => $prodOid,
                'createdById' => MongoDb::objectId($auth['user']['id']),
                'type' => $diff > 0 ? 'in' : 'out',
                'productName' => $input['name'],
                'quantity' => abs($diff),
                'unit' => $input['unit'],
                'rate' => $rate,
                'costRate' => $input['purchasePrice'],
                'totalAmount' => $total,
                'paidAmount' => $total,
                'dueAmount' => 0.0,
                'paymentStatus' => 'PAID',
                'counterparty' => '',
                'reference' => 'ADJ',
                'note' => 'Quantity adjusted via product edit',
                'date' => MongoDb::utcDate(),
                'createdAt' => MongoDb::utcDate(),
            ]);
        }

        $updated = $prodCol->findOne(['_id' => $prodOid]);
        Security::jsonResponse(200, ['product' => formatProductDoc($updated, [$cat['id'] => $cat['name']])]);
    }

    if ($method === 'DELETE' && preg_match('#^/products/([a-f0-9]{24})$#i', $path, $m)) {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $bizId = (string)$auth['user']['businessId'];
        $bizOid = MongoDb::objectId($bizId);
        $prodOid = MongoDb::objectId($m[1]);
        $prodCol = MongoDb::collection('products');

        $existing = $prodCol->findOne(['_id' => $prodOid, 'businessId' => $bizOid]);
        if (!$existing) {
            throw new AppError(404, 'Product not found.');
        }

        $prodCol->deleteOne(['_id' => $prodOid]);
        MongoDb::collection('transactions')->updateMany(
            ['businessId' => $bizOid, 'productId' => $prodOid],
            ['$set' => ['productId' => null]]
        );

        Audit::log($bizId, $auth['user']['id'], 'DELETE_PRODUCT', 'Product', $existing['id'], "Deleted product \"{$existing['name']}\"");
        Security::jsonResponse(200, ['ok' => true]);
    }

    // ==================== TRANSACTIONS & STOCK MOVE ====================
    if ($method === 'GET' && $path === '/transactions') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        $bizOid = MongoDb::objectId((string)$auth['user']['businessId']);

        $txns = MongoDb::collection('transactions')->findMany(
            ['businessId' => $bizOid],
            ['sort' => ['date' => -1]]
        );
        $users = MongoDb::collection('users')->findMany(['businessId' => $bizOid]);
        $userById = [];
        foreach ($users as $u) {
            $userById[$u['id']] = $u;
        }
        $payments = MongoDb::collection('payments')->findMany(
            ['businessId' => $bizOid],
            ['sort' => ['paidAt' => -1]]
        );
        $paymentsByTxn = [];
        foreach ($payments as $p) {
            $tid = (string)($p['transactionId'] ?? '');
            $paymentsByTxn[$tid][] = $p;
        }

        Security::jsonResponse(200, [
            'transactions' => array_map(
                static fn(array $t): array => formatTransactionDoc($t, $userById, $paymentsByTxn),
                $txns
            ),
        ]);
    }

    if ($method === 'POST' && $path === '/transactions/move') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER', 'STAFF']);
        $body = Security::jsonBody();

        $type = (string)($body['type'] ?? '');
        if (!in_array($type, ['in', 'out'], true)) {
            throw new AppError(400, 'Transaction type must be in or out');
        }
        $prodOid = MongoDb::tryObjectId((string)($body['productId'] ?? ''));
        if (!$prodOid) {
            throw new AppError(400, 'Product is required');
        }
        if (!isset($body['quantity']) || !is_numeric($body['quantity']) || (int)$body['quantity'] != (float)$body['quantity'] || (int)$body['quantity'] < 1) {
            throw new AppError(400, 'Quantity must be a whole number greater than zero');
        }
        $quantity = (int)$body['quantity'];

        $bizId = (string)$auth['user']['businessId'];
        $bizOid = MongoDb::objectId($bizId);
        $prodCol = MongoDb::collection('products');
        $product = $prodCol->findOne(['_id' => $prodOid, 'businessId' => $bizOid]);
        if (!$product) {
            throw new AppError(404, 'Product not found.');
        }

        if ($type === 'out' && $quantity > (int)$product['quantity']) {
            throw new AppError(400, "Only {$product['quantity']} {$product['unit']}(s) in stock.");
        }

        $rate = isset($body['rate']) && $body['rate'] !== ''
            ? (float)$body['rate']
            : ($type === 'in' ? (float)$product['purchasePrice'] : (float)$product['sellingPrice']);
        if ($rate < 0) {
            throw new AppError(400, 'Rate cannot be negative');
        }

        $totalAmount = round($quantity * $rate, 2);
        $rawPaid = isset($body['paidAmount']) && $body['paidAmount'] !== '' ? (float)$body['paidAmount'] : $totalAmount;
        if ($rawPaid < 0) {
            throw new AppError(400, 'Paid amount cannot be negative');
        }
        $paidAmount = min($totalAmount, max(0.0, round($rawPaid, 2)));
        $dueAmount = max(0.0, round($totalAmount - $paidAmount, 2));
        $paymentStatus = $dueAmount <= 0 ? 'PAID' : ($paidAmount > 0 ? 'PARTIAL' : 'UNPAID');

        $nextQty = $type === 'in'
            ? (int)$product['quantity'] + $quantity
            : (int)$product['quantity'] - $quantity;

        $prodUpdate = ['quantity' => $nextQty, 'updatedAt' => MongoDb::utcDate()];
        if ($type === 'in' && isset($body['rate']) && $body['rate'] !== '') {
            $prodUpdate['purchasePrice'] = $rate;
        }
        $prodCol->updateOne(['_id' => $prodOid], ['$set' => $prodUpdate]);

        $counterparty = Security::cleanString($body['counterparty'] ?? '', 160);
        if ($counterparty === '' && $type === 'in') {
            $counterparty = (string)($product['supplier'] ?? '');
        }
        $reference = Security::cleanString($body['reference'] ?? '', 100);
        if ($reference === '') {
            $reference = $type === 'in' ? 'STOCK-IN' : 'STOCK-OUT';
        }
        $note = Security::cleanString($body['note'] ?? '', 500);
        $dateUtc = MongoDb::utcDateFromIso(isset($body['date']) ? (string)$body['date'] : null);

        $txnId = MongoDb::collection('transactions')->insertOne([
            'businessId' => $bizOid,
            'productId' => $prodOid,
            'createdById' => MongoDb::objectId($auth['user']['id']),
            'type' => $type,
            'productName' => $product['name'],
            'quantity' => $quantity,
            'unit' => $product['unit'],
            'rate' => $rate,
            'costRate' => $type === 'in' ? $rate : (float)$product['purchasePrice'],
            'totalAmount' => $totalAmount,
            'paidAmount' => $paidAmount,
            'dueAmount' => $dueAmount,
            'paymentStatus' => $paymentStatus,
            'counterparty' => $counterparty,
            'reference' => $reference,
            'note' => $note,
            'date' => $dateUtc,
            'createdAt' => MongoDb::utcDate(),
        ]);

        $payments = [];
        if ($paidAmount > 0) {
            $payId = MongoDb::collection('payments')->insertOne([
                'businessId' => $bizOid,
                'transactionId' => MongoDb::objectId($txnId),
                'createdById' => MongoDb::objectId($auth['user']['id']),
                'direction' => $type === 'out' ? 'INFLOW' : 'OUTFLOW',
                'amount' => $paidAmount,
                'method' => 'Cash',
                'note' => 'Initial payment at transaction',
                'paidAt' => $dateUtc,
                'createdAt' => MongoDb::utcDate(),
            ]);
            $payDoc = MongoDb::collection('payments')->findOne(['_id' => MongoDb::objectId($payId)]);
            if ($payDoc) {
                $payments[] = $payDoc;
            }
        }

        $updatedProd = $prodCol->findOne(['_id' => $prodOid]);
        $cat = MongoDb::collection('categories')->findOne(['_id' => MongoDb::objectId((string)$updatedProd['categoryId'])]);
        $txnDoc = MongoDb::collection('transactions')->findOne(['_id' => MongoDb::objectId($txnId)]);

        Security::jsonResponse(201, [
            'product' => formatProductDoc($updatedProd, $cat ? [$cat['id'] => $cat['name']] : []),
            'transaction' => formatTransactionDoc(
                $txnDoc,
                [$auth['user']['id'] => $auth['user']],
                [$txnId => $payments]
            ),
        ]);
    }

    if ($method === 'POST' && preg_match('#^/transactions/([a-f0-9]{24})/payments$#i', $path, $m)) {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER', 'STAFF']);
        $body = Security::jsonBody();
        $amount = (float)($body['amount'] ?? 0);
        if ($amount <= 0) {
            throw new AppError(400, 'Payment amount must be greater than zero');
        }
        $payMethod = Security::cleanString($body['method'] ?? 'Cash', 40) ?: 'Cash';
        $note = Security::cleanString($body['note'] ?? '', 300);
        $paidAt = MongoDb::utcDateFromIso(isset($body['paidAt']) ? (string)$body['paidAt'] : null);

        $bizOid = MongoDb::objectId((string)$auth['user']['businessId']);
        $txnOid = MongoDb::objectId($m[1]);
        $txnCol = MongoDb::collection('transactions');
        $txn = $txnCol->findOne(['_id' => $txnOid, 'businessId' => $bizOid]);
        if (!$txn) {
            throw new AppError(404, 'Transaction not found.');
        }
        $due = (float)($txn['dueAmount'] ?? 0);
        if ($due <= 0) {
            throw new AppError(400, 'This transaction is already fully paid.');
        }

        $applied = min($due, round($amount, 2));
        $nextPaid = round((float)$txn['paidAmount'] + $applied, 2);
        $nextDue = max(0.0, round((float)$txn['totalAmount'] - $nextPaid, 2));
        $paymentStatus = $nextDue <= 0 ? 'PAID' : 'PARTIAL';

        $payId = MongoDb::collection('payments')->insertOne([
            'businessId' => $bizOid,
            'transactionId' => $txnOid,
            'createdById' => MongoDb::objectId($auth['user']['id']),
            'direction' => ($txn['type'] ?? '') === 'out' ? 'INFLOW' : 'OUTFLOW',
            'amount' => $applied,
            'method' => $payMethod,
            'note' => $note,
            'paidAt' => $paidAt,
            'createdAt' => MongoDb::utcDate(),
        ]);

        $txnCol->updateOne(
            ['_id' => $txnOid],
            ['$set' => [
                'paidAmount' => $nextPaid,
                'dueAmount' => $nextDue,
                'paymentStatus' => $paymentStatus,
            ]]
        );

        $payment = MongoDb::collection('payments')->findOne(['_id' => MongoDb::objectId($payId)]);
        $updatedTxn = $txnCol->findOne(['_id' => $txnOid]);
        $payments = MongoDb::collection('payments')->findMany(
            ['transactionId' => $txnOid],
            ['sort' => ['paidAt' => -1]]
        );

        Security::jsonResponse(201, [
            'payment' => $payment,
            'transaction' => formatTransactionDoc(
                $updatedTxn,
                [$auth['user']['id'] => $auth['user']],
                [$updatedTxn['id'] => $payments]
            ),
        ]);
    }

    if ($method === 'DELETE' && preg_match('#^/transactions/([a-f0-9]{24})$#i', $path, $m)) {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        Security::requireRole($auth, ['OWNER', 'MANAGER']);
        $bizOid = MongoDb::objectId((string)$auth['user']['businessId']);
        $txnOid = MongoDb::objectId($m[1]);
        $txnCol = MongoDb::collection('transactions');

        $txn = $txnCol->findOne(['_id' => $txnOid, 'businessId' => $bizOid]);
        if (!$txn) {
            throw new AppError(404, 'Transaction not found.');
        }

        if (!empty($txn['productId'])) {
            $prodOid = MongoDb::tryObjectId((string)$txn['productId']);
            if ($prodOid) {
                $prodCol = MongoDb::collection('products');
                $product = $prodCol->findOne(['_id' => $prodOid, 'businessId' => $bizOid]);
                if ($product) {
                    $reverted = ($txn['type'] ?? '') === 'in'
                        ? (int)$product['quantity'] - (int)$txn['quantity']
                        : (int)$product['quantity'] + (int)$txn['quantity'];
                    $prodCol->updateOne(['_id' => $prodOid], ['$set' => ['quantity' => max(0, $reverted)]]);
                }
            }
        }

        MongoDb::collection('payments')->deleteMany(['transactionId' => $txnOid, 'businessId' => $bizOid]);
        $txnCol->deleteOne(['_id' => $txnOid]);

        Security::jsonResponse(200, ['ok' => true]);
    }

    return false;
}
