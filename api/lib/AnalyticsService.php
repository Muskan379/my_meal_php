<?php
declare(strict_types=1);

final class AnalyticsService
{
    public static function resolveDateRange(array $query): array
    {
        $period = strtolower((string)($query['period'] ?? 'monthly'));
        $from = (string)($query['from'] ?? '');
        $to = (string)($query['to'] ?? '');

        $now = new DateTimeImmutable('now');
        $end = $now->setTime(23, 59, 59);
        $bucket = 'day';

        if ($period === 'custom' && ($from !== '' || $to !== '')) {
            $start = $from !== '' ? (new DateTimeImmutable($from))->setTime(0, 0, 0) : new DateTimeImmutable('2000-01-01 00:00:00');
            $end = $to !== '' ? (new DateTimeImmutable($to))->setTime(23, 59, 59) : $now->setTime(23, 59, 59);
            $diffDays = (int)ceil(($end->getTimestamp() - $start->getTimestamp()) / 86400);
            $bucket = $diffDays > 180 ? 'month' : 'day';
            return ['period' => $period, 'start' => $start, 'end' => $end, 'bucket' => $bucket];
        }

        switch ($period) {
            case 'daily':
                $start = ($from !== '' ? new DateTimeImmutable($from) : $now)->setTime(0, 0, 0);
                $end = ($to !== '' ? new DateTimeImmutable($to) : ($from !== '' ? new DateTimeImmutable($from) : $now))->setTime(23, 59, 59);
                $bucket = 'day';
                break;
            case 'weekly':
                $start = $now->modify('-6 days')->setTime(0, 0, 0);
                $bucket = 'day';
                break;
            case 'yearly':
                $start = new DateTimeImmutable($now->format('Y') . '-01-01 00:00:00');
                $bucket = 'month';
                break;
            case 'all':
                $start = new DateTimeImmutable('2000-01-01 00:00:00');
                $bucket = 'month';
                break;
            case 'monthly':
            default:
                $start = new DateTimeImmutable($now->format('Y-m') . '-01 00:00:00');
                $bucket = 'day';
                break;
        }

        return ['period' => $period, 'start' => $start, 'end' => $end, 'bucket' => $bucket];
    }

    private static function round2(float|int $n): float
    {
        return round((float)$n, 2);
    }

    private static function getBucketKey(DateTimeInterface $dt, string $bucket): string
    {
        if ($bucket === 'year') {
            return $dt->format('Y');
        }
        if ($bucket === 'month') {
            return $dt->format('Y-m');
        }
        if ($bucket === 'week') {
            $dow = (int)$dt->format('N'); // 1 (Mon) .. 7 (Sun)
            return $dt->modify('-' . ($dow - 1) . ' days')->format('Y-m-d');
        }
        return $dt->format('Y-m-d');
    }

    private static function formatBucketLabel(string $key, string $bucket): string
    {
        if ($bucket === 'year') {
            return $key;
        }
        if ($bucket === 'month') {
            $dt = DateTimeImmutable::createFromFormat('Y-m-d', $key . '-01');
            return $dt ? $dt->format('M y') : $key;
        }
        $dt = DateTimeImmutable::createFromFormat('Y-m-d', $key);
        return $dt ? $dt->format('d M') : $key;
    }

