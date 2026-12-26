<?php
declare(strict_types=1);

use MongoDB\BSON\ObjectId;
use MongoDB\BSON\Regex;
use MongoDB\BSON\UTCDateTime;
use MongoDB\Driver\BulkWrite;
use MongoDB\Driver\Command;
use MongoDB\Driver\Manager;
use MongoDB\Driver\Query;

final class MongoDb
{
    private static ?Manager $manager = null;
    private static string $dbName = 'stockgo';
    private static bool $indexesEnsured = false;

    public static function init(array $config): void
    {
        if (self::$manager === null) {
            self::$dbName = $config['mongoDb'] ?: 'stockgo';
            self::$manager = new Manager($config['mongoUri']);
        }
    }

    public static function manager(): Manager
    {
        if (self::$manager === null) {
            $cfg = require dirname(__DIR__, 2) . '/config/env.php';
            self::init($cfg);
        }
        return self::$manager;
    }

    public static function dbName(): string
    {
        return self::$dbName;
    }

    public static function ping(): bool
    {
        $res = self::manager()->executeCommand('admin', new Command(['ping' => 1]))->toArray();
        return !empty($res) && (float)($res[0]->ok ?? 0) === 1.0;
    }

    public static function collection(string $name): MongoCollection
    {
        self::ensureIndexes();
        return new MongoCollection(self::manager(), self::$dbName, $name);
    }

    public static function objectId(?string $id = null): ObjectId
    {
        if ($id === null) {
            return new ObjectId();
        }
        return new ObjectId($id);
    }

    public static function tryObjectId(?string $id): ?ObjectId
    {
        if ($id === null || $id === '' || !preg_match('/^[a-f0-9]{24}$/i', $id)) {
            return null;
        }
        try {
            return new ObjectId($id);
        } catch (Throwable) {
            return null;
        }
    }

    public static function utcDate(?int $ms = null): UTCDateTime
    {
        return $ms === null ? new UTCDateTime() : new UTCDateTime($ms);
    }

    public static function utcDateFromIso(?string $iso): UTCDateTime
    {
        if ($iso === null || trim($iso) === '') {
            return new UTCDateTime();
        }
        $ts = strtotime($iso);
        if ($ts === false) {
            return new UTCDateTime();
        }
        return new UTCDateTime($ts * 1000);
    }

    public static function regexExactInsensitive(string $value): Regex
    {
        return new Regex('^' . preg_quote($value, '/') . '$', 'i');
    }

    public static function normalize(mixed $value): mixed
    {
        if ($value instanceof ObjectId) {
            return (string)$value;
        }
        if ($value instanceof UTCDateTime) {
            $dt = $value->toDateTime();
            $dt->setTimezone(new DateTimeZone('UTC'));
            return $dt->format('Y-m-d\TH:i:s.v\Z');
        }
        if ($value instanceof stdClass || $value instanceof MongoDB\Model\BSONDocument) {
            $arr = (array)$value;
            return self::normalizeAssoc($arr);
        }
        if ($value instanceof MongoDB\Model\BSONArray) {
            $out = [];
            foreach ($value as $item) {
                $out[] = self::normalize($item);
            }
            return $out;
        }
        if (is_array($value)) {
            if (array_is_list($value)) {
                return array_map([self::class, 'normalize'], $value);
            }
            return self::normalizeAssoc($value);
        }
        return $value;
    }

    private static function normalizeAssoc(array $arr): array
    {
        $out = [];
        foreach ($arr as $k => $v) {
            if ($k === '_id') {
                $out['id'] = self::normalize($v);
            } else {
                $out[$k] = self::normalize($v);
            }
        }
        return $out;
    }

