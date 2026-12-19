resource "aws_s3_bucket_cors_configuration" "listed" {
  bucket = aws_s3_bucket.listed.id
  cors_rule {
    allowed_methods = ["PUT", "POST"]
    allowed_origins = ["https://app.example.com"]
  }
  cors_rule {
    allowed_methods = ["GET"]
    allowed_origins = ["*"]
  }
}
