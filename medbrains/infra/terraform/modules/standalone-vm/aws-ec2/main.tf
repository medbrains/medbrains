terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.50"
    }
    http = {
      source  = "hashicorp/http"
      version = "~> 3.4"
    }
  }
}

variable "hostname" { type = string }
variable "domain" { type = string }
variable "admin_email" { type = string }
variable "edge_proxy" {
  type    = string
  default = "pingora"
  validation {
    condition     = var.edge_proxy == "pingora"
    error_message = "edge_proxy must be pingora."
  }
}
variable "instance_type" { type = string }
variable "ami" { type = string }
variable "ssh_key_name" { type = string }
variable "ssh_user" { type = string }
variable "ssh_private_key" {
  type      = string
  sensitive = true
}
variable "ssh_private_key_path" {
  type    = string
  default = ""
}
variable "binaries_dir" { type = string }
variable "spa_dist_dir" { type = string }
variable "deploy_kit_dir" { type = string }
variable "kms_key_arns" {
  description = "Optional hospital-scoped KMS CMKs by purpose: app, db, audit, secrets."
  type        = map(string)
  default     = {}
}

variable "reset_pgdata" {
  description = "Set to true to wipe the postgres named volume on next apply. Use only when migrations are incompatible with existing data (e.g. major sqlx bump on a fresh deploy). Never with real prod data."
  type        = bool
  default     = false
}

variable "uploads_bucket_arn" {
  description = "ARN of the patient-uploads S3 bucket. When provided, attaches an IAM policy granting presigned URL generation on that bucket."
  type        = string
  default     = ""
}

variable "public_ingress_cidrs" {
  description = "CIDRs that may reach the host on 80 (ACME HTTP-01 and the HTTPS redirect) and 443. Narrow it to the hospital's WAN when no one outside needs the app; HTTP-01 then needs a DNS-01 issuer instead."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "ssh_allowed_cidrs" {
  description = "CIDRs allowed to reach SSH. Empty = auto-detect the operator's current egress IP at plan time (never 0.0.0.0/0)."
  type        = list(string)
  default     = []
  validation {
    condition     = !contains(var.ssh_allowed_cidrs, "0.0.0.0/0") && !contains(var.ssh_allowed_cidrs, "::/0")
    error_message = "ssh_allowed_cidrs must not contain 0.0.0.0/0 or ::/0; leave empty to pin the operator's /32 IP or provide specific admin CIDRs."
  }
}

variable "egress_cidrs" {
  description = "CIDRs allowed for outbound traffic from the standalone host (packages, S3 backups, SNS, hospital-configured SMTP/HL7/DICOM/ABDM/LDAP). Narrow when routing through a hospital egress proxy."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "alarm_email" {
  description = "Email for CloudWatch alarm notifications. Empty = SNS topic created without subscription."
  type        = string
  default     = ""
}

# Use the default VPC + a default subnet in this region — keeps the
# kit minimal. If the account doesn't have a default VPC (e.g. a
# managed enterprise account), pre-create one and pass it via a
# follow-up `vpc_id` var.
data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

# Architecture inference from instance-type family. Anything ending
# in "g.*" (or "gd", "gn", etc.) is Graviton ARM (t4g, m6g, c7g…).
# Everything else is x86_64.
locals {
  is_arm             = can(regex("^[a-z][0-9]+g[a-z]*\\.", var.instance_type))
  arch               = local.is_arm ? "arm64" : "amd64"
  app_kms_key_arn    = lookup(var.kms_key_arns, "app", null)
  audit_kms_key_arn  = lookup(var.kms_key_arns, "audit", null)
  backup_kms_key_arn = local.audit_kms_key_arn != null ? local.audit_kms_key_arn : local.app_kms_key_arn
  is_burstable       = can(regex("^t[0-9]", var.instance_type))
  ssh_cidrs = length(var.ssh_allowed_cidrs) > 0 ? var.ssh_allowed_cidrs : [
    "${trimspace(data.http.operator_ip[0].response_body)}/32"
  ]
}

# Operator egress IP — keeps `terraform apply` fully automated while
# never leaving SSH open to the world.
data "http" "operator_ip" {
  count = length(var.ssh_allowed_cidrs) == 0 ? 1 : 0
  url   = "https://checkip.amazonaws.com"
}

# Auto-resolve latest Canonical Ubuntu 24.04 AMI matching the arch
# unless the operator pinned one via var.ami.
data "aws_ami" "ubuntu" {
  count       = var.ami == "" ? 1 : 0
  most_recent = true
  owners      = ["099720109477"]

  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-${local.arch}-server-*"]
  }
  filter {
    name   = "architecture"
    values = [local.arch == "arm64" ? "arm64" : "x86_64"]
  }
  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

resource "aws_security_group" "this" {
  #checkov:skip=CKV_AWS_260: port 80 is public on purpose - ACME HTTP-01 and the HTTP->HTTPS redirect
  #checkov:skip=CKV_AWS_382: the host pulls packages and images and the app reaches hospital-configured integrations (SMTP on any port, HL7/DICOM, ABDM/NHCX, LDAP) set at runtime in the admin UI; outbound control for those belongs to the hospital's firewall
  name        = "${var.hostname}-sg"
  description = "MedBrains standalone - 22/80/443 inbound"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "SSH - operator CIDRs only"
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = local.ssh_cidrs
  }
  ingress {
    description = "HTTP - ACME challenge + redirect"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = var.public_ingress_cidrs
  }
  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = var.public_ingress_cidrs
  }

  #trivy:ignore:AWS-0104 Standalone hospital host pulls packages/backups/SNS and reaches runtime-configured SMTP/HL7/DICOM/ABDM/LDAP endpoints; narrow via var.egress_cidrs where a hospital firewall/proxy is used.
  egress {
    description = "Outbound: packages, S3 backups, SNS, hospital integrations"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = var.egress_cidrs
  }

  tags = {
    Name      = "${var.hostname}-sg"
    Project   = "medbrains"
    ManagedBy = "terraform"
  }
}

