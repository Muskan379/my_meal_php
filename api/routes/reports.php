<?php
declare(strict_types=1);

function csvCell(mixed $val): string
{
    $s = (string)($val ?? '');
    if (str_contains($s, ',') || str_contains($s, '"') || str_contains($s, "\n")) {
        return '"' . str_replace('"', '""', $s) . '"';
    }
    return $s;
}

function buildCsv(array $headers, array $rows): string
{
    $lines = [implode(',', array_map('csvCell', $headers))];
    foreach ($rows as $row) {
        $lines[] = implode(',', array_map('csvCell', $row));
    }
    return implode("\n", $lines);
}

function sendCsvDownload(string $filename, string $csv): never
{
    http_response_code(200);
    header('Content-Type: text/csv; charset=utf-8');
    header("Content-Disposition: attachment; filename=\"$filename\"");
    echo $csv;
    exit;
}

function handleReportsRoute(string $method, string $subPath, array $config): bool
{
    if ($method !== 'GET' || $subPath !== '/generate') {
        return false;
    }

    $auth = Security::requireAuth($config);
    Security::requireVerified($auth);
    $bizId = (string)$auth['user']['businessId'];
    $bizOid = MongoDb::objectId($bizId);

    $type = strtolower(trim((string)($_GET['type'] ?? 'financial')));
    $format = strtolower(trim((string)($_GET['format'] ?? 'json')));
    $range = AnalyticsService::resolveDateRange($_GET);

    if ($type === 'financial' || $type === 'profit') {
        $analytics = AnalyticsService::computeFinancialAnalytics($bizId, $_GET);
        if ($format === 'csv') {
            $headers = [
                'Period', 'Sales Revenue', 'Cost of Goods Sold (COGS)', 'Gross Profit',
                'Purchase Expenses', 'Operating Expenses', 'Net Profit', 'Units Sold', 'Units Purchased',
            ];
            $rows = [];
            foreach ($analytics['dateWiseSeries'] as $r) {
                $rows[] = [
                    $r['key'],
                    number_format((float)$r['salesRevenue'], 2, '.', ''),
                    number_format((float)$r['cogs'], 2, '.', ''),
                    number_format((float)$r['grossProfit'], 2, '.', ''),
                    number_format((float)$r['purchaseExpenses'], 2, '.', ''),
                    number_format((float)$r['operatingExpenses'], 2, '.', ''),
                    number_format((float)$r['netProfit'], 2, '.', ''),
                    $r['unitsSold'],
                    $r['unitsPurchased'],
                ];
            }
            sendCsvDownload("stockgo-$type-report.csv", buildCsv($headers, $rows));
        }
        Security::jsonResponse(200, array_merge(['type' => $type], $analytics));
    }

    if ($type === 'sales' || $type === 'purchase') {
        $txnType = $type === 'sales' ? 'out' : 'in';
        $txns = MongoDb::collection('transactions')->findMany([
            'businessId' => $bizOid,
            'type' => $txnType,
            'reference' => ['$nin' => ['ADJ', 'OPEN']],
            'date' => [
                '$gte' => MongoDb::utcDate($range['start']->getTimestamp() * 1000),
                '$lte' => MongoDb::utcDate($range['end']->getTimestamp() * 1000),
            ],
        ], ['sort' => ['date' => -1]]);

        $records = [];
        foreach ($txns as $t) {
            $qty = (int)($t['quantity'] ?? 0);
            $rate = (float)($t['rate'] ?? 0);
            $revenue = (float)($t['totalAmount'] ?? ($qty * $rate));
            $costRate = (float)($t['costRate'] ?? 0);
            $cogs = $txnType === 'out' ? $qty * $costRate : 0.0;
            $profit = $txnType === 'out' ? $revenue - $cogs : 0.0;
            $records[] = [
                'id' => $t['id'],
                'date' => $t['date'],
                'productName' => $t['productName'] ?? '',
                'quantity' => $qty,
                'unit' => $t['unit'] ?? 'Piece',
                'rate' => $rate,
                'costRate' => $costRate,
                'totalAmount' => $revenue,
                'cogs' => $cogs,
                'profit' => $profit,
                'paidAmount' => (float)($t['paidAmount'] ?? 0),
                'dueAmount' => (float)($t['dueAmount'] ?? 0),
                'paymentStatus' => $t['paymentStatus'] ?? 'PAID',
                'counterparty' => $t['counterparty'] ?? '',
                'reference' => $t['reference'] ?? '',
                'note' => $t['note'] ?? '',
            ];
        }

        if ($format === 'csv') {
            $headers = $txnType === 'out'
                ? ['Date', 'Product', 'Qty', 'Unit', 'Sale Rate', 'Revenue', 'COGS', 'Gross Profit', 'Paid', 'Due', 'Status', 'Customer', 'Reference']
                : ['Date', 'Product', 'Qty', 'Unit', 'Purchase Rate', 'Purchase Total', 'Paid', 'Due', 'Status', 'Supplier', 'Reference'];
            $rows = [];
            foreach ($records as $r) {
                $dStr = substr((string)$r['date'], 0, 10);
                if ($txnType === 'out') {
                    $rows[] = [
                        $dStr, $r['productName'], $r['quantity'], $r['unit'],
                        number_format((float)$r['rate'], 2, '.', ''),
                        number_format((float)$r['totalAmount'], 2, '.', ''),
                        number_format((float)$r['cogs'], 2, '.', ''),
                        number_format((float)$r['profit'], 2, '.', ''),
                        number_format((float)$r['paidAmount'], 2, '.', ''),
                        number_format((float)$r['dueAmount'], 2, '.', ''),
                        $r['paymentStatus'], $r['counterparty'], $r['reference'],
                    ];
                } else {
                    $rows[] = [
                        $dStr, $r['productName'], $r['quantity'], $r['unit'],
                        number_format((float)$r['rate'], 2, '.', ''),
                        number_format((float)$r['totalAmount'], 2, '.', ''),
                        number_format((float)$r['paidAmount'], 2, '.', ''),
                        number_format((float)$r['dueAmount'], 2, '.', ''),
                        $r['paymentStatus'], $r['counterparty'], $r['reference'],
                    ];
                }
            }
            sendCsvDownload("stockgo-$type-report.csv", buildCsv($headers, $rows));
        }

        Security::jsonResponse(200, [
            'type' => $type,
            'range' => [
                'period' => $range['period'],
                'from' => $range['start']->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.000\Z'),
                'to' => $range['end']->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.999\Z'),
            ],
            'records' => $records,
        ]);
    }

    if ($type === 'stock') {
        $cats = MongoDb::collection('categories')->findMany(['businessId' => $bizOid]);
        $catById = [];
        foreach ($cats as $c) {
            $catById[$c['id']] = $c['name'];
        }
        $products = MongoDb::collection('products')->findMany(['businessId' => $bizOid], ['sort' => ['name' => 1]]);
        $records = [];
        foreach ($products as $p) {
            $qty = (int)($p['quantity'] ?? 0);
            $low = (int)($p['lowStockLimit'] ?? 5);
            $pp = (float)($p['purchasePrice'] ?? 0);
            $sp = (float)($p['sellingPrice'] ?? 0);
            $records[] = [
                'id' => $p['id'],
                'name' => $p['name'],
                'sku' => $p['sku'] ?? '',
                'category' => $catById[(string)($p['categoryId'] ?? '')] ?? 'Uncategorised',
                'unit' => $p['unit'] ?? 'Piece',
                'quantity' => $qty,
                'lowStockLimit' => $low,
                'purchasePrice' => $pp,
                'sellingPrice' => $sp,
                'stockPurchaseValue' => $qty * $pp,
                'stockRetailValue' => $qty * $sp,
                'potentialProfit' => $qty * ($sp - $pp),
                'status' => $qty === 0 ? 'Out of stock' : ($qty <= $low ? 'Low' : 'OK'),
                'supplier' => $p['supplier'] ?? '',
            ];
        }

        if ($format === 'csv') {
            $headers = ['Product', 'SKU', 'Category', 'Unit', 'Qty', 'Low Limit', 'Cost', 'Price', 'Stock Purchase Value', 'Retail Value', 'Potential Profit', 'Status', 'Supplier'];
            $rows = [];
            foreach ($records as $r) {
                $rows[] = [
                    $r['name'], $r['sku'], $r['category'], $r['unit'], $r['quantity'], $r['lowStockLimit'],
                    number_format((float)$r['purchasePrice'], 2, '.', ''),
                    number_format((float)$r['sellingPrice'], 2, '.', ''),
                    number_format((float)$r['stockPurchaseValue'], 2, '.', ''),
                    number_format((float)$r['stockRetailValue'], 2, '.', ''),
                    number_format((float)$r['potentialProfit'], 2, '.', ''),
                    $r['status'], $r['supplier'],
                ];
            }
            sendCsvDownload('stockgo-stock-report.csv', buildCsv($headers, $rows));
        }

        Security::jsonResponse(200, ['type' => 'stock', 'records' => $records]);
    }

    throw new AppError(400, 'Invalid report type. Use financial, profit, sales, purchase, or stock.');
}
