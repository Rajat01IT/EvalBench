import base64
import hashlib
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core.config import get_settings

_HKDF_SALT = b"llm-benchmarking-platform-credential-salt-v1"
_HKDF_INFO = b"provider-api-keys"


def _fernet_hkdf() -> Fernet:
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=_HKDF_SALT,
        info=_HKDF_INFO,
    )
    key = hkdf.derive(get_settings().secret_key.encode("utf-8"))
    return Fernet(base64.urlsafe_b64encode(key))


def _fernet_legacy() -> Fernet:
    digest = hashlib.sha256(get_settings().secret_key.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Secret value must not be empty.")
    return _fernet_hkdf().encrypt(cleaned.encode("utf-8")).decode("utf-8")


def decrypt_secret(value: str) -> str:
    token = value.encode("utf-8")
    try:
        return _fernet_hkdf().decrypt(token).decode("utf-8")
    except InvalidToken:
        # Backward compatibility for secrets encrypted before HKDF upgrade
        return _fernet_legacy().decrypt(token).decode("utf-8")
