from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db.models import F, Q
from django.utils import timezone

from apps.transfers.models import FileAsset
from apps.transfers.services import storage


class Command(BaseCommand):
    help = "Purge abandoned PENDING uploads and expired/exhausted files from object storage."

    def handle(self, *args, **options):
        now = timezone.now()
        stale_cutoff = now - timedelta(hours=1)

        stale_rows = list(
            FileAsset.objects.filter(
                Q(status=FileAsset.Status.PENDING, created_at__lt=stale_cutoff)
                | Q(status=FileAsset.Status.READY, share_link__expires_at__lte=now)
                | Q(status=FileAsset.Status.READY, share_link__is_revoked=True)
                | Q(
                    status=FileAsset.Status.READY,
                    share_link__max_downloads__isnull=False,
                    share_link__download_count__gte=F("share_link__max_downloads"),
                )
            )
            .distinct()
            .values_list("id", "object_key")
        )

        if not stale_rows:
            self.stdout.write("No expired objects to purge.")
            return

        asset_ids = [row[0] for row in stale_rows]
        object_keys = [row[1] for row in stale_rows]

        deleted = storage.delete_objects(object_keys)
        FileAsset.objects.filter(id__in=asset_ids).update(
            status=FileAsset.Status.DELETED
        )
        self.stdout.write(
            self.style.SUCCESS(f"Purged {deleted} object(s) from storage.")
        )