import boto3

s3 = boto3.client("s3")


def upload_url(key, content_type):
    return s3.generate_presigned_url(
        ClientMethod="put_object",
        Params={"Bucket": "uploads", "Key": key, "ContentType": content_type},
        ExpiresIn=300,
    )
