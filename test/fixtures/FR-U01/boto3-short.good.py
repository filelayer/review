import boto3
from django.conf import settings

s3 = boto3.client("s3")
TEN_MINUTES = 10 * 60


def download(key):
    """Example in a docstring is not code:
    s3.generate_presigned_url('get_object', ExpiresIn=604800)
    """
    a = s3.generate_presigned_url("get_object", Params={"Bucket": "b", "Key": key}, ExpiresIn=TEN_MINUTES)
    b = s3.generate_presigned_url(ClientMethod="get_object", Params={"Bucket": "b", "Key": key})  # default is 3600
    c = s3.generate_presigned_url("get_object", Params={"Bucket": "b", "Key": key}, ExpiresIn=settings.LINK_TTL)
    # s3.generate_presigned_url("get_object", ExpiresIn=86400 * 30)
    d = s3.generate_presigned_url("put_object", Params={"Bucket": "b", "Key": key, "ContentLength": 10}, ExpiresIn=86400)
    return a, b, c, d
