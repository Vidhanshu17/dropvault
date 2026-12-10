import uuid

from django.db import models
from django.utils import timezone


class FileAsset(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "Pending Upload"
        READY = "READY", "Ready"
        DELETED = "DELETED", "Deleted"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    object_key = models.CharField(max_length=512, unique=True)
    original_filename = models.CharField(max_length=255)
    mime_type = models.CharField(max_length=128)
    size_bytes = models.BigIntegerField()
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [
            models.Index(
                fields=["status", "created_at"],
                name="idx_asset_status_created",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.original_filename} ({self.status})"


class ShareLink(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    asset = models.OneToOneField(
        FileAsset,
        on_delete=models.CASCADE,
        related_name="share_link",
    )
    token = models.CharField(max_length=64, unique=True, db_index=True)
    manage_token_hash = models.CharField(max_length=64)
    password_hash = models.CharField(max_length=255, blank=True, default="")
    max_downloads = models.PositiveIntegerField(null=True, blank=True)
    download_count = models.PositiveIntegerField(default=0)
    expires_at = models.DateTimeField()
    is_revoked = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def is_expired(self) -> bool:
        return timezone.now() >= self.expires_at

    @property
    def is_exhausted(self) -> bool:
        return (
            self.max_downloads is not None
            and self.download_count >= self.max_downloads
        )

    @property
    def is_available(self) -> bool:
        return (
            self.asset.status == FileAsset.Status.READY
            and not self.is_revoked
            and not self.is_expired
            and not self.is_exhausted
        )

    @property
    def remaining_downloads(self) -> int | None:
        if self.max_downloads is None:
            return None
        return max(0, self.max_downloads - self.download_count)

    def __str__(self) -> str:
        return f"{self.token} -> {self.asset.original_filename}"


class DownloadEvent(models.Model):
    share_link = models.ForeignKey(
        ShareLink,
        on_delete=models.CASCADE,
        related_name="events",
    )
    ip_hash = models.CharField(max_length=64)
    user_agent = models.CharField(max_length=255, blank=True, default="")
    downloaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-downloaded_at"]

    def __str__(self) -> str:
        return f"Download {self.share_link.token} at {self.downloaded_at:%Y-%m-%d %H:%M}"