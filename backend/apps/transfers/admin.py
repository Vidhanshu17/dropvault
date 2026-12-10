from django.contrib import admin

from apps.transfers.models import DownloadEvent, FileAsset, ShareLink


@admin.register(FileAsset)
class FileAssetAdmin(admin.ModelAdmin):
    list_display = ("original_filename", "status", "size_bytes", "mime_type", "created_at")
    list_filter = ("status", "created_at")
    search_fields = ("original_filename", "object_key")
    readonly_fields = ("id", "created_at")


@admin.register(ShareLink)
class ShareLinkAdmin(admin.ModelAdmin):
    list_display = (
        "token",
        "asset",
        "download_count",
        "max_downloads",
        "expires_at",
        "is_revoked",
    )
    list_filter = ("is_revoked", "expires_at")
    search_fields = ("token", "asset__original_filename")
    readonly_fields = ("id", "created_at")


@admin.register(DownloadEvent)
class DownloadEventAdmin(admin.ModelAdmin):
    list_display = ("share_link", "ip_hash", "downloaded_at")
    list_filter = ("downloaded_at",)
    readonly_fields = ("downloaded_at",)