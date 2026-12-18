<?php

namespace Kanboard\Plugin\ModernUI\Controller;

use Kanboard\Controller\BaseController;

/**
 * Liefert die HTML-Shell der ModernUI (Login + SPA) und verarbeitet Login/Logout.
 */
class ModernController extends BaseController
{
    /**
     * GET /modern – rendert die SPA-Shell (eingeloggt: App, sonst Login).
     */
    public function show()
    {
        $boot = $this->bootPayload();
        $assetBase = $boot['assetBase'];
        $v = $this->pluginVersion();

        $bootJson = json_encode($boot, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES);
        $cssUrl = htmlspecialchars($assetBase . '/app.css?v=' . $v, ENT_QUOTES, 'UTF-8');
        $jsUrl = htmlspecialchars($assetBase . '/app.js?v=' . $v, ENT_QUOTES, 'UTF-8');
        $nonce = base64_encode(random_bytes(16));
        $nonceAttr = ' nonce="' . htmlspecialchars($nonce, ENT_QUOTES, 'UTF-8') . '"';

        $html = '<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>KanBoard</title>
<script' . $nonceAttr . '>(function(){try{var t=localStorage.getItem("kb.theme");if(t!=="dark"&&t!=="light"){t=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}document.documentElement.dataset.theme=t;}catch(e){document.documentElement.dataset.theme="light";}})();</script>
<link rel="stylesheet" href="' . $cssUrl . '">
<script' . $nonceAttr . '>window.KB_MODERN = ' . $bootJson . ';</script>
</head>
<body>
<div id="root"></div>
<script type="module" src="' . $jsUrl . '"></script>
</body>
</html>';

        $this->response->withHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'nonce-" . $nonce . "'; style-src 'self' 'unsafe-inline'; img-src * data:; font-src 'self' data:; connect-src 'self';");
        $this->response->withHeader('X-Content-Type-Options', 'nosniff');
        $this->response->withHeader('Referrer-Policy', 'same-origin');
        $this->response->html($html);
    }

    /**
     * POST /modern/login – JSON-Login über die Kanboard-Authentifizierung.
     */
    public function login()
    {
        if ($this->userSession->isLogged()) {
            $this->json(['ok' => true]);
            return;
        }

        $input = $this->jsonInput();
        $csrf = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($input['csrf_token'] ?? ''));
        if (! $this->token->validateReusableCSRFToken($csrf)) {
            $this->json(['ok' => false, 'error' => 'Die Sitzung ist abgelaufen. Bitte Seite neu laden.'], 403);
            return;
        }

        $username = trim((string) ($input['username'] ?? ''));
        $password = (string) ($input['password'] ?? '');

        if ($username === '' || $password === '') {
            $this->json(['ok' => false, 'error' => 'Bitte Benutzername und Passwort eingeben.'], 422);
            return;
        }

        list($valid, $errors) = $this->authValidator->validateForm([
            'username' => $username,
            'password' => $password,
        ]);

        if (! $valid) {
            $message = 'Benutzername oder Passwort ist falsch.';
            if (! empty($errors['login'])) {
                $raw = is_array($errors['login']) ? implode(' ', $errors['login']) : (string) $errors['login'];
                if (stripos($raw, 'locked') !== false) {
                    $message = 'Das Konto ist vorübergehend gesperrt. Bitte später erneut versuchen.';
                }
            }
            $this->json(['ok' => false, 'error' => $message], 401);
            return;
        }

        $this->json(['ok' => true]);
    }

    /**
     * POST /modern/logout – beendet die Kanboard-Session.
     */
    public function logout()
    {
        $input = $this->jsonInput();
        $csrf = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($input['csrf_token'] ?? ''));
        if (! $this->token->validateReusableCSRFToken($csrf)) {
            $this->json(['ok' => false, 'error' => 'Ungültiges CSRF-Token.'], 403);
            return;
        }

        if (defined('DISABLE_LOGOUT') && DISABLE_LOGOUT) {
            $this->json(['ok' => false, 'error' => 'Logout ist deaktiviert.'], 403);
            return;
        }

        $this->sessionManager->close();
        $this->json(['ok' => true]);
    }

    /**
     * Daten für das Boot-Objekt der SPA.
     */
    protected function bootPayload(): array
    {
        $user = null;
        if ($this->userSession->isLogged()) {
            $sessionUser = $this->userSession->getAll();
            $user = [
                'id' => (int) ($sessionUser['id'] ?? 0),
                'username' => (string) ($sessionUser['username'] ?? ''),
                'name' => (string) (($sessionUser['name'] ?? '') !== '' ? $sessionUser['name'] : ($sessionUser['username'] ?? '')),
                'role' => (string) ($sessionUser['role'] ?? ''),
                'isAdmin' => $this->userSession->isAdmin(),
            ];
        }

        $base = rtrim($this->helper->url->dir(), '/');

        return [
            'user' => $user,
            'csrf' => $this->token->getReusableCSRFToken(),
            'appVersion' => defined('APP_VERSION') ? APP_VERSION : '',
            'appName' => 'KanBoard',
            'apiUrl' => $base . '/modern/api',
            'loginUrl' => $base . '/modern/login',
            'logoutUrl' => $base . '/modern/logout',
            'modernUrl' => $base . '/modern',
            'classicUrl' => $base . '/dashboard',
            'assetBase' => $base . '/plugins/ModernUI/Assets',
            'timezone' => defined('DEFAULT_TIMEZONE') ? DEFAULT_TIMEZONE : date_default_timezone_get(),
        ];
    }

    protected function jsonInput(): array
    {
        $raw = file_get_contents('php://input');
        if (! is_string($raw) || $raw === '') {
            return [];
        }
        $data = json_decode($raw, true);
        return is_array($data) ? $data : [];
    }

    protected function pluginVersion(): string
    {
        $js = __DIR__ . '/../Assets/app.js';
        $css = __DIR__ . '/../Assets/app.css';
        $mtime = 0;
        foreach ([$js, $css] as $file) {
            if (is_file($file)) {
                $mtime = max($mtime, (int) filemtime($file));
            }
        }
        return $mtime > 0 ? (string) $mtime : '1.0.0';
    }

    protected function json(array $payload, int $status = 200): void
    {
        $this->response->json($payload, $status);
    }
}
