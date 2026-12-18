# settings.py
STORAGES = {
    "default": {"BACKEND": "storages.backends.s3.S3Storage"},
}
AWS_STORAGE_BUCKET_NAME = "uploads"
AWS_DEFAULT_ACL = "public-read"
AWS_QUERYSTRING_AUTH = False
