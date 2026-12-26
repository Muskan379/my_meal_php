<?php
declare(strict_types=1);

final class Audit
{
    public static function log(
        string $businessId,
        ?string $userId,
        string $action,
        string $entity,
        ?string $entityId = null,
        string $details = ''
    ): void {
        try {
            $bizOid = MongoDb::tryObjectId($businessId);
            if (!$bizOid) {
                return;
            }
            MongoDb::collection('auditLogs')->insertOne([
                'businessId' => $bizOid,
                'userId' => $userId ? MongoDb::tryObjectId($userId) : null,
                'action' => $action,
                'entity' => $entity,
                'entityId' => $entityId,
                'details' => mb_substr($details, 0, 500),
                'createdAt' => MongoDb::utcDate(),
            ]);
        } catch (Throwable $err) {
            error_log('Audit log write failed: ' . $err->getMessage());
        }
    }
}
