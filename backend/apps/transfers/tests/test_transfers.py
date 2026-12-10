from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.core.management import call_command
from django.db import connections
from django.utils import timezone
from rest_framework.test import APIClient

from apps.transfers.models import FileAsset, ShareLink


@pytest.fixture(autouse=True)
def clear_throttle_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def api_client():
    return APIClient()


@pytest.mark.django_db
@patch("apps.transfers.services.storage.generate_presigned_upload_url", return_value="https://mock-s3/put")
@patch(
    "apps.transfers.services.storage.verify_object_uploaded",
    return_value={"content_length": 1024, "content_type": "application/pdf"},
)
@patch("apps.transfers.services.storage.generate_presigned_download_url", return_value="https://mock-s3/get")
def test_full_upload_password_and_burn_flow(mock_get, mock_head, mock_put, api_client):
    init_resp = api_client.post(
        "/api/v1/uploads/initiate/",
        {
            "filename": "report.pdf",
            "size_bytes": 1024,
            "mime_type": "application/pdf",
            "expires_in": "1h",
            "max_downloads": 1,
            "password": "secret-pass",
        },
        format="json",
    )
    assert init_resp.status_code == 201
    asset_id = init_resp.data["asset_id"]
    token = init_resp.data["share_token"]

    comp_resp = api_client.post(f"/api/v1/uploads/{asset_id}/complete/")
    assert comp_resp.status_code == 200
    assert comp_resp.data["password_required"] is True

    # Wrong password -> 403
    bad_pw = api_client.post(
        f"/api/v1/shares/{token}/download/",
        {"password": "wrong"},
        format="json",
    )
    assert bad_pw.status_code == 403

    # Correct password -> 200 and consumes the single slot
    ok_dl = api_client.post(
        f"/api/v1/shares/{token}/download/",
        {"password": "secret-pass"},
        format="json",
    )
    assert ok_dl.status_code == 200
    assert ok_dl.data["remaining_downloads"] == 0

    # Second attempt -> 410 Gone
    burned = api_client.post(
        f"/api/v1/shares/{token}/download/",
        {"password": "secret-pass"},
        format="json",
    )
    assert burned.status_code == 410


@pytest.mark.django_db
@patch("apps.transfers.services.storage.generate_presigned_upload_url", return_value="https://mock-s3/put")
@patch("apps.transfers.services.storage.delete_objects", return_value=1)
def test_validation_and_oversized_storage_rejection(mock_del, mock_put, api_client, settings):
    # Blocked executable extension -> 400
    exe_resp = api_client.post(
        "/api/v1/uploads/initiate/",
        {"filename": "malware.exe", "size_bytes": 500, "mime_type": "application/octet-stream"},
        format="json",
    )
    assert exe_resp.status_code == 400

    # Client lies about size during initiate, then uploads oversized file -> 413 + delete
    settings.MAX_UPLOAD_SIZE_BYTES = 1024
    init_resp = api_client.post(
        "/api/v1/uploads/initiate/",
        {"filename": "oversized.bin", "size_bytes": 500, "mime_type": "application/octet-stream"},
        format="json",
    )
    assert init_resp.status_code == 201
    asset_id = init_resp.data["asset_id"]

    with patch(
        "apps.transfers.services.storage.verify_object_uploaded",
        return_value={"content_length": 5000, "content_type": "application/octet-stream"},
    ):
        comp_resp = api_client.post(f"/api/v1/uploads/{asset_id}/complete/")

    assert comp_resp.status_code == 413
    mock_del.assert_called_once()
    assert FileAsset.objects.get(id=asset_id).status == FileAsset.Status.DELETED


@pytest.mark.django_db
@patch("apps.transfers.services.storage.generate_presigned_upload_url", return_value="https://mock-s3/put")
@patch(
    "apps.transfers.services.storage.verify_object_uploaded",
    return_value={"content_length": 256, "content_type": "text/plain"},
)
@patch("apps.transfers.services.storage.delete_objects", return_value=1)
def test_manage_token_audit_and_manual_revoke(mock_del, mock_head, mock_put, api_client):
    init_resp = api_client.post(
        "/api/v1/uploads/initiate/",
        {"filename": "notes.txt", "size_bytes": 256, "mime_type": "text/plain"},
        format="json",
    )
    token = init_resp.data["share_token"]
    manage_token = init_resp.data["manage_token"]
    api_client.post(f"/api/v1/uploads/{init_resp.data['asset_id']}/complete/")

    # Missing or bad manage token
    assert api_client.get(f"/api/v1/shares/{token}/audit/").status_code == 401
    assert (
        api_client.get(
            f"/api/v1/shares/{token}/audit/",
            HTTP_X_MANAGE_TOKEN="wrong-token",
        ).status_code
        == 403
    )

    # Valid manage token gets audit payload
    audit_resp = api_client.get(
        f"/api/v1/shares/{token}/audit/",
        HTTP_X_MANAGE_TOKEN=manage_token,
    )
    assert audit_resp.status_code == 200
    assert audit_resp.data["is_available"] is True

    # Revoke deletes storage object and returns 410 on subsequent GET
    del_resp = api_client.delete(
        f"/api/v1/shares/{token}/",
        HTTP_X_MANAGE_TOKEN=manage_token,
    )
    assert del_resp.status_code == 200
    mock_del.assert_called_once()
    assert api_client.get(f"/api/v1/shares/{token}/").status_code == 410


