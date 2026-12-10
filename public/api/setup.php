<?php
/**
 * ====================================================================
 * ویزارد ایمن نصب و راه‌اندازی پایگاه داده MySQL در InfinityFree و cPanel
 * سامانه جامع مدیریت و کنترل پروژه همیار
 * ====================================================================
 */

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Cache-Control: no-store, no-cache, must-revalidate, private');

$configFile = __DIR__ . '/config.php';
$message = null;
$messageType = 'info';

// Load existing non-secret values & check lock status
$dbHost = 'localhost';
$dbUser = '';
$dbName = '';
$existingSecret = '';
$isLocked = false;

if (file_exists($configFile)) {
    $content = file_get_contents($configFile);
    if (preg_match("/define\('DB_HOST',\s*'([^']*)'\);/", $content, $m)) $dbHost = $m[1];
    if (preg_match("/define\('DB_USER',\s*'([^']*)'\);/", $content, $m)) $dbUser = $m[1];
    if (preg_match("/define\('DB_NAME',\s*'([^']*)'\);/", $content, $m)) $dbName = $m[1];
    if (preg_match("/define\('API_SECRET_KEY',\s*'([^']*)'\);/", $content, $m)) $existingSecret = $m[1];

    if (!empty($dbUser) && !empty($dbName) && !empty($existingSecret)) {
        $isLocked = true;
    }
}

