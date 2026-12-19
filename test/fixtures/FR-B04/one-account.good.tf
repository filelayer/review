resource "google_storage_bucket_iam_member" "app" {
  bucket = google_storage_bucket.private.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:app@example.iam.gserviceaccount.com"
}