    public static function computeFinancialAnalytics(string $businessId, array $query = []): array
    {
        $range = self::resolveDateRange($query);
        $bucket = !empty($query['groupBy']) ? (string)$query['groupBy'] : $range['bucket'];
        $bizOid = MongoDb::objectId($businessId);

        $categories = MongoDb::collection('categories')->findMany(['businessId' => $bizOid]);
        $catById = [];
        foreach ($categories as $c) {
            $catById[$c['id']] = $c['name'];
        }

        $products = MongoDb::collection('products')->findMany(['businessId' => $bizOid]);
        $prodById = [];
        foreach ($products as &$p) {
            $p['category'] = $catById[$p['categoryId'] ?? ''] ?? ($p['category'] ?? 'Uncategorised');
            $prodById[$p['id']] = $p;
        }
        unset($p);

        $allTxns = MongoDb::collection('transactions')->findMany(
            ['businessId' => $bizOid],
            ['sort' => ['date' => -1]]
        );
        $allExpenses = MongoDb::collection('expenses')->findMany(
            ['businessId' => $bizOid],
            ['sort' => ['date' => -1]]
        );

        $startTs = $range['start']->getTimestamp();
        $endTs = $range['end']->getTimestamp();

        $txnsInRange = array_values(array_filter($allTxns, static function (array $t) use ($startTs, $endTs): bool {
            $ts = strtotime((string)($t['date'] ?? '')) ?: 0;
            return $ts >= $startTs && $ts <= $endTs;
        }));
        $expensesInRange = array_values(array_filter($allExpenses, static function (array $e) use ($startTs, $endTs): bool {
            $ts = strtotime((string)($e['date'] ?? '')) ?: 0;
            return $ts >= $startTs && $ts <= $endTs;
        }));

        $totalSalesRevenue = 0.0;
        $purchaseExpenses = 0.0;
        $openingStockValueRecorded = 0.0;
        $cogs = 0.0;
        $unitsSold = 0;
        $unitsPurchased = 0;
        $salesCount = 0;
        $purchasesCount = 0;
        $cashCollectedFromSales = 0.0;
        $cashPaidForPurchases = 0.0;

        $seriesMap = [];
        $ensureBucket = static function (DateTimeInterface $dt) use (&$seriesMap, $bucket): string {
            $key = self::getBucketKey($dt, $bucket);
            if (!isset($seriesMap[$key])) {
                $seriesMap[$key] = [
                    'key' => $key,
                    'label' => self::formatBucketLabel($key, $bucket),
                    'salesRevenue' => 0.0,
                    'purchaseExpenses' => 0.0,
                    'cogs' => 0.0,
                    'grossProfit' => 0.0,
                    'operatingExpenses' => 0.0,
                    'netProfit' => 0.0,
                    'unitsSold' => 0,
                    'unitsPurchased' => 0,
                ];
            }
            return $key;
        };

        if ($bucket === 'day') {
            $spanDays = (int)ceil(($endTs - $startTs) / 86400);
            if ($spanDays >= 1 && $spanDays <= 45) {
                for ($i = 0; $i < $spanDays; $i++) {
                    $ensureBucket($range['start']->modify("+$i days"));
                }
            }
        } elseif ($bucket === 'month') {
            $cur = new DateTimeImmutable($range['start']->format('Y-m') . '-01');
            $limit = new DateTimeImmutable($range['end']->format('Y-m') . '-01');
            $guard = 0;
            while ($cur <= $limit && $guard < 24) {
                $ensureBucket($cur);
                $cur = $cur->modify('+1 month');
                $guard++;
            }
        }

        $productProfitMap = [];

        foreach ($txnsInRange as $t) {
            $ref = (string)($t['reference'] ?? '');
            $type = (string)($t['type'] ?? 'in');
            $isAdjustment = $ref === 'ADJ' || $type === 'adjustment';
            $isOpening = $ref === 'OPEN';
            $qty = (int)($t['quantity'] ?? 0);
            $rate = (float)($t['rate'] ?? 0);
            $amount = (float)($t['totalAmount'] ?? ($qty * $rate));
            $prod = !empty($t['productId']) ? ($prodById[$t['productId']] ?? null) : null;
            $costRate = (float)($t['costRate'] ?? 0);
            $unitCost = $costRate > 0 ? $costRate : (float)($prod['purchasePrice'] ?? 0);
            $dt = new DateTimeImmutable((string)($t['date'] ?? 'now'));
            $bKey = $ensureBucket($dt);

            if ($type === 'out' && !$isAdjustment) {
                $txnCogs = $qty * $unitCost;
                $totalSalesRevenue += $amount;
                $cogs += $txnCogs;
                $unitsSold += $qty;
                $salesCount++;
                $cashCollectedFromSales += (float)($t['paidAmount'] ?? 0);

                $seriesMap[$bKey]['salesRevenue'] += $amount;
                $seriesMap[$bKey]['cogs'] += $txnCogs;
                $seriesMap[$bKey]['unitsSold'] += $qty;

                $pKey = (string)($t['productId'] ?? $t['productName'] ?? 'unknown');
                if (!isset($productProfitMap[$pKey])) {
                    $productProfitMap[$pKey] = [
                        'productId' => $t['productId'] ?? null,
                        'productName' => (string)($t['productName'] ?? 'Item'),
                        'category' => $prod['category'] ?? 'Uncategorised',
                        'unitsSold' => 0,
                        'revenue' => 0.0,
                        'cogs' => 0.0,
                        'grossProfit' => 0.0,
                    ];
                }
                $productProfitMap[$pKey]['unitsSold'] += $qty;
                $productProfitMap[$pKey]['revenue'] += $amount;
                $productProfitMap[$pKey]['cogs'] += $txnCogs;
                $productProfitMap[$pKey]['grossProfit'] = $productProfitMap[$pKey]['revenue'] - $productProfitMap[$pKey]['cogs'];
            } elseif ($type === 'in' && !$isAdjustment) {
                if ($isOpening) {
                    $openingStockValueRecorded += $amount;
                } else {
                    $purchaseExpenses += $amount;
                    $unitsPurchased += $qty;
                    $purchasesCount++;
                    $cashPaidForPurchases += (float)($t['paidAmount'] ?? 0);
                    $seriesMap[$bKey]['purchaseExpenses'] += $amount;
                    $seriesMap[$bKey]['unitsPurchased'] += $qty;
                }
            }
        }

        $operatingExpenses = 0.0;
        $cashPaidForExpenses = 0.0;
        $expenseByCategoryMap = [];
        foreach ($expensesInRange as $exp) {
            $amt = (float)($exp['amount'] ?? 0);
            $operatingExpenses += $amt;
            $cashPaidForExpenses += (float)($exp['paidAmount'] ?? 0);
            $dt = new DateTimeImmutable((string)($exp['date'] ?? 'now'));
            $bKey = $ensureBucket($dt);
            $seriesMap[$bKey]['operatingExpenses'] += $amt;

            $cat = (string)($exp['category'] ?? 'General');
            $expenseByCategoryMap[$cat] = ($expenseByCategoryMap[$cat] ?? 0.0) + $amt;
        }

        ksort($seriesMap);
        $dateWiseSeries = [];
        foreach ($seriesMap as $row) {
            $gp = $row['salesRevenue'] - $row['cogs'];
            $np = $gp - $row['operatingExpenses'];
            $dateWiseSeries[] = [
                'key' => $row['key'],
                'label' => $row['label'],
                'salesRevenue' => self::round2($row['salesRevenue']),
                'purchaseExpenses' => self::round2($row['purchaseExpenses']),
                'cogs' => self::round2($row['cogs']),
                'grossProfit' => self::round2($gp),
                'operatingExpenses' => self::round2($row['operatingExpenses']),
                'netProfit' => self::round2($np),
                'unitsSold' => $row['unitsSold'],
                'unitsPurchased' => $row['unitsPurchased'],
            ];
        }

        $grossProfit = $totalSalesRevenue - $cogs;
        $netProfit = $grossProfit - $operatingExpenses;
        $grossMarginPct = $totalSalesRevenue > 0 ? ($grossProfit / $totalSalesRevenue) * 100 : 0.0;
        $netMarginPct = $totalSalesRevenue > 0 ? ($netProfit / $totalSalesRevenue) * 100 : 0.0;

        $stockPurchaseValue = 0.0;
        $stockRetailValue = 0.0;
        foreach ($products as $p) {
            $stockPurchaseValue += ((int)($p['quantity'] ?? 0)) * ((float)($p['purchasePrice'] ?? 0));
            $stockRetailValue += ((int)($p['quantity'] ?? 0)) * ((float)($p['sellingPrice'] ?? 0));
        }

        $outstandingReceivables = 0.0;
        $outstandingPurchasePayables = 0.0;
        $outstandingTransactions = [];
        foreach ($allTxns as $t) {
            $due = (float)($t['dueAmount'] ?? 0);
            if ($due > 0) {
                if (($t['type'] ?? '') === 'out') {
                    $outstandingReceivables += $due;
                } elseif (($t['type'] ?? '') === 'in') {
                    $outstandingPurchasePayables += $due;
                }
                if (count($outstandingTransactions) < 50) {
                    $outstandingTransactions[] = $t;
                }
            }
        }
        $outstandingExpensePayables = 0.0;
        foreach ($allExpenses as $e) {
            $due = (float)($e['dueAmount'] ?? 0);
            if ($due > 0) {
                $outstandingExpensePayables += $due;
            }
        }
        $outstandingPayables = $outstandingPurchasePayables + $outstandingExpensePayables;

        // Monthly comparison (last 12 months)
        $monthlyMap = [];
        $now = new DateTimeImmutable('now');
        $curMonthStart = new DateTimeImmutable($now->format('Y-m') . '-01');
        for ($i = 11; $i >= 0; $i--) {
            $d = $curMonthStart->modify("-$i months");
            $key = $d->format('Y-m');
            $monthlyMap[$key] = [
                'key' => $key,
                'label' => $d->format('M Y'),
                'salesRevenue' => 0.0,
                'purchaseExpenses' => 0.0,
                'cogs' => 0.0,
                'grossProfit' => 0.0,
                'operatingExpenses' => 0.0,
                'netProfit' => 0.0,
                'unitsSold' => 0,
                'unitsPurchased' => 0,
            ];
        }

        foreach ($allTxns as $t) {
            $ref = (string)($t['reference'] ?? '');
            $type = (string)($t['type'] ?? '');
            if ($ref === 'ADJ' || $ref === 'OPEN' || $type === 'adjustment') {
                continue;
            }
            $dt = new DateTimeImmutable((string)($t['date'] ?? 'now'));
            $key = $dt->format('Y-m');
            if (!isset($monthlyMap[$key])) {
                continue;
            }
            $qty = (int)($t['quantity'] ?? 0);
            $rate = (float)($t['rate'] ?? 0);
            $amount = (float)($t['totalAmount'] ?? ($qty * $rate));
            $prod = !empty($t['productId']) ? ($prodById[$t['productId']] ?? null) : null;
            $costRate = (float)($t['costRate'] ?? 0);
            $unitCost = $costRate > 0 ? $costRate : (float)($prod['purchasePrice'] ?? 0);
            if ($type === 'out') {
                $monthlyMap[$key]['salesRevenue'] += $amount;
                $monthlyMap[$key]['cogs'] += $qty * $unitCost;
                $monthlyMap[$key]['unitsSold'] += $qty;
            } elseif ($type === 'in') {
                $monthlyMap[$key]['purchaseExpenses'] += $amount;
                $monthlyMap[$key]['unitsPurchased'] += $qty;
            }
        }
        foreach ($allExpenses as $exp) {
            $dt = new DateTimeImmutable((string)($exp['date'] ?? 'now'));
            $key = $dt->format('Y-m');
            if (isset($monthlyMap[$key])) {
                $monthlyMap[$key]['operatingExpenses'] += (float)($exp['amount'] ?? 0);
            }
        }
        $monthlyComparison = [];
        foreach ($monthlyMap as $r) {
            $gp = $r['salesRevenue'] - $r['cogs'];
            $np = $gp - $r['operatingExpenses'];
            $monthlyComparison[] = [
                'key' => $r['key'],
                'label' => $r['label'],
                'salesRevenue' => self::round2($r['salesRevenue']),
                'purchaseExpenses' => self::round2($r['purchaseExpenses']),
                'cogs' => self::round2($r['cogs']),
                'grossProfit' => self::round2($gp),
                'operatingExpenses' => self::round2($r['operatingExpenses']),
                'netProfit' => self::round2($np),
                'unitsSold' => $r['unitsSold'],
                'unitsPurchased' => $r['unitsPurchased'],
            ];
        }

        // Annual summaries
        $annualMap = [];
        $ensureYear = static function (string $y) use (&$annualMap): void {
            if (!isset($annualMap[$y])) {
                $annualMap[$y] = [
                    'year' => $y,
                    'salesRevenue' => 0.0,
                    'purchaseExpenses' => 0.0,
                    'cogs' => 0.0,
                    'grossProfit' => 0.0,
                    'operatingExpenses' => 0.0,
                    'netProfit' => 0.0,
                    'unitsSold' => 0,
                    'unitsPurchased' => 0,
                ];
            }
        };
        foreach ($allTxns as $t) {
            $ref = (string)($t['reference'] ?? '');
            $type = (string)($t['type'] ?? '');
            if ($ref === 'ADJ' || $ref === 'OPEN' || $type === 'adjustment') {
                continue;
            }
            $dt = new DateTimeImmutable((string)($t['date'] ?? 'now'));
            $y = $dt->format('Y');
            $ensureYear($y);
            $qty = (int)($t['quantity'] ?? 0);
            $rate = (float)($t['rate'] ?? 0);
            $amount = (float)($t['totalAmount'] ?? ($qty * $rate));
            $prod = !empty($t['productId']) ? ($prodById[$t['productId']] ?? null) : null;
            $costRate = (float)($t['costRate'] ?? 0);
            $unitCost = $costRate > 0 ? $costRate : (float)($prod['purchasePrice'] ?? 0);
            if ($type === 'out') {
                $annualMap[$y]['salesRevenue'] += $amount;
                $annualMap[$y]['cogs'] += $qty * $unitCost;
                $annualMap[$y]['unitsSold'] += $qty;
            } elseif ($type === 'in') {
                $annualMap[$y]['purchaseExpenses'] += $amount;
                $annualMap[$y]['unitsPurchased'] += $qty;
            }
        }
        foreach ($allExpenses as $exp) {
            $dt = new DateTimeImmutable((string)($exp['date'] ?? 'now'));
            $y = $dt->format('Y');
            $ensureYear($y);
            $annualMap[$y]['operatingExpenses'] += (float)($exp['amount'] ?? 0);
        }
        krsort($annualMap);
        $annualSummary = [];
        foreach ($annualMap as $r) {
            $gp = $r['salesRevenue'] - $r['cogs'];
            $np = $gp - $r['operatingExpenses'];
            $annualSummary[] = [
                'year' => $r['year'],
                'salesRevenue' => self::round2($r['salesRevenue']),
                'purchaseExpenses' => self::round2($r['purchaseExpenses']),
                'cogs' => self::round2($r['cogs']),
                'grossProfit' => self::round2($gp),
                'operatingExpenses' => self::round2($r['operatingExpenses']),
                'netProfit' => self::round2($np),
                'unitsSold' => $r['unitsSold'],
                'unitsPurchased' => $r['unitsPurchased'],
            ];
        }

        $topProfitableProducts = [];
        foreach ($productProfitMap as $p) {
            $rev = $p['revenue'];
            $gp = $p['grossProfit'];
            $topProfitableProducts[] = [
                'productId' => $p['productId'],
                'productName' => $p['productName'],
                'category' => $p['category'],
                'unitsSold' => $p['unitsSold'],
                'revenue' => self::round2($rev),
                'cogs' => self::round2($p['cogs']),
                'grossProfit' => self::round2($gp),
                'marginPct' => $rev > 0 ? self::round2(($gp / $rev) * 100) : 0.0,
            ];
        }
        usort($topProfitableProducts, static fn(array $a, array $b): int => $b['grossProfit'] <=> $a['grossProfit']);
        $topProfitableProducts = array_slice($topProfitableProducts, 0, 10);

        $expensesByCategory = [];
        foreach ($expenseByCategoryMap as $cat => $amt) {
            $expensesByCategory[] = ['category' => $cat, 'amount' => self::round2($amt)];
        }
        usort($expensesByCategory, static fn(array $a, array $b): int => $b['amount'] <=> $a['amount']);

        return [
            'range' => [
                'period' => $range['period'],
                'from' => $range['start']->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.000\Z'),
                'to' => $range['end']->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.999\Z'),
                'bucket' => $bucket,
            ],
            'summary' => [
                'totalSalesRevenue' => self::round2($totalSalesRevenue),
                'purchaseExpenses' => self::round2($purchaseExpenses),
                'openingStockValueRecorded' => self::round2($openingStockValueRecorded),
                'cogs' => self::round2($cogs),
                'grossProfit' => self::round2($grossProfit),
                'grossMarginPct' => self::round2($grossMarginPct),
                'operatingExpenses' => self::round2($operatingExpenses),
                'netProfit' => self::round2($netProfit),
                'netMarginPct' => self::round2($netMarginPct),
                'stockPurchaseValue' => self::round2($stockPurchaseValue),
                'stockRetailValue' => self::round2($stockRetailValue),
                'potentialInventoryProfit' => self::round2($stockRetailValue - $stockPurchaseValue),
                'outstandingReceivables' => self::round2($outstandingReceivables),
                'outstandingPayables' => self::round2($outstandingPayables),
                'totalOutstanding' => self::round2($outstandingReceivables + $outstandingPayables),
                'cashCollectedFromSales' => self::round2($cashCollectedFromSales),
                'cashPaidOut' => self::round2($cashPaidForPurchases + $cashPaidForExpenses),
                'unitsSold' => $unitsSold,
                'unitsPurchased' => $unitsPurchased,
                'salesCount' => $salesCount,
                'purchasesCount' => $purchasesCount,
                'expensesCount' => count($expensesInRange),
            ],
            'dateWiseSeries' => $dateWiseSeries,
            'monthlyComparison' => $monthlyComparison,
            'annualSummary' => $annualSummary,
            'topProfitableProducts' => $topProfitableProducts,
            'expensesByCategory' => $expensesByCategory,
            'outstandingTransactions' => $outstandingTransactions,
        ];
    }
}
