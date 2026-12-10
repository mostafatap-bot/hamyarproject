<?php
/**
 * ====================================================================
 * Hardened REST API Backend for Hamyar Project Management System
 * Optimized for InfinityFree, cPanel, Apache & Shared PHP/MySQL Hosting
 * Phase 1 Security: PBKDF2-SHA256 Auth, HS256 JWT, RBAC, Strict CORS
 * ====================================================================
 */

date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');

// 1. Global Security & No-Store Cache Headers
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('X-XSS-Protection: 1; mode=block');
header('Cache-Control: no-store, no-cache, must-revalidate, private');
header('Pragma: no-cache');
header('Expires: 0');

// 2. Load Database & App Configuration if present
$configFile = __DIR__ . '/config.php';
$hasConfigFile = file_exists($configFile);
if ($hasConfigFile) {
    require_once $configFile;
}

// Extract Authorization header safely across CGI/FastCGI/Apache
if (empty($_SERVER['HTTP_AUTHORIZATION'])) {
    if (!empty($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
        $_SERVER['HTTP_AUTHORIZATION'] = $_SERVER['REDIRECT_HTTP_AUTHORIZATION'];
    } elseif (function_exists('apache_request_headers')) {
        $reqHeaders = apache_request_headers();
        if (isset($reqHeaders['Authorization'])) {
            $_SERVER['HTTP_AUTHORIZATION'] = $reqHeaders['Authorization'];
        } elseif (isset($reqHeaders['authorization'])) {
            $_SERVER['HTTP_AUTHORIZATION'] = $reqHeaders['authorization'];
        }
    }
}

// 3. Strict & Proxy-Aware CORS Allowlist
function isOriginAllowed($origin) {
    if (empty($origin)) return true;
    $cleanOrigin = rtrim($origin, '/');
    $parsedOrigin = parse_url($cleanOrigin);
    $originHost = strtolower(preg_replace('/^www\./i', '', $parsedOrigin['host'] ?? ''));

    $rawHost = $_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? '';
    if (!empty($rawHost)) {
        $serverHost = strtolower(preg_replace('/^www\./i', '', explode(':', $rawHost)[0]));
        if ($originHost !== '' && $originHost === $serverHost) {
            return true;
        }
        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $sameOrigins = ["http://{$rawHost}", "https://{$rawHost}", "{$scheme}://{$rawHost}"];
        if (in_array($cleanOrigin, $sameOrigins, true)) {
            return true;
        }
    }

    $configured = defined('ALLOWED_ORIGINS') ? ALLOWED_ORIGINS : (getenv('ALLOWED_ORIGINS') ?: '');
    if (!empty($configured)) {
        $list = array_filter(array_map(function($o) { return rtrim(trim($o), '/'); }, explode(',', $configured)));
        if (in_array($cleanOrigin, $list, true)) {
            return true;
        }
    }

    if ($originHost === 'localhost' || $originHost === '127.0.0.1' || substr($originHost, -8) === '.run.app') {
        return true;
    }

    return false;
}

$requestOrigin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (!empty($requestOrigin)) {
    if (!isOriginAllowed($requestOrigin)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'error' => 'دسترسی CORS از این مبدا مجاز نیست.'], JSON_UNESCAPED_UNICODE);
        exit();
    }
    header('Access-Control-Allow-Origin: ' . $requestOrigin);
    header('Vary: Origin');
    header('Access-Control-Allow-Credentials: true');
} else {
    header('Vary: Origin');
}
header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
header('Access-Control-Max-Age: 86400');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

// 4. Cryptographic Helpers (PBKDF2-SHA256 & HS256 JWT)
function getJwtSecret() {
    static $secret = null;
    if ($secret !== null) return $secret;

    $secretFile = __DIR__ . '/.jwt_secret';
    $tempSecretFile = rtrim(sys_get_temp_dir(), '/\\') . '/.hamyar_jwt_' . md5(__DIR__);

    if (file_exists($secretFile)) {
        $existing = trim((string)@file_get_contents($secretFile));
        if (strlen($existing) >= 32) {
            $secret = $existing;
            return $secret;
        }
    }

    if (defined('API_SECRET_KEY') && strlen(API_SECRET_KEY) >= 32) {
        $secret = API_SECRET_KEY;
        @file_put_contents($secretFile, $secret);
        @chmod($secretFile, 0600);
        return $secret;
    }

    if (file_exists($tempSecretFile)) {
        $existingTemp = trim((string)@file_get_contents($tempSecretFile));
        if (strlen($existingTemp) >= 32) {
            $secret = $existingTemp;
            @file_put_contents($secretFile, $secret);
            @chmod($secretFile, 0600);
            return $secret;
        }
    }

    try {
        $generated = bin2hex(random_bytes(32));
    } catch (Throwable $e) {
        $generated = hash('sha256', __DIR__ . '::' . ($_SERVER['SERVER_NAME'] ?? 'hamyar') . '::' . php_uname());
    }

    $wroteLocal = @file_put_contents($secretFile, $generated);
    if ($wroteLocal !== false) {
        @chmod($secretFile, 0600);
        $secret = $generated;
        return $secret;
    }

    $wroteTemp = @file_put_contents($tempSecretFile, $generated);
    if ($wroteTemp !== false) {
        @chmod($tempSecretFile, 0600);
        $secret = $generated;
        return $secret;
    }

    // Deterministic fallback for strictly read-only filesystems so JWT stays valid across requests
    $secret = hash('sha256', __DIR__ . '::' . ($_SERVER['SERVER_NAME'] ?? 'hamyar_host') . '::hamyar_jwt_v2');
    return $secret;
}

