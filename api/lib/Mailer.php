<?php
declare(strict_types=1);

final class Mailer
{
    public static function sendAuthEmail(array $config, array $params): array
    {
        $to = (string)$params['to'];
        $subject = (string)$params['subject'];
        $text = (string)$params['text'];
        $html = (string)($params['html'] ?? nl2br(htmlspecialchars($text, ENT_QUOTES, 'UTF-8')));
        $devToken = $params['devToken'] ?? null;
        $devLink = $params['devLink'] ?? null;

        $smtp = $config['smtp'];
        if (!empty($smtp['host']) && !empty($smtp['user']) && !empty($smtp['pass'])) {
            try {
                self::sendSmtp($smtp, $to, $subject, $text, $html);
                return ['delivered' => true];
            } catch (Throwable $err) {
                if (($config['appEnv'] ?? 'development') === 'production') {
                    throw $err;
                }
                error_log('[Stock. Go Mailer - SMTP Warning] ' . $err->getMessage() . '. Falling back to dev preview.');
            }
        }

        error_log("[Stock. Go Mailer - Dev Mode] To: $to | Subject: $subject");
        if ($devLink) {
            error_log("[Stock. Go Mailer - Dev Link] $devLink");
        }

        $out = ['delivered' => false];
        if (($config['appEnv'] ?? 'development') !== 'production') {
            if ($devToken !== null) {
                $out['devToken'] = $devToken;
            }
            if ($devLink !== null) {
                $out['devLink'] = $devLink;
            }
        }
        return $out;
    }

    private static function sendSmtp(array $smtp, string $to, string $subject, string $text, string $html): void
    {
        $host = (string)$smtp['host'];
        $port = (int)$smtp['port'];
        $secure = (bool)$smtp['secure'];
        $remote = ($secure ? 'ssl://' : 'tcp://') . $host . ':' . $port;

        $socket = @stream_socket_client($remote, $errno, $errstr, 4);
        if (!$socket) {
            throw new RuntimeException("SMTP connection failed: $errstr ($errno)");
        }
        stream_set_timeout($socket, 5);

        $read = static function () use ($socket): string {
            $resp = '';
            while (($line = fgets($socket, 515)) !== false) {
                $resp .= $line;
                if (isset($line[3]) && $line[3] === ' ') {
                    break;
                }
            }
            return $resp;
        };
        $cmd = static function (string $command, array $expectCodes) use ($socket, $read): string {
            fwrite($socket, $command . "\r\n");
            $resp = $read();
            $code = (int)substr($resp, 0, 3);
            if (!in_array($code, $expectCodes, true)) {
                throw new RuntimeException(trim($resp) ?: "SMTP command failed: $command");
            }
            return $resp;
        };

        try {
            $greet = $read();
            if ((int)substr($greet, 0, 3) !== 220) {
                throw new RuntimeException(trim($greet));
            }
            $cmd('EHLO localhost', [250]);
            if (!$secure && $port === 587) {
                $cmd('STARTTLS', [220]);
                if (!stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                    throw new RuntimeException('SMTP STARTTLS negotiation failed');
                }
                $cmd('EHLO localhost', [250]);
            }

            $cmd('AUTH LOGIN', [334]);
            $cmd(base64_encode((string)$smtp['user']), [334]);
            $cmd(base64_encode((string)$smtp['pass']), [235]);

            $fromAddress = (string)$smtp['from'];
            if (preg_match('/<([^>]+)>/', $fromAddress, $m)) {
                $fromEmail = $m[1];
            } else {
                $fromEmail = (string)$smtp['user'];
            }

            $cmd("MAIL FROM:<$fromEmail>", [250]);
            $cmd("RCPT TO:<$to>", [250, 251]);
            $cmd('DATA', [354]);

            $boundary = 'bnd_' . bin2hex(random_bytes(8));
            $headers = [
                "From: $fromAddress",
                "To: <$to>",
                "Subject: =?UTF-8?B?" . base64_encode($subject) . "?=",
                'MIME-Version: 1.0',
                "Content-Type: multipart/alternative; boundary=\"$boundary\"",
            ];

            $messageData = implode("\r\n", $headers) . "\r\n\r\n"
                . "--$boundary\r\n"
                . "Content-Type: text/plain; charset=UTF-8\r\n\r\n"
                . $text . "\r\n\r\n"
                . "--$boundary\r\n"
                . "Content-Type: text/html; charset=UTF-8\r\n\r\n"
                . $html . "\r\n\r\n"
                . "--$boundary--";

            $normalized = str_replace(["\r\n", "\r"], "\n", $messageData);
            $normalized = str_replace("\n", "\r\n", $normalized);
            $stuffed = str_replace("\r\n.", "\r\n..", $normalized);

            fwrite($socket, $stuffed . "\r\n.\r\n");
            $dataResp = $read();
            if ((int)substr($dataResp, 0, 3) !== 250) {
                throw new RuntimeException($dataResp !== '' ? trim($dataResp) : 'SMTP DATA timed out or closed without 250 reply');
            }
            fwrite($socket, "QUIT\r\n");
        } finally {
            fclose($socket);
        }
    }
}
