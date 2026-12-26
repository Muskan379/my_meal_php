<?php
declare(strict_types=1);

function handleAnalyticsRoute(string $method, string $subPath, array $config): bool
{
    if ($method === 'GET' && $subPath === '/financial') {
        $auth = Security::requireAuth($config);
        Security::requireVerified($auth);
        $data = AnalyticsService::computeFinancialAnalytics((string)$auth['user']['businessId'], $_GET);
        Security::jsonResponse(200, $data);
    }

    return false;
}