@pytest.mark.django_db
def test_share_metadata_executes_single_query(api_client, django_assert_num_queries):
    asset = FileAsset.objects.create(
        object_key="uploads/test/fast.pdf",
        original_filename="fast.pdf",
        mime_type="application/pdf",
        size_bytes=2048,
        status=FileAsset.Status.READY,
    )
    share = ShareLink.objects.create(
        asset=asset,
        token="single-query-token",
        manage_token_hash="hash",
        max_downloads=5,
        expires_at=timezone.now() + timedelta(hours=2),
    )

    with django_assert_num_queries(1):
        resp = api_client.get(f"/api/v1/shares/{share.token}/")

    assert resp.status_code == 200
    assert resp.data["filename"] == "fast.pdf"


@pytest.mark.django_db
@patch("apps.transfers.services.storage.delete_objects", return_value=2)
def test_purge_expired_command_sweeps_stale_and_keeps_active(mock_del):
    now = timezone.now()

    # 1. Abandoned PENDING upload (> 1 hour old) -> should be purged
    abandoned = FileAsset.objects.create(
        object_key="uploads/old/abandoned.txt",
        original_filename="abandoned.txt",
        mime_type="text/plain",
        size_bytes=10,
        status=FileAsset.Status.PENDING,
    )
    FileAsset.objects.filter(id=abandoned.id).update(created_at=now - timedelta(hours=2))

    # 2. Expired READY file -> should be purged
    expired_asset = FileAsset.objects.create(
        object_key="uploads/old/expired.txt",
        original_filename="expired.txt",
        mime_type="text/plain",
        size_bytes=20,
        status=FileAsset.Status.READY,
    )
    ShareLink.objects.create(
        asset=expired_asset,
        token="expired-tok",
        manage_token_hash="h",
        expires_at=now - timedelta(minutes=5),
    )

    # 3. Active READY file -> must NOT be purged
    active_asset = FileAsset.objects.create(
        object_key="uploads/live/active.txt",
        original_filename="active.txt",
        mime_type="text/plain",
        size_bytes=30,
        status=FileAsset.Status.READY,
    )
    ShareLink.objects.create(
        asset=active_asset,
        token="active-tok",
        manage_token_hash="h",
        expires_at=now + timedelta(hours=5),
    )

    call_command("purge_expired")

    deleted_keys = set(mock_del.call_args[0][0])
    assert deleted_keys == {"uploads/old/abandoned.txt", "uploads/old/expired.txt"}
    abandoned.refresh_from_db()
    expired_asset.refresh_from_db()
    active_asset.refresh_from_db()
    assert abandoned.status == FileAsset.Status.DELETED
    assert expired_asset.status == FileAsset.Status.DELETED
    assert active_asset.status == FileAsset.Status.READY


@pytest.mark.django_db(transaction=True)
@patch("apps.transfers.services.storage.generate_presigned_download_url", return_value="https://mock-s3/get")
def test_concurrent_single_download_prevents_race_condition(mock_get):
    """Fires 10 simultaneous download claims against max_downloads=1; exactly 1 must win."""
    asset = FileAsset.objects.create(
        object_key="uploads/test/race.txt",
        original_filename="race.txt",
        mime_type="text/plain",
        size_bytes=128,
        status=FileAsset.Status.READY,
    )
    share = ShareLink.objects.create(
        asset=asset,
        token="race-token-123",
        manage_token_hash="hash",
        max_downloads=1,
        expires_at=timezone.now() + timedelta(hours=1),
    )

    def attempt_download(_idx):
        client = APIClient()
        try:
            resp = client.post(f"/api/v1/shares/{share.token}/download/", {}, format="json")
            return resp.status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=10) as pool:
        statuses = list(pool.map(attempt_download, range(10)))

    assert statuses.count(200) == 1
    assert statuses.count(410) == 9