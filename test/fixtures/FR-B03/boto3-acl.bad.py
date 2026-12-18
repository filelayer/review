import boto3

s3 = boto3.client("s3")


def save_avatar(user_id, fileobj):
    s3.upload_fileobj(fileobj, "uploads", f"avatars/{user_id}.png", ExtraArgs={"ACL": "public-read", "ContentType": "image/png"})