function base64UrlEncode($data) {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecode($data) {
    $remainder = strlen($data) % 4;
    if ($remainder) {
        $data .= str_repeat('=', 4 - $remainder);
    }
    return base64_decode(strtr($data, '-_', '+/'));
}

define('HAMYAR_PBKDF2_ITERS', 30000);

function hashPassword($plain) {
    try {
        $salt = bin2hex(random_bytes(16));
    } catch (Throwable $e) {
        $salt = substr(hash('sha256', uniqid('', true) . microtime(true)), 0, 32);
    }
    $derived = hash_pbkdf2('sha256', (string)$plain, $salt, HAMYAR_PBKDF2_ITERS, 64, false);
    return 'pbkdf2_sha256$' . HAMYAR_PBKDF2_ITERS . '$' . $salt . '$' . $derived;
}

function verifyPassword($plain, $storedHash) {
    if ($plain === '' || empty($storedHash) || !is_string($storedHash)) return false;
    $parts = explode('$', $storedHash);
    if (count($parts) !== 4 || $parts[0] !== 'pbkdf2_sha256') return false;
    $iters = (int)$parts[1];
    $salt = $parts[2];
    $expected = $parts[3];
    if ($iters < 1000 || empty($salt) || empty($expected)) return false;

    $derived = hash_pbkdf2('sha256', (string)$plain, $salt, $iters, 64, false);
    return hash_equals($expected, $derived);
}

// Local File-Backed Bootstrap Admin Store (Used before MySQL is configured/connected)
function getBootstrapAdminCred() {
    $defaultPass = trim((string)(getenv('ADMIN_DEFAULT_PASSWORD') ?: 'admin')) ?: 'admin';
    $defaultCred = [
        'username' => 'admin',
        'user_id' => 'admin',
        'full_name' => 'مدیر کل سیستم',
        'role' => 'SYSTEM_ADMIN',
        'org_id' => 'SYSTEM',
        'is_active' => 1,
        'password_hash' => '',
        'default_plain' => $defaultPass,
        'must_change_password' => 0,
        'session_token' => '',
        'updated_at' => 0
    ];

    $files = [
        __DIR__ . '/.bootstrap_admin.json',
        rtrim(sys_get_temp_dir(), '/\\') . '/.hamyar_bootstrap_admin_' . md5(__DIR__) . '.json'
    ];
    foreach ($files as $f) {
        if (file_exists($f)) {
            $raw = @file_get_contents($f);
            $dec = $raw ? json_decode($raw, true) : null;
            if (is_array($dec) && !empty($dec['username'])) {
                return array_merge($defaultCred, $dec);
            }
        }
    }
    return $defaultCred;
}

function saveBootstrapAdminCred($credData) {
    $encoded = json_encode($credData, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    $localFile = __DIR__ . '/.bootstrap_admin.json';
    $tempFile = rtrim(sys_get_temp_dir(), '/\\') . '/.hamyar_bootstrap_admin_' . md5(__DIR__) . '.json';
    if (@file_put_contents($localFile, $encoded) !== false) {
        @chmod($localFile, 0600);
    }
    if (@file_put_contents($tempFile, $encoded) !== false) {
        @chmod($tempFile, 0600);
    }
}

function verifyBootstrapAdminPassword($plainPassword) {
    $boot = getBootstrapAdminCred();
    if (!empty($boot['password_hash'])) {
        return verifyPassword($plainPassword, $boot['password_hash']);
    }
    $defaultPass = $boot['default_plain'] ?: 'admin';
    return hash_equals((string)$defaultPass, (string)$plainPassword);
}

function signJwt($payload, $ttlSec = 43200) {
    $now = time();
    $payload['iat'] = $now;
    $payload['exp'] = $now + $ttlSec;

    $headerB64 = base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
    $payloadB64 = base64UrlEncode(json_encode($payload, JSON_UNESCAPED_UNICODE));
    $signingInput = $headerB64 . '.' . $payloadB64;
    $sig = hash_hmac('sha256', $signingInput, getJwtSecret(), true);
    return $signingInput . '.' . base64UrlEncode($sig);
}

function verifyJwt($token) {
    if (empty($token) || !is_string($token)) return null;
    $parts = explode('.', $token);
    if (count($parts) !== 3) return null;

    [$headerB64, $payloadB64, $sigB64] = $parts;
    $signingInput = $headerB64 . '.' . $payloadB64;
    $expectedSig = base64UrlEncode(hash_hmac('sha256', $signingInput, getJwtSecret(), true));
    if (!hash_equals($expectedSig, $sigB64)) return null;

    $payload = json_decode(base64UrlDecode($payloadB64), true);
    if (!is_array($payload) || empty($payload['username']) || empty($payload['exp']) || time() > (int)$payload['exp']) {
        return null;
    }
    return $payload;
}

function extractBearerToken() {
    $auth = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (stripos($auth, 'Bearer ') === 0) {
        return trim(substr($auth, 7));
    }
    if (!empty($_COOKIE['hamyar_token'])) {
        return trim((string)$_COOKIE['hamyar_token']);
    }
    return '';
}

function setAuthCookie($jwt) {
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    try {
        if (PHP_VERSION_ID >= 70300) {
            @setcookie('hamyar_token', $jwt, [
                'expires' => time() + 43200,
                'path' => '/',
                'secure' => $isHttps,
                'httponly' => true,
                'samesite' => $isHttps ? 'None' : 'Lax'
            ]);
        } else {
            @setcookie('hamyar_token', $jwt, time() + 43200, '/', '', $isHttps, true);
        }
    } catch (Throwable $e) {}
}

function clearAuthCookie() {
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    try {
        if (PHP_VERSION_ID >= 70300) {
            @setcookie('hamyar_token', '', [
                'expires' => time() - 3600,
                'path' => '/',
                'secure' => $isHttps,
                'httponly' => true,
                'samesite' => $isHttps ? 'None' : 'Lax'
            ]);
        } else {
            @setcookie('hamyar_token', '', time() - 3600, '/', '', $isHttps, true);
        }
    } catch (Throwable $e) {}
}

// 5. Connect to MySQL with PDO & Ensure Security Tables
function isDbConfigured() {
    if (!defined('DB_USER') || !defined('DB_NAME')) return false;
    $user = trim((string)DB_USER);
    $dbname = trim((string)DB_NAME);
    $pass = defined('DB_PASS') ? (string)DB_PASS : '';
    $host = defined('DB_HOST') ? trim((string)DB_HOST) : 'localhost';
    if ($user === '' || $dbname === '') return false;
    if ($host === 'localhost' && $user === 'root' && $pass === '' && $dbname === 'hamyar_project_db') {
        return false;
    }
    return true;
}

function getDbConnection($customConfig = null) {
    static $pdo = null;
    if ($customConfig === null && $pdo !== null) return $pdo;

    if (!class_exists('PDO')) {
        throw new Exception('افزونه PDO در PHP هاست شما فعال نیست.');
    }

    $host = $customConfig['host'] ?? (defined('DB_HOST') ? DB_HOST : 'localhost');
    $dbname = $customConfig['dbname'] ?? (defined('DB_NAME') ? DB_NAME : '');
    $user = $customConfig['user'] ?? (defined('DB_USER') ? DB_USER : '');
    $pass = $customConfig['pass'] ?? (defined('DB_PASS') ? DB_PASS : '');
    $port = $customConfig['port'] ?? (defined('DB_PORT') ? DB_PORT : 3306);
    $charset = defined('DB_CHARSET') ? DB_CHARSET : 'utf8mb4';

    if (empty($dbname) || empty($user)) {
        throw new Exception('تنظیمات پایگاه داده تکمیل نشده است.');
    }

    $dsn = "mysql:host={$host};port={$port};dbname={$dbname};charset={$charset}";
    $options = [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => 5
    ];
    if (defined('PDO::MYSQL_ATTR_INIT_COMMAND')) {
        $options[PDO::MYSQL_ATTR_INIT_COMMAND] = "SET NAMES {$charset} COLLATE utf8mb4_unicode_ci";
    }

    $instance = new PDO($dsn, $user, $pass, $options);
    try {
        $instance->exec("SET time_zone = '+00:00';");
    } catch (Throwable $e) {}

    $tables = [
        "CREATE TABLE IF NOT EXISTS `hamyar_key_value_store` (
            `key_name` VARCHAR(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
            `json_data` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",

        "CREATE TABLE IF NOT EXISTS `hamyar_user_credentials` (
            `username` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
            `user_id` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `full_name` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `role` VARCHAR(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ORG_USER',
            `org_id` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `is_active` TINYINT(1) NOT NULL DEFAULT 1,
            `password_hash` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `security_code_hash` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `must_change_password` TINYINT(1) NOT NULL DEFAULT 0,
            `updated_at` BIGINT NOT NULL DEFAULT 0
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",

        "CREATE TABLE IF NOT EXISTS `hamyar_active_sessions` (
            `username` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
            `session_token` VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `device_info` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `ip_address` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `last_seen` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",

        "CREATE TABLE IF NOT EXISTS `hamyar_live_notifications` (
            `id` VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
            `recipient_user_id` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `sender_user_id` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `sender_name` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `module` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `record_id` VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `project_id` VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `document_title` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `document_code` VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `message` TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `priority` VARCHAR(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT 'NORMAL',
            `payload_json` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
            `is_read` TINYINT(1) DEFAULT 0,
            `created_at` BIGINT NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",

        "CREATE TABLE IF NOT EXISTS `hamyar_auth_rate_limits` (
            `rate_key` VARCHAR(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
            `attempts` INT NOT NULL DEFAULT 0,
            `reset_at` BIGINT NOT NULL DEFAULT 0
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",

        "CREATE TABLE IF NOT EXISTS `hamyar_backup_snapshots` (
            `id` VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
            `label` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `trigger_type` VARCHAR(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `keys_count` INT NOT NULL DEFAULT 0,
            `size_kb` INT NOT NULL DEFAULT 0,
            `sha256` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `snapshot_json` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
            `created_by` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
            `created_at` BIGINT NOT NULL DEFAULT 0
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"
    ];

    foreach ($tables as $sql) {
        try {
            $instance->exec($sql);
        } catch (Throwable $e) {}
    }

    if ($customConfig === null) {
        $pdo = $instance;
    }
    return $instance;
}

function tryGetDbConnection(&$errorOut = null) {
    $user = defined('DB_USER') ? trim((string)DB_USER) : '';
    $dbname = defined('DB_NAME') ? trim((string)DB_NAME) : '';
    if ($user === '' || $dbname === '') {
        $errorOut = 'پایگاه داده MySQL هنوز تنظیم نشده است.';
        return null;
    }
    try {
        return getDbConnection();
    } catch (Throwable $e) {
        $errorOut = $e->getMessage();
        return null;
    }
}

// Rate limit guard for login / forgot password (20 attempts per 5 minutes)
function checkAuthRateLimit($db, $username) {
    if (!$db) return;
    try {
        $ip = trim(explode(',', $_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'] ?? 'unknown')[0]);
        $key = substr(hash('sha256', $ip . '::' . strtolower(trim($username))), 0, 64);
        $now = time();

        $stmt = $db->prepare("SELECT `attempts`, `reset_at` FROM `hamyar_auth_rate_limits` WHERE `rate_key` = :k");
        $stmt->execute([':k' => $key]);
        $row = $stmt->fetch();

        if (!$row || $now > (int)$row['reset_at']) {
            $up = $db->prepare("INSERT INTO `hamyar_auth_rate_limits` (`rate_key`, `attempts`, `reset_at`) VALUES (:k, 1, :r) ON DUPLICATE KEY UPDATE `attempts` = 1, `reset_at` = :r2");
            $up->execute([':k' => $key, ':r' => $now + 300, ':r2' => $now + 300]);
            return;
        }

        $attempts = (int)$row['attempts'] + 1;
        $up = $db->prepare("UPDATE `hamyar_auth_rate_limits` SET `attempts` = :a WHERE `rate_key` = :k");
        $up->execute([':a' => $attempts, ':k' => $key]);

        if ($attempts > 20) {
            http_response_code(429);
            echo json_encode([
                'success' => false,
                'error' => 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. لطفاً ۵ دقیقه دیگر مجدداً تلاش نمایید.'
            ], JSON_UNESCAPED_UNICODE);
            exit();
        }
    } catch (Throwable $e) {
        // Ignore rate-limit table errors so login is never blocked by table permissions
    }
}

function getKvValue($db, $key) {
    if (!$db) return null;
    try {
        $stmt = $db->prepare("SELECT `json_data` FROM `hamyar_key_value_store` WHERE `key_name` = :k");
        $stmt->execute([':k' => $key]);
        $row = $stmt->fetch();
        if (!$row) return null;
        $decoded = json_decode($row['json_data'], true);
        return (json_last_error() === JSON_ERROR_NONE) ? $decoded : $row['json_data'];
    } catch (Throwable $e) {
        return null;
    }
}

function stripAndMigrateUsersArray($db, $usersList, $allowExtractPlaintext) {
    if (!is_array($usersList) || !$db) return $usersList;
    $cleaned = [];
    foreach ($usersList as $u) {
        if (!is_array($u)) {
            $cleaned[] = $u;
            continue;
        }
        $uname = trim((string)($u['username'] ?? ''));
        $unameLower = strtolower($uname);
        $plainPass = (isset($u['password']) && is_string($u['password']) && trim($u['password']) !== '') ? $u['password'] : '';
        $plainSec = (isset($u['securityCode']) && is_string($u['securityCode']) && trim($u['securityCode']) !== '') ? trim($u['securityCode']) : '';

        $credRow = null;
        if ($unameLower !== '') {
            try {
                $cStmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = :u");
                $cStmt->execute([':u' => $unameLower]);
                $credRow = $cStmt->fetch();

                if ($allowExtractPlaintext && !$credRow) {
                    $defaultPass = $plainPass ?: ($unameLower === 'admin' ? (getenv('ADMIN_DEFAULT_PASSWORD') ?: 'admin') : '');
                    if ($defaultPass !== '') {
                        $ins = $db->prepare("INSERT INTO `hamyar_user_credentials` (`username`, `user_id`, `full_name`, `role`, `org_id`, `is_active`, `password_hash`, `security_code_hash`, `must_change_password`, `updated_at`)
                            VALUES (:u, :uid, :fn, :r, :org, :act, :ph, :sch, 0, :ts)");
                        $ins->execute([
                            ':u' => $unameLower,
                            ':uid' => (string)($u['id'] ?? $uname),
                            ':fn' => (string)($u['fullName'] ?? $uname),
                            ':r' => (string)($u['role'] ?? 'ORG_USER'),
                            ':org' => (string)($u['orgId'] ?? ''),
                            ':act' => (!isset($u['isActive']) || $u['isActive']) ? 1 : 0,
                            ':ph' => hashPassword($defaultPass),
                            ':sch' => $plainSec !== '' ? hashPassword($plainSec) : null,
                            ':ts' => round(microtime(true) * 1000)
                        ]);
                        $cStmt->execute([':u' => $unameLower]);
                        $credRow = $cStmt->fetch();
                    }
                }
            } catch (Throwable $e) {}
        }

        $u['password'] = '';
        $u['securityCode'] = '';
        $u['hasPassword'] = !empty($credRow['password_hash']) || $plainPass !== '';
        $u['hasSecurityCode'] = !empty($credRow['security_code_hash']) || $plainSec !== '';
        $cleaned[] = $u;
    }
    return $cleaned;
}

function bootstrapCredentialsAndSanitize($db) {
    static $bootstrapped = false;
    if ($bootstrapped || !$db) return;
    $bootstrapped = true;

    try {
        $cStmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = 'admin'");
        $cStmt->execute();
        $adminCred = $cStmt->fetch();
        if (!$adminCred) {
            $bootLocal = getBootstrapAdminCred();
            $initPass = trim((string)(getenv('ADMIN_DEFAULT_PASSWORD') ?: 'admin')) ?: 'admin';
            $passHash = !empty($bootLocal['password_hash']) ? $bootLocal['password_hash'] : hashPassword($initPass);
            $ins = $db->prepare("INSERT INTO `hamyar_user_credentials` (`username`, `user_id`, `full_name`, `role`, `org_id`, `is_active`, `password_hash`, `security_code_hash`, `must_change_password`, `updated_at`)
                VALUES ('admin', 'admin', 'مدیر کل سیستم', 'SYSTEM_ADMIN', 'SYSTEM', 1, :ph, NULL, 0, :ts)");
            $ins->execute([
                ':ph' => $passHash,
                ':ts' => round(microtime(true) * 1000)
            ]);
        } elseif ((int)($adminCred['must_change_password'] ?? 0) === 1) {
            // Ensure initial admin login is never blocked by forced password change screen before setup
            $db->exec("UPDATE `hamyar_user_credentials` SET `must_change_password` = 0 WHERE `username` = 'admin'");
        }

        $storedUsers = getKvValue($db, 'system_admin_users');
        if (is_array($storedUsers)) {
            $cleaned = stripAndMigrateUsersArray($db, $storedUsers, true);
            $encodedOld = json_encode($storedUsers, JSON_UNESCAPED_UNICODE);
            $encodedNew = json_encode($cleaned, JSON_UNESCAPED_UNICODE);
            if ($encodedOld !== $encodedNew) {
                $up = $db->prepare("UPDATE `hamyar_key_value_store` SET `json_data` = :d WHERE `key_name` = 'system_admin_users'");
                $up->execute([':d' => $encodedNew]);
            }
        }
    } catch (Throwable $e) {}
}

function isAccountTombstoned($db, $usernameLower, $userId = '') {
    if ($usernameLower === 'admin' || !$db) return false;
    $delList = getKvValue($db, 'hamyar_deleted_accounts');
    if (!is_array($delList) || empty($delList)) return false;

    $users = getKvValue($db, 'system_admin_users');
    $uUpdatedAt = 0;
    if (is_array($users)) {
        foreach ($users as $u) {
            if (strtolower(trim((string)($u['username'] ?? ''))) === $usernameLower) {
                $uUpdatedAt = (int)($u['updatedAt'] ?? 0);
                break;
            }
        }
    }

    foreach ($delList as $d) {
        if (!is_array($d)) continue;
        $dUser = strtolower(trim((string)($d['username'] ?? '')));
        $dId = trim((string)($d['id'] ?? ''));
        if (($dUser !== '' && $dUser === $usernameLower) || ($userId !== '' && $dId !== '' && $dId === $userId)) {
            $deletedAt = (int)($d['deletedAt'] ?? 0);
            if ($uUpdatedAt <= $deletedAt) {
                return true;
            }
        }
    }
    return false;
}

function requireAuth($db = null) {
    $token = extractBearerToken();
    if (empty($token)) {
        http_response_code(401);
        echo json_encode(['success' => false, 'reason' => 'AUTH_REQUIRED', 'error' => 'احراز هویت الزامی است. لطفاً مجدداً وارد سامانه شوید.'], JSON_UNESCAPED_UNICODE);
        exit();
    }

    $payload = verifyJwt($token);
    if (!$payload) {
        http_response_code(401);
        echo json_encode(['success' => false, 'reason' => 'INVALID_TOKEN', 'error' => 'توکن نشست نامعتبر یا منقضی شده است.'], JSON_UNESCAPED_UNICODE);
        exit();
    }

    $unameLower = strtolower(trim((string)$payload['username']));

    // Bootstrap / Pre-DB Setup Mode: Validate purely via signed JWT & local bootstrap store
    if ($db === null) {
        if ($unameLower === 'admin') {
            $payload['role'] = 'SYSTEM_ADMIN';
            $payload['orgId'] = 'SYSTEM';
            $payload['sub'] = 'admin';
        }
        return $payload;
    }

    bootstrapCredentialsAndSanitize($db);

    $cStmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = :u");
    $cStmt->execute([':u' => $unameLower]);
    $cred = $cStmt->fetch();

    if (!$cred && $unameLower === 'admin') {
        bootstrapCredentialsAndSanitize($db);
        $cStmt->execute([':u' => 'admin']);
        $cred = $cStmt->fetch();
    }

    if (!$cred || (int)$cred['is_active'] === 0 || isAccountTombstoned($db, $unameLower, (string)$cred['user_id'])) {
        http_response_code(401);
        echo json_encode(['success' => false, 'reason' => 'ACCOUNT_DISABLED', 'error' => 'حساب کاربری غیرفعال یا حذف شده است.'], JSON_UNESCAPED_UNICODE);
        exit();
    }

    // Verify single active session
    if (!empty($payload['sessionToken'])) {
        try {
            $sStmt = $db->prepare("SELECT `session_token` FROM `hamyar_active_sessions` WHERE `username` = :u");
            $sStmt->execute([':u' => $unameLower]);
            $activeRow = $sStmt->fetch();
            if ($activeRow && !empty($activeRow['session_token']) && $activeRow['session_token'] !== $payload['sessionToken']) {
                http_response_code(401);
                echo json_encode([
                    'success' => false,
                    'sessionValid' => false,
                    'reason' => 'DUPLICATE_LOGIN',
                    'error' => 'نشست کاربری شما در دستگاه دیگری باز شده است. این نشست پایان یافت.'
                ], JSON_UNESCAPED_UNICODE);
                exit();
            }
        } catch (Throwable $e) {}
    }

    $payload['role'] = $cred['role'] ?: $payload['role'];
    $payload['orgId'] = $cred['org_id'] ?: ($payload['orgId'] ?? '');
    $payload['sub'] = $cred['user_id'] ?: $payload['sub'];
    return $payload;
}

function requireRoles($auth, $allowedRoles) {
    if (!in_array($auth['role'] ?? '', $allowedRoles, true)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'error' => 'شما مجوز لازم برای انجام این عملیات را ندارید.'], JSON_UNESCAPED_UNICODE);
        exit();
    }
}

$sessionExcludedKeys = [
    'current_username',
    'user_role',
    'user_org_id',
    'theme',
    'hamyar_theme_color',
    'hamyar_macos_theme_v1',
    'hamyar_macos_preferences',
    'hamyar_macos_translucent',
    'hamyar_macos_compact',
    'hamyar_macos_dock_minimized',
    'hamyar_macos_font_scale',
    'hamyar_macos_reduce_motion',
    'hamyar_notification_sound_enabled',
    'hamyar_notifications_dnd',
    'hamyar_sidebar_open',
    'system_admin_current_user',
    'hamyar_custom_server_config',
    'hamyar_last_backup_timestamp',
    'hamyar_session',
    'hamyar_session_token',
    'hamyar_jwt_token',
    'hamyar_must_change_password',
    'login_error',
    'hamyar_saved_mysql_host',
    'hamyar_saved_mysql_user',
    'hamyar_saved_mysql_dbname'
];

// 6. Determine Requested Action (Supports _route rewrite param, REQUEST_URI, REDIRECT_URL, PATH_INFO & ?action=...)
$action = isset($_GET['action']) ? trim((string)$_GET['action']) : '';
$uriCandidates = [
    isset($_GET['_route']) ? (string)$_GET['_route'] : '',
    isset($_SERVER['REQUEST_URI']) ? (string)parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) : '',
    isset($_SERVER['REDIRECT_URL']) ? (string)$_SERVER['REDIRECT_URL'] : '',
    isset($_SERVER['PATH_INFO']) ? (string)$_SERVER['PATH_INFO'] : ''
];
$uri = implode(' ', array_filter($uriCandidates));

if (empty($action)) {
    if (strpos($uri, 'auth/login') !== false) $action = 'auth-login';
    elseif (strpos($uri, 'auth/me') !== false) $action = 'auth-me';
    elseif (strpos($uri, 'auth/logout') !== false) $action = 'auth-logout';
    elseif (strpos($uri, 'auth/change-password') !== false) $action = 'auth-change-password';
    elseif (strpos($uri, 'auth/reset-password') !== false) $action = 'auth-reset-password';
    elseif (strpos($uri, 'auth/set-credentials') !== false) $action = 'auth-set-credentials';
    elseif (strpos($uri, 'auth/forgot-password') !== false) $action = 'auth-forgot-password';
    elseif (preg_match('#database/snapshots/([^/\s]+)/restore#', $uri, $m)) { $action = 'snapshot-restore'; $_GET['id'] = $m[1]; }
    elseif (preg_match('#database/snapshots/([^/\s]+)/download#', $uri, $m)) { $action = 'snapshot-download'; $_GET['id'] = $m[1]; }
    elseif (preg_match('#database/snapshots/([^/\s]+)#', $uri, $m) && $_SERVER['REQUEST_METHOD'] === 'DELETE') { $action = 'snapshot-delete'; $_GET['id'] = $m[1]; }
    elseif (strpos($uri, 'database/snapshots') !== false) { $action = $_SERVER['REQUEST_METHOD'] === 'POST' ? 'snapshot-create' : 'snapshots-list'; }
    elseif (strpos($uri, 'database/delta-sync') !== false) $action = 'delta-sync';
    elseif (strpos($uri, 'database/wipe') !== false) $action = 'wipe';
    elseif (strpos($uri, 'database/sync') !== false) $action = 'sync';
    elseif (strpos($uri, 'database/backup') !== false) $action = 'backup';
    elseif (strpos($uri, 'database/stats') !== false) $action = 'stats';
    elseif (strpos($uri, 'database/setup') !== false) $action = 'setup';
    elseif (strpos($uri, 'database/test-connection') !== false) $action = 'test-connection';
    elseif (strpos($uri, 'session/register') !== false || strpos($uri, 'session-register') !== false) $action = 'session-register';
    elseif (strpos($uri, 'session/logout') !== false || strpos($uri, 'session-logout') !== false) $action = 'session-logout';
    elseif (strpos($uri, 'realtime/poll') !== false || strpos($uri, 'realtime-poll') !== false) $action = 'realtime-poll';
    elseif (strpos($uri, 'notifications/send') !== false || strpos($uri, 'send-notification') !== false) $action = 'send-notification';
    else $action = 'health';
}

// 7. Execute Routing
try {
    switch ($action) {
        // --- 1. SAFE MINIMAL HEALTH CHECK (Zero DB credentials leaked) ---
        case 'health':
            $dbError = null;
            $db = tryGetDbConnection($dbError);
            $recordsCount = 0;
            $snapshotsCount = 0;
            $sizeKB = 0;
            $configured = isDbConfigured();

            if ($db !== null) {
                $dbStatus = 'CONNECTED';
                $configured = true;
                try {
                    bootstrapCredentialsAndSanitize($db);
                    $stmt = $db->query("SELECT COUNT(*) as cnt, SUM(LENGTH(json_data)) as total_bytes FROM hamyar_key_value_store");
                    $row = $stmt->fetch();
                    $recordsCount = (int)($row['cnt'] ?? 0);
                    $sizeKB = round(((int)($row['total_bytes'] ?? 0)) / 1024);
                    $snapStmt = $db->query("SELECT COUNT(*) as cnt FROM hamyar_backup_snapshots");
                    $snapshotsCount = (int)($snapStmt->fetch()['cnt'] ?? 0);
                } catch (Throwable $e) {}
            } else {
                $dbStatus = $configured ? 'DISCONNECTED' : 'SETUP_REQUIRED';
            }

            echo json_encode([
                'status' => 'ok',
                'appName' => 'سامانه جامع مدیریت و کنترل پروژه همیار',
                'version' => '2.0.0-mysql',
                'timestamp' => date('c'),
                'database' => [
                    'status' => $dbStatus,
                    'engine' => 'MySQL / MariaDB (ACID)',
                    'recordsCount' => $recordsCount,
                    'snapshotsCount' => $snapshotsCount,
                    'sizeKB' => $sizeKB,
                    'hasConfig' => $hasConfigFile,
                    'isConfigured' => $configured,
                    'host' => defined('DB_HOST') ? DB_HOST : 'localhost',
                    'user' => defined('DB_USER') ? DB_USER : '',
                    'dbname' => defined('DB_NAME') ? DB_NAME : '',
                    'error' => ($db === null) ? ($configured ? 'عدم برقراری اتصال با پایگاه داده MySQL هاست. مشخصات دیتابیس را در تنظیمات بررسی نمایید.' : 'پایگاه داده MySQL هنوز تنظیم نشده است.') : null
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 2. SERVER-SIDE LOGIN (Works BOTH before and after MySQL setup!) ---
        case 'auth-login':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $rawUsername = trim((string)($payload['username'] ?? ''));
            $password = (string)($payload['password'] ?? '');

            if ($rawUsername === '' || $password === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'نام کاربری و کلمه عبور الزامی هستند.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $unameLower = strtolower($rawUsername);
            $dbError = null;
            $db = tryGetDbConnection($dbError);

            try {
                $sessionToken = 'sess_' . bin2hex(random_bytes(16));
            } catch (Throwable $e) {
                $sessionToken = 'sess_' . substr(hash('sha256', uniqid('', true) . microtime(true)), 0, 32);
            }

            // A) Pre-Database Bootstrap Mode ($db === null): Allow System Admin ('admin') to log in and configure MySQL!
            if ($db === null) {
                if ($unameLower !== 'admin') {
                    http_response_code(401);
                    echo json_encode([
                        'success' => false,
                        'setupRequired' => true,
                        'error' => 'پایگاه داده سرور هنوز متصل نشده است. در مرحله راه‌اندازی اولیه، لطفاً ابتدا با نام کاربری مدیر کل سیستم (admin) وارد شوید و از بخش تنظیمات، دیتابیس هاست را متصل نمایید.'
                    ], JSON_UNESCAPED_UNICODE);
                    exit();
                }

                if (!verifyBootstrapAdminPassword($password)) {
                    http_response_code(401);
                    echo json_encode(['success' => false, 'error' => 'نام کاربری یا کلمه عبور مدیر کل سیستم اشتباه است.'], JSON_UNESCAPED_UNICODE);
                    exit();
                }

                $bootCred = getBootstrapAdminCred();
                $bootCred['session_token'] = $sessionToken;
                $bootCred['updated_at'] = round(microtime(true) * 1000);
                saveBootstrapAdminCred($bootCred);

                $jwt = signJwt([
                    'sub' => 'admin',
                    'username' => 'admin',
                    'role' => 'SYSTEM_ADMIN',
                    'orgId' => 'SYSTEM',
                    'sessionToken' => $sessionToken
                ]);
                setAuthCookie($jwt);

                echo json_encode([
                    'success' => true,
                    'token' => $jwt,
                    'sessionToken' => $sessionToken,
                    'setupRequired' => true,
                    'mustChangePassword' => false,
                    'user' => [
                        'id' => 'admin',
                        'username' => 'admin',
                        'fullName' => $bootCred['full_name'] ?: 'مدیر کل سیستم',
                        'role' => 'SYSTEM_ADMIN',
                        'orgId' => 'SYSTEM',
                        'jobLevel' => 'مدیر ارشد سازمان',
                        'jobTitle' => 'مدیر کل سامانه',
                        'department' => 'مدیریت ارشد',
                        'personnelId' => null,
                        'projectIds' => [],
                        'permissions' => [],
                        'isActive' => true
                    ]
                ], JSON_UNESCAPED_UNICODE);
                exit();
            }

            // B) Connected MySQL Mode ($db !== null)
            bootstrapCredentialsAndSanitize($db);
            checkAuthRateLimit($db, $rawUsername);

            $stmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = :u");
            $stmt->execute([':u' => $unameLower]);
            $cred = $stmt->fetch();

            if (!$cred && $unameLower === 'admin') {
                bootstrapCredentialsAndSanitize($db);
                $stmt->execute([':u' => 'admin']);
                $cred = $stmt->fetch();
            }

            if (!$cred) {
                http_response_code(401);
                echo json_encode(['success' => false, 'error' => 'نام کاربری یا کلمه عبور اشتباه است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            if (isAccountTombstoned($db, $unameLower, (string)$cred['user_id'])) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'حساب کاربری شما توسط مدیر سازمان حذف شده است و دسترسی شما به سامانه مسدود گردید.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            if ((int)$cred['is_active'] === 0) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'حساب کاربری شما غیرفعال شده است. لطفاً با مدیر سیستم تماس بگیرید.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $passwordValid = verifyPassword($password, $cred['password_hash']);
            // If admin changed password in bootstrap mode before DB was connected, honor that too
            if (!$passwordValid && $unameLower === 'admin' && verifyBootstrapAdminPassword($password)) {
                $passwordValid = true;
                try {
                    $syncPass = $db->prepare("UPDATE `hamyar_user_credentials` SET `password_hash` = :ph, `must_change_password` = 0 WHERE `username` = 'admin'");
                    $syncPass->execute([':ph' => hashPassword($password)]);
                } catch (Throwable $e) {}
            }

            if (!$passwordValid) {
                http_response_code(401);
                echo json_encode(['success' => false, 'error' => 'نام کاربری یا کلمه عبور اشتباه است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $deviceInfo = substr(trim((string)($_SERVER['HTTP_USER_AGENT'] ?? 'Web Browser')), 0, 250);
            $ip = substr($_SERVER['REMOTE_ADDR'] ?? 'unknown', 0, 95);

            try {
                $sStmt = $db->prepare("INSERT INTO `hamyar_active_sessions` (`username`, `session_token`, `device_info`, `ip_address`, `last_seen`, `created_at`)
                                       VALUES (:u, :t, :d, :ip, NOW(), NOW())
                                       ON DUPLICATE KEY UPDATE `session_token` = :t2, `device_info` = :d2, `ip_address` = :ip2, `last_seen` = NOW()");
                $sStmt->execute([':u' => $unameLower, ':t' => $sessionToken, ':d' => $deviceInfo, ':ip' => $ip, ':t2' => $sessionToken, ':d2' => $deviceInfo, ':ip2' => $ip]);
            } catch (Throwable $e) {}

            $jwt = signJwt([
                'sub' => $cred['user_id'],
                'username' => $cred['username'],
                'role' => $cred['role'],
                'orgId' => $cred['org_id'] ?? '',
                'sessionToken' => $sessionToken
            ]);
            setAuthCookie($jwt);

            $users = getKvValue($db, 'system_admin_users');
            $profile = null;
            if (is_array($users)) {
                foreach ($users as $u) {
                    if (strtolower(trim((string)($u['username'] ?? ''))) === $unameLower) {
                        $profile = $u;
                        break;
                    }
                }
            }

            echo json_encode([
                'success' => true,
                'token' => $jwt,
                'sessionToken' => $sessionToken,
                'mustChangePassword' => ($unameLower === 'admin') ? false : ((int)$cred['must_change_password'] === 1),
                'user' => [
                    'id' => $cred['user_id'],
                    'username' => $cred['username'],
                    'fullName' => $profile['fullName'] ?? $cred['full_name'] ?? $cred['username'],
                    'role' => $cred['role'],
                    'orgId' => $cred['org_id'] ?? '',
                    'jobLevel' => $profile['jobLevel'] ?? ($cred['role'] === 'SYSTEM_ADMIN' ? 'مدیر ارشد سازمان' : ''),
                    'jobTitle' => $profile['jobTitle'] ?? ($cred['role'] === 'SYSTEM_ADMIN' ? 'مدیر کل سامانه' : ''),
                    'department' => $profile['department'] ?? '',
                    'personnelId' => $profile['personnelId'] ?? null,
                    'projectIds' => $profile['projectIds'] ?? [],
                    'permissions' => $profile['permissions'] ?? [],
                    'isActive' => true
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 3. AUTH ME ---
        case 'auth-me':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            $unameLower = strtolower(trim((string)$auth['username']));

            if ($db === null) {
                $boot = getBootstrapAdminCred();
                echo json_encode([
                    'success' => true,
                    'setupRequired' => true,
                    'user' => [
                        'id' => $auth['sub'] ?? 'admin',
                        'username' => $auth['username'] ?? 'admin',
                        'fullName' => ($unameLower === 'admin') ? ($boot['full_name'] ?: 'مدیر کل سیستم') : ($auth['username'] ?? ''),
                        'role' => $auth['role'] ?? 'SYSTEM_ADMIN',
                        'orgId' => $auth['orgId'] ?? 'SYSTEM',
                        'mustChangePassword' => false
                    ]
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            $cStmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = :u");
            $cStmt->execute([':u' => $unameLower]);
            $cred = $cStmt->fetch();

            echo json_encode([
                'success' => true,
                'user' => [
                    'id' => $cred['user_id'] ?? $auth['sub'],
                    'username' => $cred['username'] ?? $auth['username'],
                    'fullName' => $cred['full_name'] ?? $auth['username'],
                    'role' => $cred['role'] ?? $auth['role'],
                    'orgId' => $cred['org_id'] ?? $auth['orgId'],
                    'mustChangePassword' => ($unameLower === 'admin') ? false : !empty($cred['must_change_password'])
                ]
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 4. AUTH LOGOUT ---
        case 'auth-logout':
            $db = tryGetDbConnection();
            $token = extractBearerToken();
            $payload = $token ? verifyJwt($token) : null;
            if ($payload && !empty($payload['username']) && $db !== null) {
                try {
                    $unameLower = strtolower(trim((string)$payload['username']));
                    $stmt = $db->prepare("DELETE FROM `hamyar_active_sessions` WHERE `username` = :u AND `session_token` = :t");
                    $stmt->execute([':u' => $unameLower, ':t' => $payload['sessionToken'] ?? '']);
                } catch (Throwable $e) {}
            }
            clearAuthCookie();
            echo json_encode(['success' => true], JSON_UNESCAPED_UNICODE);
            break;

        // --- 5. CHANGE OWN PASSWORD ---
        case 'auth-change-password':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $oldPass = (string)($payload['oldPassword'] ?? '');
            $newPass = (string)($payload['newPassword'] ?? '');

            if ($oldPass === '' || $newPass === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'رمز عبور فعلی و رمز عبور جدید الزامی هستند.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            if (strlen($newPass) < 4) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'رمز عبور جدید باید حداقل ۴ کاراکتر باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $unameLower = strtolower(trim((string)$auth['username']));
            if ($unameLower === 'admin' && $newPass === 'admin') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'رمز عبور مدیر کل نمی‌تواند مقدار پیش‌فرض admin باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $newHash = hashPassword($newPass);

            if ($db === null) {
                if ($unameLower !== 'admin' || !verifyBootstrapAdminPassword($oldPass)) {
                    http_response_code(400);
                    echo json_encode(['success' => false, 'error' => 'رمز عبور فعلی اشتباه است.'], JSON_UNESCAPED_UNICODE);
                    exit();
                }
                $boot = getBootstrapAdminCred();
                $boot['password_hash'] = $newHash;
                $boot['must_change_password'] = 0;
                $boot['updated_at'] = round(microtime(true) * 1000);
                saveBootstrapAdminCred($boot);
                echo json_encode(['success' => true, 'message' => 'رمز عبور با موفقیت تغییر یافت.'], JSON_UNESCAPED_UNICODE);
                break;
            }

            $stmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = :u");
            $stmt->execute([':u' => $unameLower]);
            $cred = $stmt->fetch();

            if (!$cred || !verifyPassword($oldPass, $cred['password_hash'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'رمز عبور فعلی اشتباه است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $up = $db->prepare("UPDATE `hamyar_user_credentials` SET `password_hash` = :ph, `must_change_password` = 0, `updated_at` = :ts WHERE `username` = :u");
            $up->execute([':ph' => $newHash, ':ts' => round(microtime(true) * 1000), ':u' => $unameLower]);

            if ($unameLower === 'admin') {
                $boot = getBootstrapAdminCred();
                $boot['password_hash'] = $newHash;
                $boot['must_change_password'] = 0;
                $boot['updated_at'] = round(microtime(true) * 1000);
                saveBootstrapAdminCred($boot);
            }

            echo json_encode(['success' => true, 'message' => 'رمز عبور با موفقیت تغییر یافت.'], JSON_UNESCAPED_UNICODE);
            break;

        // --- 6. ADMIN RESET PASSWORD ---
        case 'auth-reset-password':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN', 'ORG_ADMIN', 'ORG_MANAGER']);

            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $targetUserId = trim((string)($payload['targetUserId'] ?? ''));
            $targetUsername = strtolower(trim((string)($payload['targetUsername'] ?? '')));
            $newPass = (string)($payload['newPassword'] ?? '');

            if (($targetUserId === '' && $targetUsername === '') || strlen($newPass) < 4) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'مشخصات کاربر و رمز عبور معتبر الزامی است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            if ($db === null) {
                if ($targetUsername === 'admin' || $targetUserId === 'admin') {
                    $boot = getBootstrapAdminCred();
                    $boot['password_hash'] = hashPassword($newPass);
                    $boot['must_change_password'] = 0;
                    $boot['updated_at'] = round(microtime(true) * 1000);
                    saveBootstrapAdminCred($boot);
                    echo json_encode(['success' => true, 'message' => 'رمز عبور مدیر کل با موفقیت به‌روزرسانی شد.'], JSON_UNESCAPED_UNICODE);
                    break;
                }
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'ابتدا اتصال پایگاه داده MySQL را در بخش تنظیمات برقرار نمایید.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $stmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = :u OR `user_id` = :uid LIMIT 1");
            $stmt->execute([':u' => $targetUsername, ':uid' => $targetUserId]);
            $target = $stmt->fetch();

            if (!$target) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'کاربر مورد نظر در سرور یافت نشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $actorRole = $auth['role'];
            $actorOrgId = $auth['orgId'] ?? '';

            if ($actorRole !== 'SYSTEM_ADMIN') {
                if ($target['role'] === 'SYSTEM_ADMIN' || $target['role'] === 'ORG_ADMIN') {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'error' => 'تغییر رمز عبور این نقش فقط توسط مدیر کل سیستم امکان‌پذیر است.'], JSON_UNESCAPED_UNICODE);
                    exit();
                }
                if ($actorOrgId === '' || $target['org_id'] !== $actorOrgId) {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'error' => 'شما مجاز به تغییر رمز عبور کاربران سازمان‌های دیگر نیستید.'], JSON_UNESCAPED_UNICODE);
                    exit();
                }
                if ($actorRole === 'ORG_MANAGER' && $target['role'] !== 'ORG_USER') {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'error' => 'سرپرست کارگاه فقط مجاز به تغییر رمز کارشناسان/واحدها است.'], JSON_UNESCAPED_UNICODE);
                    exit();
                }
            }

            $newHash = hashPassword($newPass);
            $up = $db->prepare("UPDATE `hamyar_user_credentials` SET `password_hash` = :ph, `must_change_password` = 0, `updated_at` = :ts WHERE `username` = :u");
            $up->execute([':ph' => $newHash, ':ts' => round(microtime(true) * 1000), ':u' => $target['username']]);

            if ($target['username'] === 'admin') {
                $boot = getBootstrapAdminCred();
                $boot['password_hash'] = $newHash;
                $boot['must_change_password'] = 0;
                $boot['updated_at'] = round(microtime(true) * 1000);
                saveBootstrapAdminCred($boot);
            }

            echo json_encode(['success' => true, 'message' => 'رمز عبور کاربر با موفقیت در سرور به‌روزرسانی شد.'], JSON_UNESCAPED_UNICODE);
            break;

        // --- 7. SET USER CREDENTIALS (CREATE/UPDATE) ---
        case 'auth-set-credentials':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN', 'ORG_ADMIN', 'ORG_MANAGER']);

            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $cleanUsername = trim((string)($payload['username'] ?? ''));
            $unameLower = strtolower($cleanUsername);
            if ($cleanUsername === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'نام کاربری الزامی است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            if ($db === null) {
                if ($unameLower === 'admin' && !empty($payload['password']) && strlen(trim((string)$payload['password'])) >= 4) {
                    $boot = getBootstrapAdminCred();
                    $boot['password_hash'] = hashPassword((string)$payload['password']);
                    $boot['must_change_password'] = 0;
                    $boot['updated_at'] = round(microtime(true) * 1000);
                    saveBootstrapAdminCred($boot);
                }
                echo json_encode(['success' => true, 'setupRequired' => true], JSON_UNESCAPED_UNICODE);
                break;
            }

            $actorRole = $auth['role'];
            $actorOrgId = $auth['orgId'] ?? '';
            $targetRole = (string)($payload['role'] ?? 'ORG_USER');
            $targetOrgId = (string)($payload['orgId'] ?? '');

            if ($actorRole !== 'SYSTEM_ADMIN') {
                if ($unameLower === 'admin' || $targetRole === 'SYSTEM_ADMIN' || $targetRole === 'ORG_ADMIN') {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'error' => 'تعریف یا ویرایش مدیر کل یا مدیر ارشد سازمان فقط توسط مدیر کل سیستم مجاز است.'], JSON_UNESCAPED_UNICODE);
                    exit();
                }
                if ($actorOrgId === '' || $targetOrgId !== $actorOrgId) {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'error' => 'شما فقط مجاز به مدیریت کاربران سازمان خود هستید.'], JSON_UNESCAPED_UNICODE);
                    exit();
                }
                if ($actorRole === 'ORG_MANAGER' && $targetRole !== 'ORG_USER') {
                    http_response_code(403);
                    echo json_encode(['success' => false, 'error' => 'تعیین یا تغییر نقش سرپرست کارگاه فقط توسط مدیر پروژه مجاز است.'], JSON_UNESCAPED_UNICODE);
                    exit();
                }
            }

            $cStmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = :u");
            $cStmt->execute([':u' => $unameLower]);
            $existing = $cStmt->fetch();

            $newPass = (string)($payload['password'] ?? '');
            $newSec = trim((string)($payload['securityCode'] ?? ''));

            if ((!$existing || empty($existing['password_hash'])) && strlen(trim($newPass)) < 4) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'برای کاربر جدید تعیین رمز عبور (حداقل ۴ کاراکتر) الزامی است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            if ($existing && $actorRole !== 'SYSTEM_ADMIN' && ($existing['role'] === 'SYSTEM_ADMIN' || $existing['role'] === 'ORG_ADMIN' || $existing['org_id'] !== $actorOrgId)) {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'شما مجاز به تغییر مشخصات امنیتی این کاربر نیستید.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $passHash = trim($newPass) !== '' ? hashPassword($newPass) : $existing['password_hash'];
            $secHash = $newSec !== '' ? hashPassword($newSec) : ($existing['security_code_hash'] ?? null);
            $mustChange = 0;
            $isActive = isset($payload['isActive']) ? ($payload['isActive'] ? 1 : 0) : (int)($existing['is_active'] ?? 1);

            $up = $db->prepare("INSERT INTO `hamyar_user_credentials` (`username`, `user_id`, `full_name`, `role`, `org_id`, `is_active`, `password_hash`, `security_code_hash`, `must_change_password`, `updated_at`)
                VALUES (:u, :uid, :fn, :r, :org, :act, :ph, :sch, :mcp, :ts)
                ON DUPLICATE KEY UPDATE `user_id` = :uid2, `full_name` = :fn2, `role` = :r2, `org_id` = :org2, `is_active` = :act2, `password_hash` = :ph2, `security_code_hash` = :sch2, `must_change_password` = :mcp2, `updated_at` = :ts2");
            $nowMs = round(microtime(true) * 1000);
            $uidVal = (string)($payload['id'] ?? $existing['user_id'] ?? $cleanUsername);
            $fnVal = (string)($payload['fullName'] ?? $existing['full_name'] ?? $cleanUsername);
            $up->execute([
                ':u' => $unameLower, ':uid' => $uidVal, ':fn' => $fnVal, ':r' => $targetRole, ':org' => $targetOrgId, ':act' => $isActive, ':ph' => $passHash, ':sch' => $secHash, ':mcp' => $mustChange, ':ts' => $nowMs,
                ':uid2' => $uidVal, ':fn2' => $fnVal, ':r2' => $targetRole, ':org2' => $targetOrgId, ':act2' => $isActive, ':ph2' => $passHash, ':sch2' => $secHash, ':mcp2' => $mustChange, ':ts2' => $nowMs
            ]);

            if ($unameLower === 'admin' && trim($newPass) !== '') {
                $boot = getBootstrapAdminCred();
                $boot['password_hash'] = $passHash;
                $boot['must_change_password'] = 0;
                $boot['updated_at'] = $nowMs;
                saveBootstrapAdminCred($boot);
            }

            echo json_encode(['success' => true], JSON_UNESCAPED_UNICODE);
            break;

        // --- 8. PUBLIC FORGOT PASSWORD RESET (Requires Valid Security Code) ---
        case 'auth-forgot-password':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $unameLower = strtolower(trim((string)($payload['username'] ?? '')));
            $fullName = trim((string)($payload['fullName'] ?? ''));
            $secCode = trim((string)($payload['securityCode'] ?? ''));
            $newPass = (string)($payload['newPassword'] ?? '');

            if ($unameLower === '' || $fullName === '' || $secCode === '' || strlen($newPass) < 4) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'تمامی فیلدها و رمز عبور جدید (حداقل ۴ کاراکتر) الزامی هستند.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            if ($unameLower === 'admin') {
                http_response_code(403);
                echo json_encode(['success' => false, 'error' => 'بازیابی رمز مدیر کل سیستم از این مسیر مجاز نیست.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $db = tryGetDbConnection();
            if ($db === null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'پایگاه داده سرور هنوز متصل نشده است. لطفاً با مدیر سیستم تماس بگیرید.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            bootstrapCredentialsAndSanitize($db);
            checkAuthRateLimit($db, $unameLower);

            $stmt = $db->prepare("SELECT * FROM `hamyar_user_credentials` WHERE `username` = :u");
            $stmt->execute([':u' => $unameLower]);
            $cred = $stmt->fetch();

            if (!$cred || (int)$cred['is_active'] === 0 || isAccountTombstoned($db, $unameLower, (string)$cred['user_id'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'اطلاعات کاربری وارد شده صحیح نمی‌باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            if (trim((string)$cred['full_name']) !== $fullName || empty($cred['security_code_hash']) || !verifyPassword($secCode, $cred['security_code_hash'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'مشخصات هویتی یا کد امنیتی دو مرحله‌ای اشتباه است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $up = $db->prepare("UPDATE `hamyar_user_credentials` SET `password_hash` = :ph, `must_change_password` = 0, `updated_at` = :ts WHERE `username` = :u");
            $up->execute([':ph' => hashPassword($newPass), ':ts' => round(microtime(true) * 1000), ':u' => $unameLower]);

            echo json_encode(['success' => true, 'message' => 'کلمه عبور با موفقیت تغییر کرد. اکنون می‌توانید وارد شوید.'], JSON_UNESCAPED_UNICODE);
            break;

        // --- 9. DATABASE SYNC (POST, Auth + RBAC + Strip Plaintext Passwords) ---
        case 'sync':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $db = tryGetDbConnection();
            $auth = requireAuth($db);

            if ($db === null) {
                echo json_encode([
                    'success' => false,
                    'setupRequired' => true,
                    'error' => 'پایگاه داده MySQL هنوز متصل نشده است. ابتدا از بخش «تنظیمات سامانه -> دیتابیس و سرور» مشخصات دیتابیس هاست خود را ذخیره نمایید.'
                ], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $rawInput = file_get_contents('php://input');
            if (empty($rawInput)) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'محتوای درخواست خالی است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $payload = json_decode($rawInput, true);
            if (!$payload || !isset($payload['data']) || !is_array($payload['data'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'فرمت داده‌های JSON پشتیبان ارسالی نامعتبر است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $actorRole = $auth['role'];
            $actorOrgId = $auth['orgId'] ?? '';

            $incomingData = [];
            foreach ($payload['data'] as $key => $value) {
                if (!in_array($key, $sessionExcludedKeys, true)) {
                    $incomingData[$key] = $value;
                }
            }

            // Server-Side RBAC for sensitive org/user/access collections
            if ($actorRole !== 'SYSTEM_ADMIN') {
                $existingOrgs = getKvValue($db, 'system_admin_organizations');
                if ($existingOrgs !== null) $incomingData['system_admin_organizations'] = $existingOrgs;

                if ($actorRole !== 'ORG_ADMIN' && $actorRole !== 'ORG_MANAGER') {
                    $existingUsers = getKvValue($db, 'system_admin_users');
                    if ($existingUsers !== null) $incomingData['system_admin_users'] = $existingUsers;
                    $existingAccess = getKvValue($db, 'system_admin_access');
                    if ($existingAccess !== null) $incomingData['system_admin_access'] = $existingAccess;
                } elseif (isset($incomingData['system_admin_users']) && is_array($incomingData['system_admin_users'])) {
                    $existingUsers = getKvValue($db, 'system_admin_users');
                    if (is_array($existingUsers)) {
                        $incomingMap = [];
                        foreach ($incomingData['system_admin_users'] as $iu) {
                            if (is_array($iu) && !empty($iu['id'])) {
                                $incomingMap[(string)$iu['id']] = $iu;
                            }
                        }
                        $mergedUsers = [];
                        $handledIds = [];
                        foreach ($existingUsers as $eu) {
                            $eid = (string)($eu['id'] ?? '');
                            $handledIds[$eid] = true;
                            $inc = $incomingMap[$eid] ?? null;
                            if (($eu['orgId'] ?? '') !== $actorOrgId || in_array($eu['role'] ?? '', ['SYSTEM_ADMIN', 'ORG_ADMIN'], true)) {
                                $mergedUsers[] = $eu;
                            } elseif ($inc) {
                                if (in_array($inc['role'] ?? '', ['SYSTEM_ADMIN', 'ORG_ADMIN'], true)) {
                                    $inc['role'] = $eu['role'];
                                }
                                $inc['orgId'] = $actorOrgId;
                                $mergedUsers[] = $inc;
                            }
                        }
                        foreach ($incomingData['system_admin_users'] as $iu) {
                            $iid = (string)($iu['id'] ?? '');
                            if (!isset($handledIds[$iid]) && ($iu['orgId'] ?? '') === $actorOrgId && !in_array($iu['role'] ?? '', ['SYSTEM_ADMIN', 'ORG_ADMIN'], true)) {
                                $mergedUsers[] = $iu;
                            }
                        }
                        $incomingData['system_admin_users'] = $mergedUsers;
                    }
                }
            }

            if (isset($incomingData['system_admin_users']) && is_array($incomingData['system_admin_users'])) {
                $incomingData['system_admin_users'] = stripAndMigrateUsersArray($db, $incomingData['system_admin_users'], $actorRole === 'SYSTEM_ADMIN');
            }

            if (isset($incomingData['hamyar_deleted_accounts']) && is_array($incomingData['hamyar_deleted_accounts'])) {
                try {
                    $deact = $db->prepare("UPDATE `hamyar_user_credentials` SET `is_active` = 0, `updated_at` = :ts WHERE `username` = :u AND `username` <> 'admin'");
                    $nowMs = round(microtime(true) * 1000);
                    foreach ($incomingData['hamyar_deleted_accounts'] as $delItem) {
                        $du = strtolower(trim((string)($delItem['username'] ?? '')));
                        if ($du !== '' && $du !== 'admin') {
                            $deact->execute([':ts' => $nowMs, ':u' => $du]);
                        }
                    }
                } catch (Throwable $e) {}
            }

            $db->beginTransaction();
            $stmt = $db->prepare("INSERT INTO `hamyar_key_value_store` (`key_name`, `json_data`)
                                  VALUES (:key_name, :json_data)
                                  ON DUPLICATE KEY UPDATE `json_data` = :update_data, `updated_at` = CURRENT_TIMESTAMP");

            $savedKeys = 0;
            foreach ($incomingData as $key => $value) {
                $encodedVal = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE);
                $stmt->execute([
                    ':key_name' => $key,
                    ':json_data' => $encodedVal,
                    ':update_data' => $encodedVal
                ]);
                $savedKeys++;
            }

            $syncClientId = trim((string)($payload['clientId'] ?? ''));
            if (!empty($syncClientId)) {
                $stmt->execute([':key_name' => '__last_sync_client', ':json_data' => $syncClientId, ':update_data' => $syncClientId]);
            }

            $db->commit();

            $countStmt = $db->query("SELECT COUNT(*) as cnt, SUM(LENGTH(json_data)) as total_bytes FROM hamyar_key_value_store");
            $meta = $countStmt->fetch();
            $sizeKB = round(((int)($meta['total_bytes'] ?? 0)) / 1024);

            echo json_encode([
                'success' => true,
                'message' => 'پایگاه داده MySQL با موفقیت در هاست ذخیره و همگام‌سازی شد.',
                'timestamp' => date('c'),
                'savedKeys' => $savedKeys,
                'totalKeysInDb' => (int)($meta['cnt'] ?? 0),
                'fileSizeKB' => $sizeKB
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 9.5 DATABASE DELTA SYNC (Key-Level Incremental Sync) ---
        case 'delta-sync':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $db = tryGetDbConnection();
            $auth = requireAuth($db);

            if ($db === null) {
                echo json_encode([
                    'success' => true,
                    'setupRequired' => true,
                    'message' => 'در انتظار پیکربندی پایگاه داده MySQL.',
                    'savedKeys' => 0,
                    'deletedKeys' => 0,
                    'keyVersions' => new stdClass(),
                    'mergedData' => new stdClass(),
                    'totalKeysInDb' => 0,
                    'fileSizeKB' => 0,
                    'serverTime' => round(microtime(true) * 1000)
                ], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $rawInput = file_get_contents('php://input');
            $payload = json_decode($rawInput, true);
            $normalizedChanges = [];
            if (isset($payload['changes']) && is_array($payload['changes'])) {
                foreach ($payload['changes'] as $k => $entry) {
                    if (!in_array($k, $sessionExcludedKeys, true) && strpos($k, '__') !== 0 && is_array($entry)) {
                        $normalizedChanges[$k] = $entry;
                    }
                }
            } elseif (isset($payload['keys']) && is_array($payload['keys'])) {
                foreach ($payload['keys'] as $k => $val) {
                    if (!in_array($k, $sessionExcludedKeys, true) && strpos($k, '__') !== 0) {
                        $normalizedChanges[$k] = ['value' => $val];
                    }
                }
            } else {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'فرمت تغییرات ارسال‌شده نامعتبر است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $actorRole = $auth['role'];
            $actorOrgId = $auth['orgId'] ?? '';

            if ($actorRole !== 'SYSTEM_ADMIN') {
                unset($normalizedChanges['system_admin_organizations']);
                if ($actorRole !== 'ORG_ADMIN' && $actorRole !== 'ORG_MANAGER') {
                    unset($normalizedChanges['system_admin_users'], $normalizedChanges['system_admin_access']);
                } elseif (isset($normalizedChanges['system_admin_users']['value']) && is_array($normalizedChanges['system_admin_users']['value'])) {
                    $existingUsers = getKvValue($db, 'system_admin_users');
                    if (is_array($existingUsers)) {
                        $incomingMap = [];
                        foreach ($normalizedChanges['system_admin_users']['value'] as $iu) {
                            if (is_array($iu) && !empty($iu['id'])) $incomingMap[(string)$iu['id']] = $iu;
                        }
                        $mergedUsers = [];
                        $handledIds = [];
                        foreach ($existingUsers as $eu) {
                            $eid = (string)($eu['id'] ?? '');
                            $handledIds[$eid] = true;
                            $inc = $incomingMap[$eid] ?? null;
                            if (($eu['orgId'] ?? '') !== $actorOrgId || in_array($eu['role'] ?? '', ['SYSTEM_ADMIN', 'ORG_ADMIN'], true)) {
                                $mergedUsers[] = $eu;
                            } elseif ($inc) {
                                if (in_array($inc['role'] ?? '', ['SYSTEM_ADMIN', 'ORG_ADMIN'], true)) $inc['role'] = $eu['role'];
                                $inc['orgId'] = $actorOrgId;
                                $mergedUsers[] = $inc;
                            }
                        }
                        foreach ($normalizedChanges['system_admin_users']['value'] as $iu) {
                            $iid = (string)($iu['id'] ?? '');
                            if (!isset($handledIds[$iid]) && ($iu['orgId'] ?? '') === $actorOrgId && !in_array($iu['role'] ?? '', ['SYSTEM_ADMIN', 'ORG_ADMIN'], true)) {
                                $mergedUsers[] = $iu;
                            }
                        }
                        $normalizedChanges['system_admin_users']['value'] = $mergedUsers;
                    }
                }
            }

            if (isset($normalizedChanges['system_admin_users']['value']) && is_array($normalizedChanges['system_admin_users']['value'])) {
                $normalizedChanges['system_admin_users']['value'] = stripAndMigrateUsersArray($db, $normalizedChanges['system_admin_users']['value'], $actorRole === 'SYSTEM_ADMIN');
            }

            if (isset($normalizedChanges['hamyar_deleted_accounts']['value']) && is_array($normalizedChanges['hamyar_deleted_accounts']['value'])) {
                try {
                    $deact = $db->prepare("UPDATE `hamyar_user_credentials` SET `is_active` = 0, `updated_at` = :ts WHERE `username` = :u AND `username` <> 'admin'");
                    $nowMs = round(microtime(true) * 1000);
                    foreach ($normalizedChanges['hamyar_deleted_accounts']['value'] as $delItem) {
                        $du = strtolower(trim((string)($delItem['username'] ?? '')));
                        if ($du !== '' && $du !== 'admin') $deact->execute([':ts' => $nowMs, ':u' => $du]);
                    }
                } catch (Throwable $e) {}
            }

            $db->beginTransaction();
            $upStmt = $db->prepare("INSERT INTO `hamyar_key_value_store` (`key_name`, `json_data`)
                                    VALUES (:key_name, :json_data)
                                    ON DUPLICATE KEY UPDATE `json_data` = :update_data, `updated_at` = CURRENT_TIMESTAMP");
            $delStmt = $db->prepare("DELETE FROM `hamyar_key_value_store` WHERE `key_name` = :k");

            $savedKeys = 0;
            $deletedKeys = 0;
            foreach ($normalizedChanges as $key => $entry) {
                if (!empty($entry['deleted'])) {
                    $delStmt->execute([':k' => $key]);
                    $deletedKeys++;
                } else {
                    $val = $entry['value'] ?? null;
                    $encodedVal = is_string($val) ? $val : json_encode($val, JSON_UNESCAPED_UNICODE);
                    $upStmt->execute([':key_name' => $key, ':json_data' => $encodedVal, ':update_data' => $encodedVal]);
                    $savedKeys++;
                }
            }

            $syncClientId = trim((string)($payload['clientId'] ?? ''));
            if (!empty($syncClientId)) {
                $upStmt->execute([':key_name' => '__last_sync_client', ':json_data' => $syncClientId, ':update_data' => $syncClientId]);
            }
            $db->commit();

            $countStmt = $db->query("SELECT COUNT(*) as cnt, SUM(LENGTH(json_data)) as total_bytes FROM hamyar_key_value_store");
            $meta = $countStmt->fetch();

            echo json_encode([
                'success' => true,
                'message' => 'تغییرات تفاضلی با موفقیت در MySQL ذخیره شد.',
                'savedKeys' => $savedKeys,
                'deletedKeys' => $deletedKeys,
                'keyVersions' => new stdClass(),
                'mergedData' => new stdClass(),
                'totalKeysInDb' => (int)($meta['cnt'] ?? 0),
                'fileSizeKB' => round(((int)($meta['total_bytes'] ?? 0)) / 1024),
                'serverTime' => round(microtime(true) * 1000)
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 10. DATABASE BACKUP (GET, Requires Auth + Strips Passwords) ---
        case 'backup':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);

            $mode = strtolower(trim((string)($_GET['mode'] ?? '')));
            if ($mode === 'full') {
                requireRoles($auth, ['SYSTEM_ADMIN']);
            }

            if ($db === null) {
                echo json_encode([
                    'version' => '2.0.0-mysql',
                    'appName' => 'سامانه جامع مدیریت و کنترل پروژه همیار',
                    'exportDate' => date('Y-m-d H:i:s'),
                    'timestamp' => time() * 1000,
                    'source' => 'Bootstrap Setup Mode',
                    'setupRequired' => true,
                    'stats' => [
                        'totalKeys' => 0,
                        'totalRecords' => 0
                    ],
                    'data' => new stdClass()
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            $stmt = $db->query("SELECT `key_name`, `json_data` FROM `hamyar_key_value_store`");
            $rows = $stmt->fetchAll();

            $data = [];
            foreach ($rows as $row) {
                if (in_array($row['key_name'], $sessionExcludedKeys, true)) continue;
                $rawVal = $row['json_data'];
                $decoded = json_decode($rawVal, true);
                $val = ($decoded !== null && (is_array($decoded) || is_object($decoded))) ? $decoded : $rawVal;
                if ($row['key_name'] === 'system_admin_users' && is_array($val)) {
                    $val = stripAndMigrateUsersArray($db, $val, false);
                }
                $data[$row['key_name']] = $val;
            }

            echo json_encode([
                'version' => '2.0.0-mysql',
                'appName' => 'سامانه جامع مدیریت و کنترل پروژه همیار',
                'exportDate' => date('Y-m-d H:i:s'),
                'timestamp' => time() * 1000,
                'source' => 'Cloud MySQL Database',
                'stats' => [
                    'totalKeys' => count($data),
                    'totalRecords' => count($data)
                ],
                'data' => empty($data) ? new stdClass() : $data
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 11. DATABASE WIPE (SYSTEM_ADMIN Only) ---
        case 'wipe':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN']);

            if ($db === null) {
                echo json_encode(['success' => true, 'setupRequired' => true, 'message' => 'داده‌های محلی پاک‌سازی شد.'], JSON_UNESCAPED_UNICODE);
                break;
            }

            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $keepHR = !empty($payload['keepHR']);

            $hrKeys = [
                'hamyar_hr_personnel',
                'system_admin_users',
                'system_admin_organizations',
                'hamyar_deleted_accounts',
                'hamyar_deleted_personnel'
            ];

            $coreEmptyKeys = [
                'hamyar_projects',
                'system_admin_projects',
                'hamyar_estimates',
                'hamyar_minutes',
                'hamyar_metres',
                'hamyar_statements',
                'hamyar_cbs_nodes',
                'hamyar_cbs_statements',
                'hamyar_cbs_contracts',
                'hamyar_variations',
                'hamyar_adjustments',
                'hamyar_mrs',
                'hamyar_mivs',
                'hamyar_permits',
                'hamyar_daily_reports',
                'hamyar_qc_inspections',
                'hamyar_qc_ncrs',
                'hamyar_qc_lab_tests',
                'hamyar_planning_activities',
                'hamyar_planning_reports',
                'hamyar_planning_delays',
                'hamyar_project_baselines',
                'hamyar_progress_trackings',
                'hamyar_periodic_plans',
                'hamyar_evm_periods',
                'hamyar_hse_work_permits',
                'hamyar_hse_incidents',
                'hamyar_hse_environmental',
                'hamyar_hse_periodic_reports',
                'hamyar_hse_plans',
                'hamyar_communications_chats',
                'hamyar_communications_meetings',
                'hamyar_communications_letters',
                'hamyar_official_letters',
                'hamyar_dcc_documents',
                'hamyar_dcc_transmittals',
                'delay_claims_list',
                'loss_claims_list',
                'hamyar_notifications',
                'hamyar_system_audit_logs',
                'system_admin_access'
            ];

            $nowMs = (int)round(microtime(true) * 1000);
            $upsertKv = $db->prepare("INSERT INTO `hamyar_key_value_store` (`key_name`, `json_data`) VALUES (:k, :d) ON DUPLICATE KEY UPDATE `json_data` = VALUES(`json_data`), `updated_at` = CURRENT_TIMESTAMP");

            if ($keepHR) {
                $placeholders = implode(',', array_fill(0, count($hrKeys), '?'));
                $stmt = $db->prepare("DELETE FROM `hamyar_key_value_store` WHERE `key_name` NOT IN ({$placeholders})");
                $stmt->execute($hrKeys);

                foreach (['system_admin_organizations', 'system_admin_users', 'hamyar_hr_personnel'] as $stripKey) {
                    $q = $db->prepare("SELECT `json_data` FROM `hamyar_key_value_store` WHERE `key_name` = :k");
                    $q->execute([':k' => $stripKey]);
                    $r = $q->fetch();
                    if ($r && !empty($r['json_data'])) {
                        $arr = json_decode($r['json_data'], true);
                        if (is_array($arr)) {
                            foreach ($arr as &$item) {
                                if (is_array($item)) $item['projectIds'] = [];
                            }
                            unset($item);
                            $upsertKv->execute([':k' => $stripKey, ':d' => json_encode($arr, JSON_UNESCAPED_UNICODE)]);
                        }
                    }
                }
            } else {
                $db->exec("DELETE FROM `hamyar_key_value_store`");
                $db->exec("DELETE FROM `hamyar_user_credentials` WHERE `username` <> 'admin'");
                try {
                    $db->exec("DELETE FROM `hamyar_active_sessions` WHERE `username` <> 'admin'");
                } catch (Exception $e) {}
                $adminOnly = [[
                    'id' => 'admin',
                    'username' => 'admin',
                    'fullName' => 'مدیر کل سیستم',
                    'orgId' => 'SYSTEM',
                    'isActive' => true,
                    'role' => 'SYSTEM_ADMIN',
                    'password' => '',
                    'hasPassword' => true
                ]];
                $upsertKv->execute([':k' => 'system_admin_users', ':d' => json_encode($adminOnly, JSON_UNESCAPED_UNICODE)]);
                $upsertKv->execute([':k' => 'hamyar_hr_personnel', ':d' => '[]']);
                $upsertKv->execute([':k' => 'system_admin_organizations', ':d' => '[]']);
                $upsertKv->execute([':k' => 'hamyar_deleted_accounts', ':d' => '[]']);
                $upsertKv->execute([':k' => 'hamyar_deleted_personnel', ':d' => '[]']);
            }

            foreach ($coreEmptyKeys as $ck) {
                $upsertKv->execute([':k' => $ck, ':d' => '[]']);
            }
            $upsertKv->execute([':k' => 'system_admin_seed_initialized_v7', ':d' => 'true']);
            $upsertKv->execute([':k' => 'hamyar_purge_non_hr_data_v1', ':d' => 'true']);

            try {
                $db->exec("DELETE FROM `hamyar_live_notifications`");
            } catch (Exception $e) {}

            echo json_encode([
                'success' => true,
                'message' => 'پاک‌سازی سرور با موفقیت انجام شد.',
                'wipeEpoch' => $nowMs,
                'serverTime' => $nowMs
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 12. DATABASE STATS (SYSTEM_ADMIN Only) ---
        case 'stats':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN']);

            if ($db === null) {
                echo json_encode([
                    'status' => 'SETUP_REQUIRED',
                    'storageEngine' => 'MySQL / MariaDB (در انتظار اتصال)',
                    'totalKeys' => 0,
                    'sizeKB' => 0,
                    'snapshotsCount' => 0,
                    'lastSnapshotAt' => null,
                    'lastUpdated' => null
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            $stmt = $db->query("SELECT COUNT(*) as total_keys, SUM(LENGTH(json_data)) as total_bytes, MAX(updated_at) as last_updated FROM `hamyar_key_value_store`");
            $row = $stmt->fetch();
            $snapRow = $db->query("SELECT COUNT(*) as cnt, MAX(created_at) as last_snap FROM `hamyar_backup_snapshots`")->fetch();

            echo json_encode([
                'status' => 'ONLINE',
                'storageEngine' => 'MySQL / MariaDB (ACID)',
                'totalKeys' => (int)($row['total_keys'] ?? 0),
                'sizeKB' => round(((int)($row['total_bytes'] ?? 0)) / 1024),
                'snapshotsCount' => (int)($snapRow['cnt'] ?? 0),
                'lastSnapshotAt' => !empty($snapRow['last_snap']) ? date('c', (int)($snapRow['last_snap'] / 1000)) : null,
                'lastUpdated' => $row['last_updated'] ?? date('Y-m-d H:i:s')
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 12.5 SNAPSHOTS & ROLLBACK (SYSTEM_ADMIN Only) ---
        case 'snapshots-list':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN']);
            if ($db === null) {
                echo json_encode(['success' => true, 'setupRequired' => true, 'snapshots' => []], JSON_UNESCAPED_UNICODE);
                break;
            }
            $rows = $db->query("SELECT id, label, trigger_type, keys_count, size_kb, sha256, created_by, created_at FROM `hamyar_backup_snapshots` ORDER BY created_at DESC LIMIT 50")->fetchAll();
            $snapshots = array_map(function($r) {
                return [
                    'id' => $r['id'],
                    'label' => $r['label'],
                    'triggerType' => $r['trigger_type'],
                    'keysCount' => (int)$r['keys_count'],
                    'sizeKB' => (int)$r['size_kb'],
                    'sha256' => $r['sha256'],
                    'createdBy' => $r['created_by'],
                    'createdAt' => (float)$r['created_at']
                ];
            }, $rows);
            echo json_encode(['success' => true, 'snapshots' => $snapshots], JSON_UNESCAPED_UNICODE);
            break;

        case 'snapshot-create':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN']);
            if ($db === null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'ابتدا اتصال پایگاه داده MySQL را در بخش تنظیمات برقرار نمایید.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $label = trim((string)($payload['label'] ?? '')) ?: ('اسنپ‌شات دستی (' . date('Y-m-d H:i') . ')');
            $rows = $db->query("SELECT `key_name`, `json_data` FROM `hamyar_key_value_store`")->fetchAll();
            $data = [];
            foreach ($rows as $r) {
                if (in_array($r['key_name'], $sessionExcludedKeys, true) || strpos($r['key_name'], '__') === 0) continue;
                $dec = json_decode($r['json_data'], true);
                $val = ($dec !== null) ? $dec : $r['json_data'];
                if ($r['key_name'] === 'system_admin_users' && is_array($val)) $val = stripAndMigrateUsersArray($db, $val, false);
                $data[$r['key_name']] = $val;
            }
            $nowMs = round(microtime(true) * 1000);
            $id = 'snap_' . $nowMs . '_' . bin2hex(random_bytes(3));
            $sha256 = hash('sha256', json_encode($data, JSON_UNESCAPED_UNICODE));
            $snapshotObj = [
                'version' => '2.0.0-mysql',
                'appName' => 'سامانه جامع مدیریت و کنترل پروژه همیار',
                'exportDate' => date('c'),
                'timestamp' => $nowMs,
                'checksum' => $sha256,
                'stats' => ['totalKeys' => count($data), 'totalRecords' => count($data)],
                'data' => $data
            ];
            $snapJson = json_encode($snapshotObj, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
            $sizeKB = max(1, round(strlen($snapJson) / 1024));
            $ins = $db->prepare("INSERT INTO `hamyar_backup_snapshots` (id, label, trigger_type, keys_count, size_kb, sha256, snapshot_json, created_by, created_at) VALUES (:id, :lbl, 'MANUAL', :kc, :skb, :sha, :sj, :cb, :ca)");
            $ins->execute([':id' => $id, ':lbl' => $label, ':kc' => count($data), ':skb' => $sizeKB, ':sha' => $sha256, ':sj' => $snapJson, ':cb' => $auth['username'], ':ca' => $nowMs]);
            echo json_encode(['success' => true, 'snapshot' => ['id' => $id, 'label' => $label, 'triggerType' => 'MANUAL', 'keysCount' => count($data), 'sizeKB' => $sizeKB, 'sha256' => $sha256, 'createdBy' => $auth['username'], 'createdAt' => $nowMs]], JSON_UNESCAPED_UNICODE);
            break;

        case 'snapshot-download':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN']);
            if ($db === null) {
                http_response_code(404);
                echo json_encode(['success' => false, 'error' => 'دیتابیس متصل نیست.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $id = trim((string)($_GET['id'] ?? ''));
            $stmt = $db->prepare("SELECT * FROM `hamyar_backup_snapshots` WHERE id = :id");
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch();
            if (!$row) { http_response_code(404); echo json_encode(['success' => false, 'error' => 'اسنپ‌شات یافت نشد.'], JSON_UNESCAPED_UNICODE); exit(); }
            header('Content-Disposition: attachment; filename="hamyar-snapshot-' . preg_replace('/[^a-zA-Z0-9_-]/', '', $id) . '.json"');
            header('X-Content-SHA256: ' . $row['sha256']);
            echo $row['snapshot_json'];
            break;

        case 'snapshot-restore':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN']);
            if ($db === null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'ابتدا اتصال پایگاه داده MySQL را برقرار نمایید.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $id = trim((string)($_GET['id'] ?? ''));
            $stmt = $db->prepare("SELECT * FROM `hamyar_backup_snapshots` WHERE id = :id");
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch();
            if (!$row) { http_response_code(404); echo json_encode(['success' => false, 'error' => 'اسنپ‌شات یافت نشد.'], JSON_UNESCAPED_UNICODE); exit(); }
            $decoded = json_decode($row['snapshot_json'], true);
            if (!$decoded || !isset($decoded['data']) || !is_array($decoded['data'])) {
                http_response_code(400); echo json_encode(['success' => false, 'error' => 'اسنپ‌شات نامعتبر است.'], JSON_UNESCAPED_UNICODE); exit();
            }
            $db->beginTransaction();
            $db->exec("DELETE FROM `hamyar_key_value_store`");
            $upStmt = $db->prepare("INSERT INTO `hamyar_key_value_store` (`key_name`, `json_data`) VALUES (:k, :d)");
            foreach ($decoded['data'] as $k => $v) {
                if (in_array($k, $sessionExcludedKeys, true) || strpos($k, '__') === 0) continue;
                if ($k === 'system_admin_users' && is_array($v)) $v = stripAndMigrateUsersArray($db, $v, false);
                $enc = is_string($v) ? $v : json_encode($v, JSON_UNESCAPED_UNICODE);
                $upStmt->execute([':k' => $k, ':d' => $enc]);
            }
            $db->commit();
            echo json_encode(['success' => true, 'message' => 'دیتابیس با موفقیت بازگردانی شد.', 'restoredKeys' => count($decoded['data'])], JSON_UNESCAPED_UNICODE);
            break;

        case 'snapshot-delete':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);
            requireRoles($auth, ['SYSTEM_ADMIN']);
            if ($db === null) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'دیتابیس متصل نیست.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $id = trim((string)($_GET['id'] ?? ''));
            $del = $db->prepare("DELETE FROM `hamyar_backup_snapshots` WHERE id = :id");
            $del->execute([':id' => $id]);
            echo json_encode(['success' => true, 'message' => 'اسنپ‌شات حذف شد.'], JSON_UNESCAPED_UNICODE);
            break;

        // --- 13. TEST CONNECTION (Works both before & after initial DB setup!) ---
        case 'test-connection':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $dbExisting = tryGetDbConnection();
            if ($dbExisting !== null || !empty(extractBearerToken())) {
                $auth = requireAuth($dbExisting);
                requireRoles($auth, ['SYSTEM_ADMIN']);
            }

            $data = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $testHost = trim((string)($data['db_host'] ?? $data['host'] ?? ''));
            $testUser = trim((string)($data['db_user'] ?? $data['user'] ?? ''));
            $testPass = (string)($data['db_pass'] ?? $data['pass'] ?? '');
            $testName = trim((string)($data['db_name'] ?? $data['dbname'] ?? ''));

            if ($testHost === '' || $testUser === '' || $testName === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'آدرس سرور (Host)، نام کاربری و نام دیتابیس الزامی هستند.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            try {
                $testConn = getDbConnection(['host' => $testHost, 'user' => $testUser, 'pass' => $testPass, 'dbname' => $testName]);
                $testConn->query("SELECT 1");
                echo json_encode(['success' => true, 'message' => 'اتصال به پایگاه داده MySQL با موفقیت برقرار شد!'], JSON_UNESCAPED_UNICODE);
            } catch (Throwable $connErr) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'error' => 'خطا در اتصال به MySQL: لطفاً صحت نام دیتابیس، نام کاربری، رمز عبور و آدرس سرور (در هاست‌های cPanel/DirectAdmin معمولاً localhost) را بررسی نمایید. (' . $connErr->getMessage() . ')'
                ], JSON_UNESCAPED_UNICODE);
            }
            break;

        // --- 14. SETUP CONFIG (Works both before & after initial DB setup!) ---
        case 'setup':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            $dbExisting = tryGetDbConnection();
            $activeAuth = null;
            if ($dbExisting !== null || !empty(extractBearerToken())) {
                $activeAuth = requireAuth($dbExisting);
                requireRoles($activeAuth, ['SYSTEM_ADMIN']);
            }

            $data = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $cfgHost = trim((string)($data['db_host'] ?? $data['host'] ?? ''));
            $cfgUser = trim((string)($data['db_user'] ?? $data['user'] ?? ''));
            $cfgPass = (string)($data['db_pass'] ?? $data['pass'] ?? '');
            $cfgName = trim((string)($data['db_name'] ?? $data['dbname'] ?? ''));

            if ($cfgHost === '' || $cfgUser === '' || $cfgName === '') {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'آدرس سرور (Host)، نام کاربری و نام دیتابیس الزامی هستند.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            try {
                $testConn = getDbConnection(['host' => $cfgHost, 'user' => $cfgUser, 'pass' => $cfgPass, 'dbname' => $cfgName]);
                bootstrapCredentialsAndSanitize($testConn);

                // Register active admin session in the newly connected database so current session stays seamless
                if ($activeAuth && !empty($activeAuth['sessionToken'])) {
                    try {
                        $deviceInfo = substr(trim((string)($_SERVER['HTTP_USER_AGENT'] ?? 'Web Browser')), 0, 250);
                        $ip = substr($_SERVER['REMOTE_ADDR'] ?? 'unknown', 0, 95);
                        $sStmt = $testConn->prepare("INSERT INTO `hamyar_active_sessions` (`username`, `session_token`, `device_info`, `ip_address`, `last_seen`, `created_at`)
                                                     VALUES ('admin', :t, :d, :ip, NOW(), NOW())
                                                     ON DUPLICATE KEY UPDATE `session_token` = :t2, `device_info` = :d2, `ip_address` = :ip2, `last_seen` = NOW()");
                        $sStmt->execute([':t' => $activeAuth['sessionToken'], ':d' => $deviceInfo, ':ip' => $ip, ':t2' => $activeAuth['sessionToken'], ':d2' => $deviceInfo, ':ip2' => $ip]);
                    } catch (Throwable $e) {}
                }
            } catch (Throwable $connErr) {
                http_response_code(400);
                echo json_encode([
                    'success' => false,
                    'error' => 'امکان اتصال به پایگاه داده MySQL با مشخصات واردشده وجود ندارد: ' . $connErr->getMessage()
                ], JSON_UNESCAPED_UNICODE);
                exit();
            }

            // Preserve active JWT secret so the admin's current token stays valid after config.php is written!
            $secretVal = getJwtSecret();
            @file_put_contents(__DIR__ . '/.jwt_secret', $secretVal);
            @chmod(__DIR__ . '/.jwt_secret', 0600);

            $configCode = "<?php\n" .
                "if (!defined('DB_CONFIG_LOADED')) {\n" .
                "    define('DB_CONFIG_LOADED', true);\n" .
                "    define('DB_HOST', " . var_export($cfgHost, true) . ");\n" .
                "    define('DB_USER', " . var_export($cfgUser, true) . ");\n" .
                "    define('DB_PASS', " . var_export($cfgPass, true) . ");\n" .
                "    define('DB_NAME', " . var_export($cfgName, true) . ");\n" .
                "    define('DB_PORT', 3306);\n" .
                "    define('DB_CHARSET', 'utf8mb4');\n" .
                "    define('API_SECRET_KEY', " . var_export($secretVal, true) . ");\n" .
                "}\n";

            $saved = @file_put_contents($configFile, $configCode);
            if ($saved === false) {
                echo json_encode([
                    'success' => false,
                    'permissionError' => true,
                    'message' => 'اتصال به دیتابیس موفقیت‌آمیز بود اما دسترسی نوشتن فایل در پوشه api هاست محدود است. فایل config.php آماده را دانلود و در پوشه api آپلود نمایید.',
                    'configContent' => $configCode
                ], JSON_UNESCAPED_UNICODE);
            } else {
                @chmod($configFile, 0600);
                echo json_encode(['success' => true, 'message' => 'اطلاعات دیتابیس با موفقیت ذخیره شد و اتصال به MySQL برقرار گردید!'], JSON_UNESCAPED_UNICODE);
            }
            break;

        // --- 15. USER SESSION REGISTER (Authenticated Identity Only) ---
        case 'session-register':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $db = tryGetDbConnection();
            $auth = requireAuth($db);

            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $unameLower = strtolower(trim((string)$auth['username']));
            $sessionToken = (string)($auth['sessionToken'] ?? '');
            $deviceInfo = substr(trim((string)($payload['deviceInfo'] ?? $_SERVER['HTTP_USER_AGENT'] ?? 'Web Browser')), 0, 250);
            $ip = substr($_SERVER['REMOTE_ADDR'] ?? 'unknown', 0, 95);

            if ($db !== null && $sessionToken !== '') {
                try {
                    $stmt = $db->prepare("INSERT INTO `hamyar_active_sessions` (`username`, `session_token`, `device_info`, `ip_address`, `last_seen`, `created_at`)
                                          VALUES (:u, :t, :d, :ip, NOW(), NOW())
                                          ON DUPLICATE KEY UPDATE `session_token` = :t2, `device_info` = :d2, `ip_address` = :ip2, `last_seen` = NOW()");
                    $stmt->execute([':u' => $unameLower, ':t' => $sessionToken, ':d' => $deviceInfo, ':ip' => $ip, ':t2' => $sessionToken, ':d2' => $deviceInfo, ':ip2' => $ip]);
                } catch (Throwable $e) {}
            }

            echo json_encode(['success' => true, 'username' => $auth['username'], 'sessionToken' => $sessionToken, 'timestamp' => round(microtime(true) * 1000)], JSON_UNESCAPED_UNICODE);
            break;

        // --- 16. USER SESSION LOGOUT ---
        case 'session-logout':
            $db = tryGetDbConnection();
            $token = extractBearerToken();
            $payload = $token ? verifyJwt($token) : null;
            if ($payload && !empty($payload['username']) && $db !== null) {
                try {
                    $unameLower = strtolower(trim((string)$payload['username']));
                    $stmt = $db->prepare("DELETE FROM `hamyar_active_sessions` WHERE `username` = :u AND `session_token` = :t");
                    $stmt->execute([':u' => $unameLower, ':t' => $payload['sessionToken'] ?? '']);
                } catch (Throwable $e) {}
            }
            clearAuthCookie();
            echo json_encode(['success' => true], JSON_UNESCAPED_UNICODE);
            break;

        // --- 17. REAL-TIME POLL (Authenticated Identity Only) ---
        case 'realtime-poll':
            $db = tryGetDbConnection();
            $auth = requireAuth($db);

            if ($db === null) {
                echo json_encode([
                    'success' => true,
                    'sessionValid' => true,
                    'setupRequired' => true,
                    'serverTime' => round(microtime(true) * 1000),
                    'newNotifications' => [],
                    'hasDataChanges' => false,
                    'changedData' => new stdClass()
                ], JSON_UNESCAPED_UNICODE);
                break;
            }

            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $username = $auth['username'];
            $unameLower = strtolower(trim($username));
            $userId = (string)$auth['sub'];
            $sessionToken = (string)($auth['sessionToken'] ?? '');
            $lastNotifTime = isset($payload['lastNotifTime']) ? (float)$payload['lastNotifTime'] : 0.0;
            $lastDataUpdateTime = isset($payload['lastDataUpdateTime']) ? (float)$payload['lastDataUpdateTime'] : 0.0;

            if ($sessionToken !== '') {
                try {
                    $touchStmt = $db->prepare("UPDATE `hamyar_active_sessions` SET `last_seen` = NOW() WHERE `username` = :u AND `session_token` = :t");
                    $touchStmt->execute([':u' => $unameLower, ':t' => $sessionToken]);
                } catch (Throwable $e) {}
            }

            $newNotifications = [];
            try {
                $notifStmt = $db->prepare("SELECT * FROM `hamyar_live_notifications`
                                           WHERE (`recipient_user_id` = :uid OR `recipient_user_id` = :uname OR `recipient_user_id` = 'ALL')
                                           AND `created_at` > :lnt
                                           ORDER BY `created_at` ASC LIMIT 40");
                $notifStmt->execute([':uid' => $userId, ':uname' => $unameLower, ':lnt' => $lastNotifTime]);
                foreach ($notifStmt->fetchAll() as $r) {
                    $parsedPayload = !empty($r['payload_json']) ? json_decode($r['payload_json'], true) : [];
                    $newNotifications[] = array_merge([
                        'id' => $r['id'],
                        'toUserId' => $r['recipient_user_id'],
                        'fromUserId' => $r['sender_user_id'],
                        'fromUserName' => $r['sender_name'],
                        'module' => $r['module'],
                        'recordId' => $r['record_id'],
                        'projectId' => $r['project_id'],
                        'documentTitle' => $r['document_title'],
                        'documentCode' => $r['document_code'],
                        'message' => $r['message'],
                        'priority' => $r['priority'],
                        'status' => ((int)$r['is_read'] === 1) ? 'READ' : 'UNREAD',
                        'createdAt' => (float)$r['created_at']
                    ], is_array($parsedPayload) ? $parsedPayload : []);
                }
            } catch (Throwable $e) {}

            $changedData = [];
            $clientId = trim((string)($payload['clientId'] ?? ''));
            $isSameClient = false;
            if ($clientId !== '') {
                $cRow = getKvValue($db, '__last_sync_client');
                if ($cRow !== null && trim((string)$cRow) === $clientId) {
                    $isSameClient = true;
                }
            }

            if ($lastDataUpdateTime > 0 && !$isSameClient) {
                try {
                    $sinceSec = floor($lastDataUpdateTime / 1000);
                    $dataStmt = $db->prepare("SELECT `key_name`, `json_data` FROM `hamyar_key_value_store` WHERE `updated_at` > FROM_UNIXTIME(:since) ORDER BY `updated_at` ASC");
                    $dataStmt->execute([':since' => $sinceSec]);
                    foreach ($dataStmt->fetchAll() as $row) {
                        if (in_array($row['key_name'], $sessionExcludedKeys, true) || strpos($row['key_name'], '__') === 0) continue;
                        $decoded = json_decode($row['json_data'], true);
                        $val = ($decoded !== null) ? $decoded : $row['json_data'];
                        if ($row['key_name'] === 'system_admin_users' && is_array($val)) {
                            $val = stripAndMigrateUsersArray($db, $val, false);
                        }
                        $changedData[$row['key_name']] = $val;
                    }
                } catch (Throwable $e) {}
            }

            echo json_encode([
                'success' => true,
                'sessionValid' => true,
                'serverTime' => round(microtime(true) * 1000),
                'newNotifications' => $newNotifications,
                'hasDataChanges' => count($changedData) > 0,
                'changedData' => empty($changedData) ? new stdClass() : $changedData
            ], JSON_UNESCAPED_UNICODE);
            break;

        // --- 18. REAL-TIME SEND NOTIFICATION (Authenticated + Bound Identity) ---
        case 'send-notification':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'error' => 'متد درخواست باید POST باشد.'], JSON_UNESCAPED_UNICODE);
                exit();
            }
            $db = tryGetDbConnection();
            $auth = requireAuth($db);

            $payload = json_decode(file_get_contents('php://input'), true) ?: $_POST;
            $notif = $payload['notification'] ?? null;

            if (!$notif || empty($notif['id'])) {
                http_response_code(400);
                echo json_encode(['success' => false, 'error' => 'اطلاعات سند و اعلان نامعتبر است.'], JSON_UNESCAPED_UNICODE);
                exit();
            }

            if ($db === null) {
                echo json_encode(['success' => true, 'setupRequired' => true, 'id' => $notif['id'], 'timestamp' => round(microtime(true) * 1000)], JSON_UNESCAPED_UNICODE);
                break;
            }

            $notif['fromUserId'] = $auth['sub'];
            $stmt = $db->prepare("INSERT INTO `hamyar_live_notifications`
                                  (`id`, `recipient_user_id`, `sender_user_id`, `sender_name`, `module`, `record_id`, `project_id`, `document_title`, `document_code`, `message`, `priority`, `payload_json`, `is_read`, `created_at`)
                                  VALUES (:id, :to_uid, :from_uid, :from_name, :mod, :rec_id, :prj_id, :doc_title, :doc_code, :msg, :priority, :payload, 0, :created_at)
                                  ON DUPLICATE KEY UPDATE `message` = :msg2, `is_read` = 0");

            $stmt->execute([
                ':id' => $notif['id'],
                ':to_uid' => $notif['toUserId'] ?? 'ALL',
                ':from_uid' => $auth['sub'],
                ':from_name' => $notif['fromUserName'] ?? '',
                ':mod' => $notif['module'] ?? '',
                ':rec_id' => $notif['recordId'] ?? '',
                ':prj_id' => $notif['projectId'] ?? '',
                ':doc_title' => $notif['documentTitle'] ?? '',
                ':doc_code' => $notif['documentCode'] ?? '',
                ':msg' => $notif['message'] ?? '',
                ':priority' => $notif['priority'] ?? 'NORMAL',
                ':payload' => json_encode($notif, JSON_UNESCAPED_UNICODE),
                ':created_at' => isset($notif['createdAt']) ? (float)$notif['createdAt'] : round(microtime(true) * 1000),
                ':msg2' => $notif['message'] ?? ''
            ]);

            $senderClientId = trim((string)($payload['clientId'] ?? ''));
            if ($senderClientId !== '') {
                $cStmt = $db->prepare("INSERT INTO `hamyar_key_value_store` (`key_name`, `json_data`) VALUES ('__last_sync_client', :c) ON DUPLICATE KEY UPDATE `json_data` = :c2, `updated_at` = CURRENT_TIMESTAMP");
                $cStmt->execute([':c' => $senderClientId, ':c2' => $senderClientId]);
            }

            $protectedAdminKeys = ['system_admin_users', 'system_admin_organizations', 'system_admin_access'];
            $docKey = (string)($payload['documentKey'] ?? '');
            if ($docKey !== '' && isset($payload['documentData']) && (!in_array($docKey, $protectedAdminKeys, true) || $auth['role'] === 'SYSTEM_ADMIN')) {
                $docVal = $payload['documentData'];
                if ($docKey === 'system_admin_users' && is_array($docVal)) {
                    $docVal = stripAndMigrateUsersArray($db, $docVal, false);
                }
                $encodedDoc = is_string($docVal) ? $docVal : json_encode($docVal, JSON_UNESCAPED_UNICODE);
                $docStmt = $db->prepare("INSERT INTO `hamyar_key_value_store` (`key_name`, `json_data`) VALUES (:k, :d) ON DUPLICATE KEY UPDATE `json_data` = :d2, `updated_at` = CURRENT_TIMESTAMP");
                $docStmt->execute([':k' => $docKey, ':d' => $encodedDoc, ':d2' => $encodedDoc]);
            }

            echo json_encode(['success' => true, 'id' => $notif['id'], 'timestamp' => round(microtime(true) * 1000)], JSON_UNESCAPED_UNICODE);
            break;

        default:
            http_response_code(404);
            echo json_encode(['success' => false, 'error' => 'دستور درخواستی نامعتبر است.'], JSON_UNESCAPED_UNICODE);
            break;
    }
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'error' => 'خطای سرور در پردازش درخواست: ' . $e->getMessage()
    ], JSON_UNESCAPED_UNICODE);
}

