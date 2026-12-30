import boto3


class S3Storage:
    # The app's own method has the boto3 name (cold pass, 30 Dec 2026): its callers pass the app's own
    # keywords, and the boto3 call inside binds the size through a list assigned above it.
    def generate_presigned_post(self, object_name, file_type, file_size, expiration=3600):
        conditions = [
            ["content-length-range", 1, file_size],
            {"Content-Type": file_type},
        ]
        return self.client.generate_presigned_post(
            Bucket="uploads",
            Key=object_name,
            Fields={"Content-Type": file_type},
            Conditions=conditions,
            ExpiresIn=expiration,
        )


def create_asset(request, storage, asset_key, size_limit):
    return storage.generate_presigned_post(object_name=asset_key, file_type="image/png", file_size=size_limit)