resource "aws_instance" "this" { # NOSONAR(S6329): single public host by design (EIP + ingress on 80/443); the attribute is force-new, so setting it would replace the host and its data volume
  #checkov:skip=CKV_AWS_135: current-generation types are EBS-optimised by default; setting the flag on a running host would stop and start it
  ami                    = var.ami != "" ? var.ami : data.aws_ami.ubuntu[0].id
  instance_type          = var.instance_type
  key_name               = var.ssh_key_name
  vpc_security_group_ids = [aws_security_group.this.id]
  subnet_id              = data.aws_subnets.default.ids[0]
  iam_instance_profile   = aws_iam_instance_profile.this.name
  monitoring             = true

  root_block_device {
    volume_size = 40
    volume_type = "gp3"
    encrypted   = true
    kms_key_id  = local.app_kms_key_arn
    # Hospital data lives on this volume (docker postgres) — never let
    # instance termination take it along.
    delete_on_termination = false
    tags = {
      Name           = "${var.hostname}-root"
      Project        = "medbrains"
      ManagedBy      = "terraform"
      SnapshotPolicy = "daily"
    }
  }

  metadata_options {
    http_tokens = "required"
  }

  tags = {
    Name      = var.hostname
    Project   = "medbrains"
    ManagedBy = "terraform"
  }
}

# Elastic IP so DNS doesn't break on stop/start.
resource "aws_eip" "this" {
  instance = aws_instance.this.id
  domain   = "vpc"

  tags = {
    Name      = "${var.hostname}-eip"
    Project   = "medbrains"
    ManagedBy = "terraform"
  }
}

