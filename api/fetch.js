// api/fetch.js
const MAX_BYTES = 2 * 1024 * 1024; // 2MB上限
const TIMEOUT_MS = 10000;          // 10秒タイムアウト

function isPrivateHostname(hostname) {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".local")) {
    return true;
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [, a, b] = ipv4.map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rawUrl = (req.query.url || "").toString().trim();
  if (!rawUrl) {
    return res.status(400).json({ error: "URLを指定してください。" });
  }

  let target;
  try {
    target = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`);
  } catch {
    return res.status(400).json({ error: "有効なURLではありません。" });
  }

  if (!["http:", "https:"].includes(target.protocol)) {
    return res.status(400).json({ error: "http / https のURLのみ対応しています。" });
  }
  if (isPrivateHostname(target.hostname)) {
    return res.status(400).json({ error: "ローカル・内部ネットワークのURLは取得できません。" });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(target.toString(), {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; ViewSourceClone/1.0; +https://vercel.app)",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ja,en;q=0.8"
      }
    });

    const contentType = response.headers.get("content-type") || "";
    const text = await response.text();
    const html = text.length > MAX_BYTES ? text.slice(0, MAX_BYTES) : text;

    const securityHeaders = {
      "content-security-policy": response.headers.get("content-security-policy") || null,
      "strict-transport-security": response.headers.get("strict-transport-security") || null,
      "x-frame-options": response.headers.get("x-frame-options") || null,
      "x-content-type-options": response.headers.get("x-content-type-options") || null,
      "referrer-policy": response.headers.get("referrer-policy") || null,
      "permissions-policy": response.headers.get("permissions-policy") || null
    };

    return res.status(200).json({
      url: response.url || target.toString(),
      status: response.status,
      contentType,
      truncated: text.length > MAX_BYTES,
      byteLength: text.length,
      securityHeaders,
      html
    });
  } catch (err) {
    const message = err.name === "AbortError"
      ? "取得がタイムアウトしました（10秒）。"
      : `取得に失敗しました: ${err.message}`;
    return res.status(502).json({ error: message });
  } finally {
    clearTimeout(timer);
  }
}
