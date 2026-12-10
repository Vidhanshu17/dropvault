import os
import time
import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

s3 = boto3.client(
    "s3",
    endpoint_url=os.environ["S3_ENDPOINT_URL"],
    aws_access_key_id=os.environ["S3_ACCESS_KEY_ID"],
    aws_secret_access_key=os.environ["S3_SECRET_ACCESS_KEY"],
    region_name=os.environ.get("S3_REGION_NAME", "us-east-1"),
    config=Config(
        signature_version="s3v4",
        s3={"addressing_style": "path"},
        request_checksum_calculation="when_required",
        response_checksum_validation="when_required",
    ),
)

bucket = os.environ["S3_BUCKET_NAME"]

for attempt in range(5):
    try:
        try:
            s3.head_bucket(Bucket=bucket)
            print(f"Bucket '{bucket}' already exists.")
        except ClientError:
            try:
                s3.create_bucket(Bucket=bucket)
                print(f"Created bucket '{bucket}'.")
            except ClientError as exc:
                code = exc.response.get("Error", {}).get("Code")
                if code not in ("BucketAlreadyOwnedByYou", "BucketAlreadyExists"):
                    raise
        break
    except Exception as exc:
        if attempt == 4:
            raise
        print(f"Waiting for object storage ({exc})...")
        time.sleep(2)