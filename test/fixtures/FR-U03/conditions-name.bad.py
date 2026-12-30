import boto3

s3 = boto3.client("s3")


def upload_form(key):
    conditions = [{"Content-Type": "image/png"}]
    return s3.generate_presigned_post(Bucket="uploads", Key=key, Conditions=conditions, ExpiresIn=300)
