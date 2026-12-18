from datetime import timedelta
import boto3

s3 = boto3.client("s3")


def share_link(key):
    return s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": "uploads", "Key": key},
        ExpiresIn=int(timedelta(days=7).total_seconds()),
    )