resource "null_resource" "wait_for_ssh" {
  triggers = {
    eip_id      = aws_eip.this.id
    instance_id = aws_instance.this.id
    public_ip   = aws_eip.this.public_ip
  }

  provisioner "local-exec" {
    interpreter = ["/bin/bash", "-c"]
    command     = <<EOT
set -euo pipefail
for _ in $(seq 1 30); do
  if ssh -i '${var.ssh_private_key_path}' -o StrictHostKeyChecking=no -o ConnectTimeout=10 '${var.ssh_user}@${aws_eip.this.public_ip}' 'echo ssh up'; then
    exit 0
  fi
  sleep 10
done
echo "ERROR: SSH did not become ready on ${aws_eip.this.public_ip}" >&2
exit 1
EOT
  }

  depends_on = [aws_eip.this]
}

resource "null_resource" "bootstrap" {
  triggers = {
    eip_id               = aws_eip.this.id
    edge_proxy           = var.edge_proxy
    spa_hash             = sha256(join("", [for f in sort(fileset(var.spa_dist_dir, "**")) : "${f}:${filesha256("${var.spa_dist_dir}/${f}")}"]))
    binaries_hash        = filemd5("${var.binaries_dir}/medbrains-server")
    archive_hash         = filemd5("${var.binaries_dir}/medbrains-archive")
    proxy_hash           = filemd5("${var.binaries_dir}/medbrains-proxy")
    edge_hash            = filemd5("${var.binaries_dir}/medbrains-edge")
    install_hash         = filemd5("${var.deploy_kit_dir}/install.sh")
    compose_hash         = filemd5("${var.deploy_kit_dir}/docker-compose.prod.yml")
    pingora_toml_hash    = filemd5("${var.deploy_kit_dir}/PingoraProxy.toml.tmpl")
    env_example_hash     = filemd5("${var.deploy_kit_dir}/env.example")
    server_unit_hash     = filemd5("${var.deploy_kit_dir}/medbrains-server.service")
    proxy_unit_hash      = filemd5("${var.deploy_kit_dir}/medbrains-proxy.service")
    edge_unit_hash       = filemd5("${var.deploy_kit_dir}/medbrains-edge.service")
    edge_config_hash     = filemd5("${var.deploy_kit_dir}/medbrains-edge.toml.tmpl")
    archive_unit_hash    = filemd5("${var.deploy_kit_dir}/medbrains-archive.service")
    archive_timer_hash   = filemd5("${var.deploy_kit_dir}/medbrains-archive.timer")
    backup_script_hash   = filemd5("${var.deploy_kit_dir}/medbrains-pg-backup")
    backup_unit_hash     = filemd5("${var.deploy_kit_dir}/medbrains-pg-backup.service")
    backup_timer_hash    = filemd5("${var.deploy_kit_dir}/medbrains-pg-backup.timer")
    proxy_cert_hook      = filemd5("${var.deploy_kit_dir}/copy-medbrains-proxy-cert")
    proxy_stop_hook      = filemd5("${var.deploy_kit_dir}/stop-medbrains-proxy")
    proxy_start_hook     = filemd5("${var.deploy_kit_dir}/start-medbrains-proxy")
    alert_unit_hash      = filemd5("${var.deploy_kit_dir}/medbrains-alert@.service")
    hostcheck_hash       = filemd5("${var.deploy_kit_dir}/medbrains-host-check")
    hostcheck_unit_hash  = filemd5("${var.deploy_kit_dir}/medbrains-host-check.service")
    hostcheck_timer_hash = filemd5("${var.deploy_kit_dir}/medbrains-host-check.timer")
    backup_bucket        = aws_s3_bucket.backups.id
  }

  provisioner "local-exec" {
    interpreter = ["/bin/bash", "-c"]
    command     = <<EOT
set -euo pipefail
KEY='${var.ssh_private_key_path}'
HOST='${var.ssh_user}@${aws_eip.this.public_ip}'

ssh -i "$KEY" -o StrictHostKeyChecking=no "$HOST" 'sudo rm -rf /tmp/standalone /tmp/medbrains-server /tmp/medbrains-archive /tmp/medbrains-proxy /tmp/medbrains-edge /tmp/medbrains-web'
scp -i "$KEY" -o StrictHostKeyChecking=no '${var.binaries_dir}/medbrains-server' '${var.binaries_dir}/medbrains-archive' '${var.binaries_dir}/medbrains-proxy' '${var.binaries_dir}/medbrains-edge' "$HOST:/tmp/"
rsync -az --delete -e "ssh -i $KEY -o StrictHostKeyChecking=no" '${var.spa_dist_dir}/' "$HOST:/tmp/medbrains-web/"
rsync -az --delete -e "ssh -i $KEY -o StrictHostKeyChecking=no" '${var.deploy_kit_dir}/' "$HOST:/tmp/standalone/"
ssh -i "$KEY" -o StrictHostKeyChecking=no "$HOST" "chmod +x /tmp/medbrains-server /tmp/medbrains-archive /tmp/medbrains-proxy /tmp/medbrains-edge /tmp/standalone/install.sh /tmp/standalone/medbrains-pg-backup && sudo bash -c 'export RESET_PGDATA=${var.reset_pgdata ? "1" : "0"}; export ALERT_TOPIC_ARN=${aws_sns_topic.alerts.arn}; bash /tmp/standalone/install.sh ${var.domain} ${var.admin_email} ${aws_s3_bucket.backups.id} ${var.edge_proxy}'"
EOT
  }

  depends_on = [null_resource.wait_for_ssh]
}

