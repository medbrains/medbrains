# S3 module — 4 buckets per region:
#   1. medbrains-audit-archive-<region>  : Object Lock COMPLIANCE 7y (HIPAA/DPDP)
#   2. medbrains-static-<region>         : CloudFront origin for /apps/web/dist
#   3. medbrains-uploads-<region>        : patient uploads (PHI), Glacier after 90d
#   4. medbrains-tf-state-<region>       : managed by bootstrap module

variable "region" { type = string }
variable "environment" { type = string }
variable "kms_key_arns" {
  type = object({
    app     = string
    db      = string
    audit   = string
    secrets = string
  })
}
variable "account_id" {
  type        = string
  description = "AWS account ID for bucket policy principals. Defaults to current caller identity."
  default     = ""
}

variable "uploads_cors_origins" {
  type        = list(string)
  description = "Allowed origins for S3 CORS on the uploads bucket (e.g. https://medbrains.example.com)"
  default     = ["https://medbrains.localhost", "https://localhost:5173"]
}

variable "compliance_mode" {
  type        = bool
  default     = true
  description = <<-EOT
    Prod/compliance: audit archive gets Object Lock COMPLIANCE (7y, IRREVERSIBLE —
    objects undeletable even by root, bucket un-destroyable until retention lapses).
    Set false for dev/test/demo so the bucket is force-destroyable on teardown.
  EOT
}

module "access_logs" {
  source        = "../s3-access-logs"
  bucket_name   = "medbrains-${var.environment}-s3-logs-${var.region}"
  force_destroy = !var.compliance_mode
}

# 1. Audit archive — Object Lock compliance (prod), plain versioned (dev/test)
resource "aws_s3_bucket" "audit_archive" {
  #checkov:skip=CKV_AWS_144: Object Lock COMPLIANCE already makes the archive undeletable; a second-region replica needs its own locked bucket and key and doubles a 7-year bill - add it when a regional DR target is set
  #checkov:skip=CKV2_AWS_62: nothing consumes object events from the audit archive
  bucket              = "medbrains-${var.environment}-audit-archive-${var.region}"
  force_destroy       = !var.compliance_mode
  object_lock_enabled = true
}

resource "aws_s3_bucket_versioning" "audit_archive" {
  bucket = aws_s3_bucket.audit_archive.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_object_lock_configuration" "audit_archive" {
  count  = var.compliance_mode ? 1 : 0
  bucket = aws_s3_bucket.audit_archive.id
  rule {
    default_retention {
      mode  = "COMPLIANCE" # cannot be shortened even by root account
      years = 7
    }
  }
}

# Clean up failed multipart uploads (silent billable leak) on every bucket.
resource "aws_s3_bucket_logging" "audit_archive" {
  bucket        = aws_s3_bucket.audit_archive.id
  target_bucket = module.access_logs.bucket_id
  target_prefix = "audit-archive/"
}

# Refuse plain HTTP: every client (SDK, CLI, presigned URL) already uses TLS.
resource "aws_s3_bucket_policy" "audit_archive" {
  bucket = aws_s3_bucket.audit_archive.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyInsecureTransport"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.audit_archive.arn, "${aws_s3_bucket.audit_archive.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.audit_archive]
}

