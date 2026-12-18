"""Settings. Do not set AWS_DEFAULT_ACL = 'public-read' here."""
import boto3

AWS_DEFAULT_ACL = None
s3 = boto3.client("s3")
# s3.put_object(Bucket="b", Key="k", Body=b"", ACL="public-read")


def save(key, body):
    s3.put_object(Bucket="uploads", Key=key, Body=body, ACL="private")


def site_bucket():
    s3.create_bucket(Bucket="public-site", ACL="public-read")
