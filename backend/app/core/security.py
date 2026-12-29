import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import socket
import time
from typing import Any
from urllib.parse import urlparse, urlunparse

from app.core.config import get_settings

_SECRET_QUERY_RE = re.compile(
    r"([?&](?:key|api_key|apikey|token|access_token|secret|auth)=)[^&\s'\"]+",
    re.IGNORECASE,
)
_KNOWN_KEY_RE = re.compile(
    r"\b(?:sk-[A-Za-z0-9_\-]{12,}|AIza[0-9A-Za-z_\-]{12,}|gsk_[A-Za-z0-9_\-]{12,}|Bearer\s+[A-Za-z0-9._\-]{12,})",
    re.IGNORECASE,
)
_AUTH_HEADER_RE = re.compile(
    r"((?:authorization|x-api-key|x-goog-api-key)\s*[:=]\s*['\"]?)[^'\",\s}]+",
    re.IGNORECASE,
)

# Cloud metadata endpoints are ALWAYS blocked, even when private URLs are allowed for local dev (e.g. Ollama).
_ALWAYS_BLOCKED_HOSTS = {
    "metadata.google.internal",
    "metadata.goog",
    "169.254.169.254",
    "100.100.100.200",
    "fd00:ec2::254",
}
_LOCAL_HOSTS = {"localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback"}


def sanitize_error(exc_or_message: BaseException | str, extra_secrets: list[str] | None = None, max_length: int = 500) -> str:
    """Redact API keys, tokens, and secret query parameters from error text."""
    text = str(exc_or_message)
    if extra_secrets:
        for secret in extra_secrets:
            if secret and len(secret) >= 4:
                text = text.replace(secret, "[REDACTED]")
    text = _SECRET_QUERY_RE.sub(r"\1[REDACTED]", text)
    text = _AUTH_HEADER_RE.sub(r"\1[REDACTED]", text)
    text = _KNOWN_KEY_RE.sub("[REDACTED]", text)
    # Strip any remaining raw URL query string from httpx error lines as defense-in-depth
    text = re.sub(r"(https?://[^\s'\"]+)\?[^\s'\"]+", r"\1?[REDACTED]", text)
    text = text.replace("\r", " ").replace("\n", " ").strip()
    if len(text) > max_length:
        text = text[: max_length - 3] + "..."
    return text or "Unexpected error"


def _is_blocked_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address, *, allow_private: bool) -> bool:
    if ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_unspecified:
        return True
    if str(ip_obj) in _ALWAYS_BLOCKED_HOSTS:
        return True
    if not allow_private and (ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_reserved):
        return True
    return False


def validate_outbound_url(
    url: str,
    *,
    allow_private: bool | None = None,
    require_https_in_prod: bool = True,
    resolve_dns: bool = True,
) -> str:
    """Validate an outbound HTTP(S) URL against SSRF, private IPs, and metadata endpoints."""
    settings = get_settings()
    if allow_private is None:
        allow_private = settings.allow_private_provider_urls

    raw = (url or "").strip()
    if not raw:
        raise ValueError("URL must not be empty.")
    parsed = urlparse(raw)
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        raise ValueError("Only http and https URLs are allowed.")
    if require_https_in_prod and settings.is_production and scheme != "https":
        raise ValueError("HTTPS is required for outbound URLs in production.")
    if parsed.username or parsed.password:
        raise ValueError("URLs containing embedded credentials are not allowed.")
    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise ValueError("URL must include a valid hostname.")
    if hostname in _ALWAYS_BLOCKED_HOSTS:
        raise ValueError("Access to cloud metadata hosts is blocked.")
    if not allow_private and hostname in _LOCAL_HOSTS:
        raise ValueError("Access to localhost URLs is blocked.")

    # Check literal IP addresses first
    ip_literal: ipaddress.IPv4Address | ipaddress.IPv6Address | None = None
    try:
        ip_literal = ipaddress.ip_address(hostname)
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        if _is_blocked_ip(ip_literal, allow_private=allow_private):
            raise ValueError("Target IP address is blocked by SSRF policy.")
    elif resolve_dns:
        port = parsed.port or (443 if scheme == "https" else 80)
        try:
            infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise ValueError(f"Could not resolve hostname '{hostname}'.") from exc
        if not infos:
            raise ValueError(f"Hostname '{hostname}' did not resolve to any address.")
        for info in infos:
            addr_str = info[4][0]
            try:
                resolved_ip = ipaddress.ip_address(addr_str)
            except ValueError:
                continue
            if _is_blocked_ip(resolved_ip, allow_private=allow_private):
                raise ValueError("Hostname resolves to a blocked IP address.")

    # Rebuild normalized URL without fragment or query
    normalized = urlunparse((scheme, parsed.netloc, parsed.path.rstrip("/"), "", "", ""))
    return normalized


def hash_password(password: str) -> str:
    """Hash a password using stdlib scrypt with a per-user random salt."""
    if not password or len(password) < 8:
        raise ValueError("Password must be at least 8 characters.")
    salt = os.urandom(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt$16384$8$1${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, n_s, r_s, p_s, salt_b64, digest_b64 = stored_hash.split("$")
        if algo != "scrypt":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=int(n_s),
            r=int(r_s),
            p=int(p_s),
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(user_id: str, email: str, expires_minutes: int | None = None) -> str:
    settings = get_settings()
    ttl = expires_minutes if expires_minutes is not None else settings.jwt_expire_minutes
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user_id,
        "email": email,
        "iss": "llm-benchmarking-platform",
        "iat": now,
        "exp": now + ttl * 60,
    }
    signing_input = f"{_b64url_encode(json.dumps(header, separators=(',', ':')).encode())}.{_b64url_encode(json.dumps(payload, separators=(',', ':')).encode())}"
    sig = hmac.new(settings.secret_key.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256).digest()
    return f"{signing_input}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid token format.")
    header_b64, payload_b64, sig_b64 = parts
    signing_input = f"{header_b64}.{payload_b64}"
    expected_sig = hmac.new(
        settings.secret_key.encode("utf-8"),
        signing_input.encode("ascii"),
        hashlib.sha256,
    ).digest()
    actual_sig = _b64url_decode(sig_b64)
    if not hmac.compare_digest(expected_sig, actual_sig):
        raise ValueError("Invalid token signature.")
    header = json.loads(_b64url_decode(header_b64))
    if header.get("alg") != "HS256":
        raise ValueError("Unsupported token algorithm.")
    payload = json.loads(_b64url_decode(payload_b64))
    if int(payload.get("exp", 0)) < int(time.time()):
        raise ValueError("Token has expired.")
    if payload.get("iss") != "llm-benchmarking-platform":
        raise ValueError("Invalid token issuer.")
    if not payload.get("sub"):
        raise ValueError("Invalid token subject.")
    return payload


def generate_api_token() -> tuple[str, str, str]:
    raw = "llmb_" + _b64url_encode(os.urandom(32))
    prefix = raw[:12]
    token_hash = hash_api_token(raw)
    return raw, prefix, token_hash


def hash_api_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def sign_webhook_payload(secret: str, payload_bytes: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()