    public static function ensureIndexes(): void
    {
        if (self::$indexesEnsured) {
            return;
        }
        self::$indexesEnsured = true;

        $flagFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'stockgo_idx_' . md5(self::$dbName . '_v1') . '.flag';
        if (is_file($flagFile) && (time() - (int)@filemtime($flagFile)) < 86400) {
            return;
        }

        $specs = [
            'users' => [
                ['key' => ['email' => 1], 'name' => 'uniq_email', 'unique' => true],
                ['key' => ['businessId' => 1], 'name' => 'idx_user_business'],
                ['key' => ['verificationTokenHash' => 1], 'name' => 'idx_user_verify_tok'],
                ['key' => ['resetTokenHash' => 1], 'name' => 'idx_user_reset_tok'],
            ],
            'sessions' => [
                ['key' => ['tokenHash' => 1], 'name' => 'uniq_session_token', 'unique' => true],
                ['key' => ['userId' => 1], 'name' => 'idx_session_user'],
                ['key' => ['expiresAt' => 1], 'name' => 'idx_session_expires'],
            ],
            'categories' => [
                ['key' => ['businessId' => 1, 'nameLower' => 1], 'name' => 'uniq_cat_biz_name', 'unique' => true],
                ['key' => ['businessId' => 1], 'name' => 'idx_cat_biz'],
            ],
            'products' => [
                ['key' => ['businessId' => 1, 'nameLower' => 1], 'name' => 'uniq_prod_biz_name', 'unique' => true],
                ['key' => ['businessId' => 1, 'categoryId' => 1], 'name' => 'idx_prod_biz_cat'],
            ],
            'transactions' => [
                ['key' => ['businessId' => 1, 'date' => -1], 'name' => 'idx_txn_biz_date'],
                ['key' => ['businessId' => 1, 'type' => 1], 'name' => 'idx_txn_biz_type'],
                ['key' => ['businessId' => 1, 'paymentStatus' => 1], 'name' => 'idx_txn_biz_pay'],
            ],
            'payments' => [
                ['key' => ['businessId' => 1, 'paidAt' => -1], 'name' => 'idx_pay_biz_date'],
                ['key' => ['transactionId' => 1], 'name' => 'idx_pay_txn'],
            ],
            'expenses' => [
                ['key' => ['businessId' => 1, 'date' => -1], 'name' => 'idx_exp_biz_date'],
            ],
            'auditLogs' => [
                ['key' => ['businessId' => 1, 'createdAt' => -1], 'name' => 'idx_audit_biz_date'],
            ],
            'rateLimits' => [
                ['key' => ['key' => 1], 'name' => 'uniq_rate_key', 'unique' => true],
                ['key' => ['expiresAt' => 1], 'name' => 'ttl_rate_expires', 'expireAfterSeconds' => 0],
            ],
        ];

        $mgr = self::manager();
        foreach ($specs as $col => $indexes) {
            try {
                $mgr->executeCommand(self::$dbName, new Command([
                    'createIndexes' => $col,
                    'indexes' => $indexes,
                ]));
            } catch (Throwable) {
                // ignore if already exists or transient during ping
            }
        }
        @file_put_contents($flagFile, (string)time());
    }
}

final class MongoCollection
{
    private string $namespace;

    public function __construct(
        private Manager $manager,
        private string $db,
        private string $name
    ) {
        $this->namespace = $db . '.' . $name;
    }

    public function findMany(array $filter = [], array $options = []): array
    {
        $query = new Query($filter, $options);
        $cursor = $this->manager->executeQuery($this->namespace, $query);
        $out = [];
        foreach ($cursor as $doc) {
            $out[] = MongoDb::normalize($doc);
        }
        return $out;
    }

    public function findOne(array $filter = [], array $options = []): ?array
    {
        $options['limit'] = 1;
        $rows = $this->findMany($filter, $options);
        return $rows[0] ?? null;
    }

    public function count(array $filter = []): int
    {
        $cmd = new Command([
            'count' => $this->name,
            'query' => (object)$filter,
        ]);
        $res = $this->manager->executeCommand($this->db, $cmd)->toArray();
        return (int)($res[0]->n ?? 0);
    }

    public function insertOne(array $doc): string
    {
        if (!isset($doc['_id'])) {
            $doc['_id'] = new ObjectId();
        }
        $bulk = new BulkWrite();
        $bulk->insert($doc);
        $this->manager->executeBulkWrite($this->namespace, $bulk);
        return (string)$doc['_id'];
    }

    public function insertMany(array $docs): int
    {
        if (empty($docs)) {
            return 0;
        }
        $bulk = new BulkWrite();
        foreach ($docs as $doc) {
            if (!isset($doc['_id'])) {
                $doc['_id'] = new ObjectId();
            }
            $bulk->insert($doc);
        }
        $res = $this->manager->executeBulkWrite($this->namespace, $bulk);
        return (int)$res->getInsertedCount();
    }

    public function updateOne(array $filter, array $update, array $options = []): int
    {
        $bulk = new BulkWrite();
        $bulk->update($filter, $update, array_merge(['multi' => false, 'upsert' => false], $options));
        $res = $this->manager->executeBulkWrite($this->namespace, $bulk);
        return (int)$res->getModifiedCount();
    }

    public function updateMany(array $filter, array $update): int
    {
        $bulk = new BulkWrite();
        $bulk->update($filter, $update, ['multi' => true, 'upsert' => false]);
        $res = $this->manager->executeBulkWrite($this->namespace, $bulk);
        return (int)$res->getModifiedCount();
    }

    public function deleteOne(array $filter): int
    {
        $bulk = new BulkWrite();
        $bulk->delete($filter, ['limit' => 1]);
        $res = $this->manager->executeBulkWrite($this->namespace, $bulk);
        return (int)$res->getDeletedCount();
    }

    public function deleteMany(array $filter): int
    {
        $bulk = new BulkWrite();
        $bulk->delete($filter, ['limit' => 0]);
        $res = $this->manager->executeBulkWrite($this->namespace, $bulk);
        return (int)$res->getDeletedCount();
    }
}