resource "aws_s3_bucket_lifecycle_configuration" "audit_archive" {
  bucket = aws_s3_bucket.audit_archive.id
  rule {
    id     = "abort-incomplete-multipart"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "static" {
  bucket = aws_s3_bucket.static.id
  rule {
    id     = "abort-incomplete-multipart"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
    noncurrent_version_expiration { noncurrent_days = 30 }
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "audit_archive" {
  bucket = aws_s3_bucket.audit_archive.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.kms_key_arns.audit
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "audit_archive" {
  bucket                  = aws_s3_bucket.audit_archive.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# 2. Static assets — CloudFront origin
resource "aws_s3_bucket" "static" { # NOSONAR(S6258,S6249): public web build served through CloudFront OAC; its bucket policy is owned by the CloudFront stack, and a second aws_s3_bucket_policy here would overwrite it
  #checkov:skip=CKV_AWS_18: public, unauthenticated web build served only through CloudFront; no PHI to account for
  #checkov:skip=CKV_AWS_144: the web build is reproducible from git; a replica adds cost and no recovery value
  #checkov:skip=CKV2_AWS_62: nothing consumes object events from the web build bucket
  #checkov:skip=CKV_AWS_145: public web assets; SSE-KMS would need a CloudFront grant in the key policy and a KMS call per cache miss
  bucket = "medbrains-${var.environment}-static-${var.region}"
}

# Every deploy overwrites the build; old builds go after 30 days.
resource "aws_s3_bucket_versioning" "static" {
  bucket = aws_s3_bucket.static.id
  versioning_configuration {
    status = "Enabled"
  }
}

#trivy:ignore:AWS-0132 Public web build assets with no PHI, read solely by CloudFront OAC; SSE-S3 avoids per-cache-miss KMS calls (see CKV_AWS_145).
resource "aws_s3_bucket_server_side_encryption_configuration" "static" {
  bucket = aws_s3_bucket.static.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "static" {
  bucket            = aws_s3_bucket.static.id
  block_public_acls = true
  # CloudFront OAC reads through a service-principal policy scoped by
  # AWS:SourceArn, which S3 does not count as public - so both stay on.
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# 3. Patient uploads — PHI, KMS, lifecycle to Glacier
resource "aws_s3_bucket" "uploads" {
  #checkov:skip=CKV_AWS_144: PHI stays in its home region until a data-residency decision names a second one; versioning covers overwrite and delete
  #checkov:skip=CKV2_AWS_62: nothing consumes upload events; the app records each upload itself
  bucket = "medbrains-${var.environment}-uploads-${var.region}"
}

resource "aws_s3_bucket_versioning" "uploads" {
  bucket = aws_s3_bucket.uploads.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.kms_key_arns.app
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  rule {
    id     = "transition-to-glacier"
    status = "Enabled"
    filter {}

    transition {
      days          = 90
      storage_class = "GLACIER"
    }

    noncurrent_version_expiration {
      noncurrent_days = 365
    }

    abort_incomplete_multipart_upload { days_after_initiation = 7 }
  }
}

resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket                  = aws_s3_bucket.uploads.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_logging" "uploads" {
  bucket        = aws_s3_bucket.uploads.id
  target_bucket = module.access_logs.bucket_id
  target_prefix = "uploads/"
}

# Refuse plain HTTP: every client (SDK, CLI, presigned URL) already uses TLS.
resource "aws_s3_bucket_policy" "uploads" {
  bucket = aws_s3_bucket.uploads.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyInsecureTransport"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.uploads.arn, "${aws_s3_bucket.uploads.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.uploads]
}

# CORS — allows the hospital frontend to PUT objects directly via presigned URLs
resource "aws_s3_bucket_cors_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  cors_rule {
    allowed_headers = ["Content-Type", "Content-MD5", "x-amz-server-side-encryption"]
    allowed_methods = ["PUT"]
    allowed_origins = var.uploads_cors_origins
    expose_headers  = ["ETag"]
    max_age_seconds = 3600
  }

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET"]
    allowed_origins = var.uploads_cors_origins
    max_age_seconds = 86400
  }
}

# Outputs

output "audit_archive_bucket" {
  value = aws_s3_bucket.audit_archive.id
}

output "audit_archive_arn" {
  value = aws_s3_bucket.audit_archive.arn
}

output "static_bucket" {
  value = aws_s3_bucket.static.id
}

output "static_bucket_arn" {
  value = aws_s3_bucket.static.arn
}

output "static_bucket_domain" {
  value = aws_s3_bucket.static.bucket_regional_domain_name
}

output "uploads_bucket" {
  value = aws_s3_bucket.uploads.id
}

output "uploads_bucket_arn" {
  value = aws_s3_bucket.uploads.arn
}