# ── Disaster recovery: S3 backup bucket + IAM + DLM snapshots ────────

# Versioned, Object-Locked backup bucket. The systemd timer on the
# host pg_dumps daily and uploads to this bucket. Object Lock with
# 5y COMPLIANCE retention satisfies NABH/DPDP requirements + makes
# the backups ransomware-proof.
resource "aws_s3_bucket" "backups" {
  #checkov:skip=CKV_AWS_144: this bucket is already the off-host copy, Object-Locked for 5 years; a second-region replica doubles the cost of every dump - opt in per hospital when its DR plan needs a regional outage covered
  #checkov:skip=CKV2_AWS_62: nothing consumes object events from the backup bucket; the host pages through SNS itself
  bucket              = "${var.hostname}-backups"
  force_destroy       = false
  object_lock_enabled = true

  tags = {
    Name      = "${var.hostname}-backups"
    Project   = "medbrains"
    ManagedBy = "terraform"
    Purpose   = "pg-backups"
  }
}

resource "aws_s3_bucket_versioning" "backups" {
  bucket = aws_s3_bucket.backups.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_object_lock_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id
  rule {
    default_retention {
      mode  = "COMPLIANCE"
      years = 5
    }
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = local.backup_kms_key_arn == null ? "AES256" : "aws:kms"
      kms_master_key_id = local.backup_kms_key_arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "backups" {
  bucket                  = aws_s3_bucket.backups.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_logging" "backups" {
  bucket        = aws_s3_bucket.backups.id
  target_bucket = module.access_logs.bucket_id
  target_prefix = "backups/"
}

# Refuse plain HTTP: every client (SDK, CLI, presigned URL) already uses TLS.
resource "aws_s3_bucket_policy" "backups" {
  bucket = aws_s3_bucket.backups.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "DenyInsecureTransport"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.backups.arn, "${aws_s3_bucket.backups.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })
  depends_on = [aws_s3_bucket_public_access_block.backups]
}

module "access_logs" {
  source      = "../../s3-access-logs"
  bucket_name = "${var.hostname}-backups-logs"
  tags        = { Project = "medbrains", ManagedBy = "terraform" }
}

resource "aws_s3_bucket_lifecycle_configuration" "backups" {
  bucket = aws_s3_bucket.backups.id

  rule {
    id     = "cold-tier-after-90d"
    status = "Enabled"

    filter {}

    transition {
      days          = 90
      storage_class = "GLACIER"
    }

    # Object Lock still enforces 5y minimum retention; Glacier just
    # changes storage class, not deletion eligibility.
    noncurrent_version_transition {
      noncurrent_days = 30
      storage_class   = "GLACIER"
    }

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

# IAM: EC2 instance profile that can PutObject + sync to the backup
# bucket. Read scoped tightly via aws_iam_policy below.
resource "aws_iam_role" "instance" {
  name = "${var.hostname}-instance"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
  tags = {
    Project   = "medbrains"
    ManagedBy = "terraform"
  }
}

resource "aws_iam_policy" "backup_writer" {
  name = "${var.hostname}-backup-writer"
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [{
        Effect = "Allow"
        Action = [
          "s3:PutObject",
          "s3:PutObjectAcl",
          "s3:GetObject",
          "s3:ListBucket",
          "s3:GetBucketLocation",
        ]
        Resource = [
          aws_s3_bucket.backups.arn,
          "${aws_s3_bucket.backups.arn}/*",
        ]
        },
        # The host publishes its own failures. Without this the nightly
        # dump can fail forever and the only witness is the journal on
        # the box nobody logs into.
        {
          Effect   = "Allow"
          Action   = ["sns:Publish"]
          Resource = [aws_sns_topic.alerts.arn]
        },
        # The topic is encrypted; publishing needs its key.
        {
          Effect   = "Allow"
          Action   = ["kms:GenerateDataKey", "kms:Decrypt"]
          Resource = [module.alerts_key.key_arn]
      }],
      local.backup_kms_key_arn == null ? [] : [{
        Effect = "Allow"
        Action = [
          "kms:Decrypt",
          "kms:DescribeKey",
          "kms:GenerateDataKey",
        ]
        Resource = [local.backup_kms_key_arn]
      }]
    )
  })
}

resource "aws_iam_role_policy_attachment" "backup_writer" {
  role       = aws_iam_role.instance.name
  policy_arn = aws_iam_policy.backup_writer.arn
}

resource "aws_iam_instance_profile" "this" {
  name = "${var.hostname}-instance"
  role = aws_iam_role.instance.name
}

# ── DLM: daily EBS snapshots, retained 30 days ────────────────────────

resource "aws_iam_role" "dlm" {
  name = "${var.hostname}-dlm"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "dlm.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

resource "aws_dlm_lifecycle_policy" "daily_snapshots" {
  description        = "${var.hostname} daily EBS snapshot 30d retention"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"

  policy_details {
    resource_types = ["VOLUME"]

    target_tags = {
      SnapshotPolicy = "daily"
    }

    schedule {
      name = "daily-snap"

      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["02:30"] # 02:30 UTC = 08:00 IST
      }

      retain_rule {
        count = 30
      }

      copy_tags = true
      tags_to_add = {
        SnapshotCreator = "dlm"
        Project         = "medbrains"
      }
    }
  }
}

output "public_ip" {
  value = aws_eip.this.public_ip
}

output "backup_bucket" {
  value = aws_s3_bucket.backups.id
}

output "ssh_endpoint" {
  value = "${var.ssh_user}@${aws_eip.this.public_ip}"
}

output "instance_iam_role_name" {
  value       = aws_iam_role.instance.name
  description = "IAM role attached to the EC2 instance — pass to iam-uploads module."
}

# ── Optional: attach uploads IAM policy to instance role ─────────────────
# Active only when uploads_bucket_arn is provided.

module "uploads_iam" {
  count  = var.uploads_bucket_arn != "" ? 1 : 0
  source = "../../iam-uploads"

  environment            = "standalone"
  uploads_bucket_arn     = var.uploads_bucket_arn
  kms_key_arn            = lookup(var.kms_key_arns, "app", "")
  ec2_instance_role_name = aws_iam_role.instance.name
  create_iam_user        = false
}
