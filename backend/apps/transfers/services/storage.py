import re
from urllib.parse import quote

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from django.conf import settings


def _build_client(endpoint_url: str):
    s3_config = {"addressing_style": "path"} if settings.S3_USE_PATH_STYLE else {}
    return boto3.client(
        "s3",
        endpoint_url=endpoint_url,
        aws_access_key_id=settings.S3_ACCESS_KEY_ID,
        aws_secret_access_key=settings.S3_SECRET_ACCESS_KEY,
        region_name=settings.S3_REGION_NAME,
        config=Config(
            signature_version="s3v4",
            s3=s3_config,
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        ),
    )


def _internal_client():
    return _build_client(settings.S3_ENDPOINT_URL)


def _signing_client():
    return _build_client(settings.S3_PUBLIC_ENDPOINT_URL)


def sanitize_filename(filename: str) -> str:
    cleaned = re.sub(r'[\r\n"\\/]+', "_", filename).strip()
    return cleaned[:200] or "download"


def generate_presigned_upload_url(object_key: str, mime_type: str) -> str:
    """Generates a short-lived SigV4 PUT URL locked to the declared Content-Type."""
    client = _signing_client()
    return client.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": settings.S3_BUCKET_NAME,
            "Key": object_key,
            "ContentType": mime_type,
        },
        ExpiresIn=settings.PRESIGNED_URL_EXPIRY_SECONDS,
    )


def generate_presigned_download_url(object_key: str, original_filename: str) -> str:
    """Generates a short-lived SigV4 GET URL forcing attachment download (XSS guard)."""
    client = _signing_client()
    safe_name = sanitize_filename(original_filename)
    encoded_name = quote(safe_name)
    disposition = f"attachment; filename=\"{safe_name}\"; filename*=UTF-8''{encoded_name}"

    return client.generate_presigned_url(
        ClientMethod="get_object",
        Params={
            "Bucket": settings.S3_BUCKET_NAME,
            "Key": object_key,
            "ResponseContentDisposition": disposition,
        },
        ExpiresIn=settings.PRESIGNED_URL_EXPIRY_SECONDS,
    )


def verify_object_uploaded(object_key: str) -> dict | None:
    """Calls HEAD on object storage to confirm the file exists and read its real byte size."""
    client = _internal_client()
    try:
        resp = client.head_object(Bucket=settings.S3_BUCKET_NAME, Key=object_key)
        return {
            "content_length": resp["ContentLength"],
            "content_type": resp.get("ContentType", "application/octet-stream"),
        }
    except ClientError:
        return None


def delete_objects(object_keys: list[str]) -> int:
    """Batch-deletes up to 1,000 objects per S3 API call."""
    if not object_keys:
        return 0
    client = _internal_client()
    deleted_total = 0
    for i in range(0, len(object_keys), 1000):
        chunk = [{"Key": k} for k in object_keys[i : i + 1000]]
        resp = client.delete_objects(
            Bucket=settings.S3_BUCKET_NAME,
            Delete={"Objects": chunk, "Quiet": True},
        )
        deleted_total += len(chunk) - len(resp.get("Errors", []))
    return deleted_total