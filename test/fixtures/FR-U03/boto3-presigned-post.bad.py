import boto3

s3 = boto3.client("s3")


def upload_form(key):
    return s3.generate_presigned_post(
        "uploads",
        key,
        Conditions=[{"Content-Type": "image/png"}],
        ExpiresIn=300,
    )
