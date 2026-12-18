import boto3

s3 = boto3.client("s3")
MAX = 10 * 1024 * 1024


def upload_form(key):
    return s3.generate_presigned_post("uploads", key, Conditions=[["content-length-range", 1, MAX]], ExpiresIn=300)


def upload_url(key, size):
    return s3.generate_presigned_url("put_object", Params={"Bucket": "uploads", "Key": key, "ContentLength": size}, ExpiresIn=300)


def upload_url_built_elsewhere(key, params):
    return s3.generate_presigned_url("put_object", Params=params, ExpiresIn=300)
