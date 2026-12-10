import hashlib
import hmac
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone

from apps.transfers.models import DownloadEvent, FileAsset, ShareLink
from apps.transfers.services import storage

EXPIRY_MAP = {
    "1h": timedelta(hours=1),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
}


class ShareError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def hash_secret(raw_value: str) -> str:
    return hashlib.sha256(f"{settings.IP_HASH_SALT}:{raw_value}".encode()).hexdigest()


def initiate_transfer(
    *,
    filename: str,
    size_bytes: int,
    mime_type: str,
    expires_in: str,
    max_downloads: int | None = None,
    password: str | None = None,
) -> dict:
    clean_name = storage.sanitize_filename(filename)
    share_token = secrets.token_urlsafe(12)
    manage_token = secrets.token_urlsafe(24)

    with transaction.atomic():
        asset = FileAsset.objects.create(
            object_key=f"uploads/{secrets.token_hex(8)}/{clean_name}",
            original_filename=clean_name,
            mime_type=mime_type,
            size_bytes=size_bytes,
            status=FileAsset.Status.PENDING,
        )
        share = ShareLink.objects.create(
            asset=asset,
            token=share_token,
            manage_token_hash=hash_secret(manage_token),
            password_hash=make_password(password) if password else "",
            max_downloads=max_downloads,
            expires_at=timezone.now() + EXPIRY_MAP[expires_in],
        )

    upload_url = storage.generate_presigned_upload_url(asset.object_key, asset.mime_type)
    return {
        "asset_id": str(asset.id),
        "upload_url": upload_url,
        "upload_headers": {"Content-Type": asset.mime_type},
        "share_token": share.token,
        "manage_token": manage_token,
        "expires_at": share.expires_at,
    }


def complete_transfer(asset_id: str) -> ShareLink:
    asset = FileAsset.objects.select_related("share_link").filter(id=asset_id).first()
    if not asset:
        raise ShareError("Upload session not found.", status_code=404)
    if asset.status == FileAsset.Status.READY:
        return asset.share_link
    if asset.status != FileAsset.Status.PENDING:
        raise ShareError("Upload session is no longer active.", status_code=410)

    obj_meta = storage.verify_object_uploaded(asset.object_key)
    if not obj_meta:
        raise ShareError(
            "File not found in storage. Complete the direct upload first.",
            status_code=400,
        )

    if obj_meta["content_length"] > settings.MAX_UPLOAD_SIZE_BYTES:
        storage.delete_objects([asset.object_key])
        asset.status = FileAsset.Status.DELETED
        asset.save(update_fields=["status"])
        raise ShareError(
            "Uploaded file exceeded the maximum allowed size policy.",
            status_code=413,
        )

    asset.size_bytes = obj_meta["content_length"]
    asset.status = FileAsset.Status.READY
    asset.save(update_fields=["size_bytes", "status"])
    return asset.share_link


def claim_download(
    *,
    token: str,
    password: str | None,
    client_ip: str,
    user_agent: str,
) -> dict:
    share = ShareLink.objects.select_related("asset").filter(token=token).first()
    if not share or share.asset.status != FileAsset.Status.READY:
        raise ShareError("This link does not exist or is not ready.", status_code=404)

    if share.is_revoked or share.is_expired or share.is_exhausted:
        raise ShareError(
            "This file link has expired or reached its download limit.",
            status_code=410,
        )

    if share.password_hash:
        if not password or not check_password(password, share.password_hash):
            raise ShareError("Invalid passphrase.", status_code=403)

    # Atomic SQL UPDATE prevents two concurrent requests from bypassing max_downloads
    updated = ShareLink.objects.filter(
        Q(max_downloads__isnull=True) | Q(download_count__lt=F("max_downloads")),
        id=share.id,
        is_revoked=False,
        expires_at__gt=timezone.now(),
    ).update(download_count=F("download_count") + 1)

    if updated == 0:
        raise ShareError(
            "This file link has expired or reached its download limit.",
            status_code=410,
        )

    DownloadEvent.objects.create(
        share_link=share,
        ip_hash=hash_secret(client_ip),
        user_agent=(user_agent or "")[:255],
    )

    share.refresh_from_db()
    download_url = storage.generate_presigned_download_url(
        share.asset.object_key,
        share.asset.original_filename,
    )
    return {
        "download_url": download_url,
        "remaining_downloads": share.remaining_downloads,
        "expires_in_seconds": settings.PRESIGNED_URL_EXPIRY_SECONDS,
    }


def verify_manage_token(share: ShareLink, raw_manage_token: str) -> None:
    if not raw_manage_token:
        raise ShareError("Missing X-Manage-Token header.", status_code=401)
    expected = share.manage_token_hash
    actual = hash_secret(raw_manage_token)
    if not hmac.compare_digest(expected, actual):
        raise ShareError("Invalid management token.", status_code=403)


def revoke_share(token: str, raw_manage_token: str) -> None:
    share = ShareLink.objects.select_related("asset").filter(token=token).first()
    if not share:
        raise ShareError("Share link not found.", status_code=404)
    verify_manage_token(share, raw_manage_token)

    storage.delete_objects([share.asset.object_key])
    with transaction.atomic():
        share.is_revoked = True
        share.save(update_fields=["is_revoked"])
        share.asset.status = FileAsset.Status.DELETED
        share.asset.save(update_fields=["status"])