// Process Form Submission
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($isLocked) {
        $providedSecret = trim($_POST['setup_unlock_key'] ?? '');
        if ($providedSecret === '' || !hash_equals($existingSecret, $providedSecret)) {
            $message = 'ویزارد نصب به دلایل امنیتی پس از پیکربندی اولیه قفل شده است. برای تغییر تنظیمات، کلید امنیتی API_SECRET_KEY موجود در config.php را وارد کنید یا فایل config.php را از هاست حذف نمایید.';
            $messageType = 'error';
        } else {
            $isLocked = false;
        }
    }

    if (!$isLocked || $messageType !== 'error') {
        $dbHost = trim($_POST['db_host'] ?? '');
        $dbUser = trim($_POST['db_user'] ?? '');
        $dbPass = (string)($_POST['db_pass'] ?? '');
        $dbName = trim($_POST['db_name'] ?? '');

        if (empty($dbHost) || empty($dbUser) || empty($dbName)) {
            $message = 'لطفاً تمامی فیلدهای الزامی (آدرس سرور، نام کاربری و نام دیتابیس) را تکمیل نمایید.';
            $messageType = 'error';
        } else {
            try {
                $dsn = "mysql:host={$dbHost};dbname={$dbName};charset=utf8mb4";
                $pdo = new PDO($dsn, $dbUser, $dbPass, [
                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                    PDO::MYSQL_ATTR_INIT_COMMAND => "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci"
                ]);

                $tablesSql = "
                CREATE TABLE IF NOT EXISTS `hamyar_key_value_store` (
                  `key_name` varchar(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
                  `json_data` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `version` bigint NOT NULL DEFAULT 1,
                  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

                CREATE TABLE IF NOT EXISTS `hamyar_user_credentials` (
                  `username` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
                  `user_id` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `full_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `role` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ORG_USER',
                  `org_id` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `is_active` tinyint(1) NOT NULL DEFAULT 1,
                  `password_hash` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `security_code_hash` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `must_change_password` tinyint(1) NOT NULL DEFAULT 0,
                  `updated_at` bigint NOT NULL DEFAULT 0
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

                CREATE TABLE IF NOT EXISTS `hamyar_active_sessions` (
                  `username` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
                  `token` varchar(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `device_info` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `ip` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `last_seen` bigint NOT NULL DEFAULT 0
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

                CREATE TABLE IF NOT EXISTS `hamyar_live_notifications` (
                  `id` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
                  `timestamp` bigint NOT NULL,
                  `target_username` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `sender_username` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `sender_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `title` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `message` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `type` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'SYSTEM',
                  `project_id` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `module_id` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `record_id` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `priority` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `action_label` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

                CREATE TABLE IF NOT EXISTS `hamyar_deleted_accounts` (
                  `account_key` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
                  `user_id` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `username` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
                  `deleted_at` bigint NOT NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

                CREATE TABLE IF NOT EXISTS `hamyar_snapshots` (
                  `id` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
                  `label` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `trigger_type` varchar(50) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MANUAL',
                  `keys_count` int NOT NULL DEFAULT 0,
                  `size_kb` int NOT NULL DEFAULT 0,
                  `sha256` varchar(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `payload_json` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
                  `created_by` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'system',
                  `created_at` bigint NOT NULL
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
                ";

                $pdo->exec($tablesSql);

                // Seed default admin account if missing
                $stmtAdmin = $pdo->prepare("SELECT COUNT(*) FROM `hamyar_user_credentials` WHERE `username` = 'admin'");
                $stmtAdmin->execute();
                if ((int)$stmtAdmin->fetchColumn() === 0) {
                    $adminHash = password_hash('admin', PASSWORD_BCRYPT);
                    $nowMs = (int)round(microtime(true) * 1000);
                    $insAdmin = $pdo->prepare("
                        INSERT INTO `hamyar_user_credentials`
                        (`username`, `user_id`, `full_name`, `role`, `org_id`, `is_active`, `password_hash`, `must_change_password`, `updated_at`)
                        VALUES ('admin', 'admin', 'مدیر کل سیستم', 'SYSTEM_ADMIN', 'SYSTEM', 1, :ph, 0, :ts)
                    ");
                    $insAdmin->execute([':ph' => $adminHash, ':ts' => $nowMs]);
                }

                $jwtSecretFile = __DIR__ . '/.jwt_secret';
                $persistedJwtSecret = '';
                if (file_exists($jwtSecretFile)) {
                    $persistedJwtSecret = trim((string)@file_get_contents($jwtSecretFile));
                }

                if (strlen($persistedJwtSecret) >= 32) {
                    $generatedSecret = $persistedJwtSecret;
                } elseif (!empty($existingSecret) && strlen($existingSecret) >= 32) {
                    $generatedSecret = $existingSecret;
                } else {
                    $generatedSecret = bin2hex(random_bytes(32));
                }

                @file_put_contents($jwtSecretFile, $generatedSecret);
                @chmod($jwtSecretFile, 0600);

                $newConfigContent = "<?php\n" .
                    "/**\n" .
                    " * تنظیمات پایگاه داده MySQL ایجاد شده توسط ویزارد ایمن همیار\n" .
                    " * زمان ایجاد: " . date('Y-m-d H:i:s') . "\n" .
                    " */\n" .
                    "if (!defined('DB_CONFIG_LOADED')) {\n" .
                    "    define('DB_CONFIG_LOADED', true);\n" .
                    "    define('DB_HOST', " . var_export($dbHost, true) . ");\n" .
                    "    define('DB_USER', " . var_export($dbUser, true) . ");\n" .
                    "    define('DB_PASS', " . var_export($dbPass, true) . ");\n" .
                    "    define('DB_NAME', " . var_export($dbName, true) . ");\n" .
                    "    define('DB_PORT', 3306);\n" .
                    "    define('DB_CHARSET', 'utf8mb4');\n" .
                    "    define('API_SECRET_KEY', " . var_export($generatedSecret, true) . ");\n" .
                    "}\n";

                file_put_contents($configFile, $newConfigContent);
                @chmod($configFile, 0600);

                $isLocked = true;
                $message = 'اتصال به دیتابیس MySQL با موفقیت برقرار شد، کلید رمزنگاری سرور تولید گردید و جداول امنیتی ایجاد شدند.';
                $messageType = 'success';
            } catch (Exception $e) {
                $message = 'خطا در اتصال به پایگاه داده: ' . htmlspecialchars($e->getMessage(), ENT_QUOTES, 'UTF-8');
                $messageType = 'error';
            }
        }
    }
}
?>
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ویزارد راه‌اندازی ایمن پایگاه داده MySQL | سامانه همیار</title>
    <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;600;800;900&display=swap" rel="stylesheet">
    <style>
        :root {
            --primary: #d97706;
            --primary-hover: #b45309;
            --bg-body: #f8fafc;
            --card-bg: #ffffff;
            --border: #e2e8f0;
            --text-main: #0f172a;
            --text-muted: #64748b;
        }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: 'Vazirmatn', sans-serif;
            background-color: var(--bg-body);
            color: var(--text-main);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 24px;
        }
        .container {
            width: 100%;
            max-width: 650px;
            background: var(--card-bg);
            border: 1px solid var(--border);
            border-radius: 28px;
            box-shadow: 0 20px 40px -15px rgba(0, 0, 0, 0.07);
            overflow: hidden;
        }
        .header {
            background: linear-gradient(135deg, #1e293b, #0f172a);
            color: #ffffff;
            padding: 32px;
            text-align: right;
            border-bottom: 3px solid var(--primary);
        }
        .header h1 { font-size: 20px; font-weight: 900; margin-bottom: 8px; }
        .header p { font-size: 13px; color: #94a3b8; line-height: 1.6; }
        .body-content { padding: 32px; }
        .alert { padding: 16px 20px; border-radius: 16px; font-size: 13px; font-weight: 600; margin-bottom: 24px; line-height: 1.6; }
        .alert-success { background-color: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
        .alert-error { background-color: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
        .alert-lock { background-color: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
        .form-group { margin-bottom: 20px; text-align: right; }
        label { display: block; font-size: 12px; font-weight: 800; margin-bottom: 8px; color: #334155; }
        input {
            width: 100%;
            padding: 14px 16px;
            border-radius: 14px;
            border: 1.5px solid var(--border);
            background-color: #f8fafc;
            font-family: inherit;
            font-size: 14px;
            font-weight: 600;
            direction: ltr;
            text-align: left;
            transition: all 0.2s;
        }
        input:focus { outline: none; border-color: var(--primary); background-color: #ffffff; box-shadow: 0 0 0 4px rgba(217, 119, 6, 0.12); }
        .btn-submit {
            width: 100%;
            padding: 16px;
            border: none;
            border-radius: 16px;
            background-color: var(--primary);
            color: #ffffff;
            font-family: inherit;
            font-size: 14px;
            font-weight: 900;
            cursor: pointer;
            margin-top: 10px;
        }
        .btn-submit:hover { background-color: var(--primary-hover); }
        .footer-links {
            margin-top: 24px;
            padding-top: 20px;
            border-top: 1px solid var(--border);
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 12px;
            font-weight: 700;
        }
        .footer-links a { color: var(--primary); text-decoration: none; }
    </style>
</head>
<body>

<div class="container">
    <div class="header">
        <h1>🛠️ ویزارد اتصال ایمن پایگاه داده MySQL</h1>
        <p>تنظیم و ایمن‌سازی دیتابیس سامانه مدیریت و کنترل پروژه همیار</p>
    </div>

    <div class="body-content">
        <?php if ($message): ?>
            <div class="alert alert-<?php echo htmlspecialchars($messageType, ENT_QUOTES, 'UTF-8'); ?>">
                <?php echo $message; ?>
            </div>
        <?php endif; ?>

        <?php if ($isLocked): ?>
            <div class="alert alert-lock">
                🔒 این ویزارد پس از نصب اولیه قفل شده است تا از بازنویسی غیرمجاز تنظیمات دیتابیس جلوگیری شود. جهت تغییر تنظیمات، کلید <code>API_SECRET_KEY</code> موجود در فایل <code>api/config.php</code> را وارد نمایید.
            </div>
        <?php endif; ?>

        <form method="POST" action="" autocomplete="off">
            <?php if ($isLocked): ?>
            <div class="form-group">
                <label>کلید امنیتی بازگشایی ویزارد (API_SECRET_KEY):</label>
                <input type="password" name="setup_unlock_key" value="" placeholder="کلید ۶۴ کاراکتری داخل config.php" required>
            </div>
            <?php endif; ?>

            <div class="form-group">
                <label>آدرس سرور پایگاه داده (MySQL Hostname):</label>
                <input type="text" name="db_host" value="<?php echo htmlspecialchars($dbHost, ENT_QUOTES, 'UTF-8'); ?>" placeholder="sql100.infinityfree.com" required>
            </div>

            <div class="form-group">
                <label>نام کاربری دیتابیس (MySQL Username):</label>
                <input type="text" name="db_user" value="<?php echo htmlspecialchars($dbUser, ENT_QUOTES, 'UTF-8'); ?>" placeholder="epiz_38291028" required>
            </div>

            <div class="form-group">
                <label>رمز عبور پایگاه داده (Database Password):</label>
                <input type="password" name="db_pass" value="" placeholder="جهت امنیت، رمز فعلی نمایش داده نمی‌شود — رمز خود را وارد کنید">
            </div>

            <div class="form-group">
                <label>نام پایگاه داده (MySQL Database Name):</label>
                <input type="text" name="db_name" value="<?php echo htmlspecialchars($dbName, ENT_QUOTES, 'UTF-8'); ?>" placeholder="epiz_38291028_hamyardb" required>
            </div>

            <button type="submit" class="btn-submit">
                ⚡ تست اتصال و ذخیره ایمن پیکربندی
            </button>
        </form>

        <div class="footer-links">
            <a href="../">🏠 بازگشت به صفحه اصلی سامانه همیار</a>
            <a href="index.php?action=health" target="_blank">🔍 تست سلامت وب‌سرویس (API Health)</a>
        </div>
    </div>
</div>

</body>
</html>
