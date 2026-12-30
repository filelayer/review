# The default storage is the project's own class, and it sets its own ACL: AWS_DEFAULT_ACL is not
# what it writes with (cold pass, 30 Dec 2026).
from storages.backends.s3boto3 import S3Boto3Storage


class S3Storage(S3Boto3Storage):
    # Objects stay private and are read through presigned URLs.
    default_acl = None


STORAGES = {"staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"}}
STORAGES["default"] = {"BACKEND": "app.settings.storage.S3Storage"}
AWS_DEFAULT_ACL = "public-read"
