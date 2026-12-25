<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Headers: Content-Type');
header('Access-Control-Allow-Methods: POST, OPTIONS');

$config = [];
$configFile = getenv('LICENSE_CONFIG_FILE') ?: dirname(__DIR__, 2) . '/license-db-config.php';
if (is_file($configFile)) {
    $loaded = require $configFile;
    if (is_array($loaded)) {
        $config = $loaded;
    }
}

function env(string $key): ?string
{
    global $config;
    $value = getenv($key);
    if ($value !== false && $value !== '') {
        return $value;
    }
    $value = $config[$key] ?? null;
    return $value === null || $value === '' ? null : (string) $value;
}

$origin = env('APP_ORIGIN') ?: '*';
header('Access-Control-Allow-Origin: ' . $origin);

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

function respond(array $payload, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($payload);
    exit;
}

function normalizeEmail(string $email): string
{
    return strtolower(trim($email));
}

function normalizeCode(string $code): string
{
    return strtoupper((string) preg_replace('/[^0-9A-Z]/', '', strtoupper($code)));
}

function toB32(string $bytes, int $length): string
{
    $alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    $out = '';
    $bits = 0;
    $acc = 0;
    $size = strlen($bytes);

    for ($i = 0; $i < $size; $i++) {
        $acc = (($acc << 8) | ord($bytes[$i])) & 0xFFFFFFFF;
        $bits += 8;
        while ($bits >= 5 && strlen($out) < $length) {
            $out .= $alphabet[($acc >> ($bits - 5)) & 31];
            $bits -= 5;
        }
        if (strlen($out) >= $length) {
            break;
        }
    }

    while (strlen($out) < $length) {
        $out .= $alphabet[0];
    }

    return $out;
}

function deriveCode(string $email, int $year, string $secret): string
{
    $digest = hash_hmac('sha256', $email . '|' . $year . '|' . $secret, $secret, true);
    return implode('-', str_split(toB32($digest, 16), 4));
}

function matchingLicenseYear(string $email, string $code, string $secret): ?int
{
    $clean = normalizeCode($code);
    $currentYear = (int) date('Y');

    foreach ([$currentYear, $currentYear - 1] as $candidate) {
        $expected = deriveCode($email, $candidate, $secret);
        if (hash_equals(normalizeCode($expected), $clean)) {
            return $candidate;
        }
    }

    return null;
}

function licensePayload(array $row): array
{
    return [
        'activated' => (bool) $row['activated'],
        'expiresAt' => (int) $row['expires_at'],
        'email' => $row['email'],
        'activatedAt' => $row['activated_at'] === null ? null : (int) $row['activated_at'],
        'year' => $row['license_year'] === null ? null : (int) $row['license_year'],
    ];
}

try {
    $required = ['MYSQL_HOST', 'MYSQL_DATABASE', 'MYSQL_USERNAME', 'MYSQL_PASSWORD', 'LICENSE_SECRET'];
    foreach ($required as $name) {
        if (env($name) === null) {
            respond(['error' => 'Missing required configuration.'], 500);
        }
    }

    $input = json_decode(file_get_contents('php://input') ?: '', true);
    if (!is_array($input)) {
        respond(['error' => 'Invalid JSON request.'], 400);
    }

    $action = $input['action'] ?? '';
    $key = $input['key'] ?? '';
    if (!is_string($key) || strpos($key, 'snaptracker_license:') !== 0 || strlen($key) > 255) {
        respond(['error' => 'Invalid license key.'], 400);
    }

    $pdo = new PDO(
        'mysql:host=' . env('MYSQL_HOST') . ';port=' . (env('MYSQL_PORT') ?: '3306') . ';dbname=' . env('MYSQL_DATABASE') . ';charset=utf8mb4',
        env('MYSQL_USERNAME'),
        env('MYSQL_PASSWORD'),
        [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]
    );

    if ($action === 'get') {
        $statement = $pdo->prepare('SELECT email, activated, expires_at, activated_at, license_year FROM licenses WHERE user_key = :key');
        $statement->execute(['key' => $key]);
        $row = $statement->fetch();
        respond(['license' => $row ? licensePayload($row) : null]);
    }

    if ($action === 'put') {
        $license = $input['license'] ?? null;
        if (!is_array($license)) {
            respond(['error' => 'Missing license data.'], 400);
        }

        $email = normalizeEmail((string) ($license['email'] ?? ''));
        $code = (string) ($license['code'] ?? '');
        if ($email === '' || $code === '') {
            respond(['error' => 'Email and license code are required.'], 422);
        }

        $year = matchingLicenseYear($email, $code, env('LICENSE_SECRET'));
        if ($year === null) {
            respond(['error' => 'Invalid or expired license code.'], 422);
        }

        $activatedAt = (int) floor(microtime(true) * 1000);
        $expiresAt = $activatedAt + 365 * 24 * 60 * 60 * 1000;
        $statement = $pdo->prepare(
            'INSERT INTO licenses (user_key, email, activated, expires_at, code_hash, activated_at, license_year)
             VALUES (:key, :email, 1, :expiresAt, :codeHash, :activatedAt, :year)
             ON DUPLICATE KEY UPDATE
               email = VALUES(email),
               activated = 1,
               expires_at = VALUES(expires_at),
               code_hash = VALUES(code_hash),
               activated_at = VALUES(activated_at),
               license_year = VALUES(license_year),
               updated_at = CURRENT_TIMESTAMP'
        );
        $statement->execute([
            'key' => $key,
            'email' => $email,
            'expiresAt' => $expiresAt,
            'codeHash' => hash('sha256', normalizeCode($code)),
            'activatedAt' => $activatedAt,
            'year' => $year,
        ]);

        respond([
            'license' => [
                'activated' => true,
                'expiresAt' => $expiresAt,
                'email' => $email,
                'activatedAt' => $activatedAt,
                'year' => $year,
            ],
        ]);
    }

    if ($action === 'delete') {
        $statement = $pdo->prepare('DELETE FROM licenses WHERE user_key = :key');
        $statement->execute(['key' => $key]);
        respond(['deleted' => true]);
    }

    respond(['error' => 'Unsupported action.'], 400);
} catch (Throwable $error) {
    error_log($error->getMessage());
    respond(['error' => 'License database request failed.'], 500);
}
