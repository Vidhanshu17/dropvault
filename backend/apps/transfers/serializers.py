from django.conf import settings
from rest_framework import serializers

from apps.transfers.models import DownloadEvent, ShareLink

BLOCKED_EXTENSIONS = {".exe", ".bat", ".cmd", ".sh", ".msi", ".dll", ".scr"}


class InitiateUploadSerializer(serializers.Serializer):
    filename = serializers.CharField(max_length=255)
    size_bytes = serializers.IntegerField(min_value=1)
    mime_type = serializers.CharField(
        max_length=128,
        required=False,
        allow_blank=True,
        default="application/octet-stream",
    )
    expires_in = serializers.ChoiceField(choices=["1h", "24h", "7d"], default="24h")
    max_downloads = serializers.IntegerField(
        min_value=1,
        max_value=100,
        required=False,
        allow_null=True,
    )
    password = serializers.CharField(
        max_length=128,
        required=False,
        allow_blank=True,
        allow_null=True,
    )

    def validate_mime_type(self, value: str) -> str:
        return value.strip() or "application/octet-stream"

    def validate_size_bytes(self, value: int) -> int:
        if value > settings.MAX_UPLOAD_SIZE_BYTES:
            max_mb = settings.MAX_UPLOAD_SIZE_BYTES // (1024 * 1024)
            raise serializers.ValidationError(f"File exceeds the {max_mb} MB limit.")
        return value

    def validate_filename(self, value: str) -> str:
        lower = value.lower().strip()
        if any(lower.endswith(ext) for ext in BLOCKED_EXTENSIONS):
            raise serializers.ValidationError("Executable file types are not permitted.")
        return value


class ClaimDownloadSerializer(serializers.Serializer):
    password = serializers.CharField(required=False, allow_blank=True, allow_null=True)


class ShareMetadataSerializer(serializers.ModelSerializer):
    filename = serializers.CharField(source="asset.original_filename", read_only=True)
    size_bytes = serializers.IntegerField(source="asset.size_bytes", read_only=True)
    mime_type = serializers.CharField(source="asset.mime_type", read_only=True)
    password_required = serializers.SerializerMethodField()
    remaining_downloads = serializers.IntegerField(read_only=True)

    class Meta:
        model = ShareLink
        fields = [
            "token",
            "filename",
            "size_bytes",
            "mime_type",
            "password_required",
            "max_downloads",
            "download_count",
            "remaining_downloads",
            "expires_at",
            "is_revoked",
        ]

    def get_password_required(self, obj: ShareLink) -> bool:
        return bool(obj.password_hash)


class DownloadEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = DownloadEvent
        fields = ["id", "ip_hash", "user_agent", "downloaded_at"]