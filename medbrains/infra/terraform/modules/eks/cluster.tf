# EKS control plane, cluster IAM, audit log group, OIDC provider, and
# the worker security group Karpenter-launched nodes attach to.

# ── Cluster IAM role ──────────────────────────────────────────────────

data "aws_iam_policy_document" "cluster_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["eks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "cluster" {
  name               = "${var.cluster_name}-cluster-role"
  assume_role_policy = data.aws_iam_policy_document.cluster_assume.json
  tags               = local.tags
}

resource "aws_iam_role_policy_attachment" "cluster_policy" {
  role       = aws_iam_role.cluster.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/AmazonEKSClusterPolicy"
}

resource "aws_iam_role_policy_attachment" "cluster_vpc_resource_controller" {
  role       = aws_iam_role.cluster.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/AmazonEKSVPCResourceController"
}

# ── Control-plane audit logs ──────────────────────────────────────────

resource "aws_cloudwatch_log_group" "cluster" {
  name              = "/aws/eks/${var.cluster_name}/cluster"
  retention_in_days = 365
  kms_key_id        = var.kms_key_arn
  tags              = local.tags
}

# ── Cluster security group for control-plane ENIs ─────────────────────

resource "aws_security_group" "cluster" {
  name        = "${var.cluster_name}-cluster-sg"
  description = "Control plane ENIs"
  vpc_id      = var.vpc_id
  tags        = merge(local.tags, { Name = "${var.cluster_name}-cluster-sg" })
}

# The control plane only dials its workers (kubelet, webhooks, metrics);
# everything else it needs runs on the AWS side of the ENIs.
# create_before_destroy: the rule's source is force-new, so the new rule
# is in place before the old 0.0.0.0/0 one goes.
resource "aws_security_group_rule" "cluster_egress_all" {
  description              = "Control plane to worker nodes (kubelet, webhooks)"
  type                     = "egress"
  from_port                = 0
  to_port                  = 65535
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.nodes.id
  security_group_id        = aws_security_group.cluster.id

  lifecycle {
    create_before_destroy = true
  }
}

# ── EKS cluster ───────────────────────────────────────────────────────

resource "aws_eks_cluster" "this" {
  #checkov:skip=CKV_AWS_38: public_access_cidrs is a module input; envs narrow it once CI/CD runners live in-VPC (see variable description)
  #checkov:skip=CKV_AWS_39: endpoint_public_access is a module input defaulting on until CI/CD runners live in-VPC
  name     = var.cluster_name
  role_arn = aws_iam_role.cluster.arn
  version  = var.kubernetes_version

  vpc_config {
    subnet_ids              = var.private_subnet_ids
    endpoint_private_access = true
    #trivy:ignore:AWS-0040 Public endpoint is a module input for dev until CI/CD runners move in-VPC; prod 0.0.0.0/0 is blocked by lifecycle precondition below.
    endpoint_public_access = var.endpoint_public_access
    #trivy:ignore:AWS-0041 Public CIDRs are narrowed per environment; prod 0.0.0.0/0 is blocked by lifecycle precondition below.
    public_access_cidrs = var.public_access_cidrs
    security_group_ids  = [aws_security_group.cluster.id]
  }

  lifecycle {
    precondition {
      condition     = var.environment != "prod" || !var.endpoint_public_access || !contains(var.public_access_cidrs, "0.0.0.0/0")
      error_message = "Production EKS clusters must not expose the Kubernetes API to 0.0.0.0/0; disable endpoint_public_access or restrict public_access_cidrs."
    }
  }

  # Envelope-encrypt Kubernetes secrets with the caller-supplied KMS
  # key. Required for HIPAA-class workloads.
  encryption_config {
    provider {
      key_arn = var.kms_key_arn
    }
    resources = ["secrets"]
  }

  # Audit logs for compliance posture (HIPAA, SOC2). All five
  # categories — without `audit` we can't reconstruct who did what.
  enabled_cluster_log_types = [
    "api",
    "audit",
    "authenticator",
    "controllerManager",
    "scheduler",
  ]

  # The bootstrap admin (cluster creator) gets temporary access via
  # AccessConfig API mode. Argo CD + apps map to RBAC roles via
  # access entries in the dev/staging baseline (not modeled here yet).
  access_config {
    authentication_mode                         = "API_AND_CONFIG_MAP"
    bootstrap_cluster_creator_admin_permissions = true
  }

  depends_on = [
    aws_iam_role_policy_attachment.cluster_policy,
    aws_iam_role_policy_attachment.cluster_vpc_resource_controller,
    aws_cloudwatch_log_group.cluster,
  ]

  tags = local.tags
}

# ── IRSA OIDC provider ────────────────────────────────────────────────

# EKS exposes a JWT issuer for service accounts. We register it as an
# OIDC IdP in IAM so workloads can assume roles via
# `serviceAccount: ...` annotations.
data "tls_certificate" "oidc" {
  url = aws_eks_cluster.this.identity[0].oidc[0].issuer
}

resource "aws_iam_openid_connect_provider" "this" {
  url             = aws_eks_cluster.this.identity[0].oidc[0].issuer
  client_id_list  = ["sts.amazonaws.com"]
  thumbprint_list = [data.tls_certificate.oidc.certificates[0].sha1_fingerprint]
  tags            = local.tags
}

# ── Worker security group (Karpenter-launched nodes attach here) ──────

resource "aws_security_group" "nodes" {
  #checkov:skip=CKV2_AWS_5: attached by Karpenter at launch through the discovery tag, not by a Terraform reference
  name        = "${var.cluster_name}-nodes-sg"
  description = "Karpenter-managed worker nodes"
  vpc_id      = var.vpc_id

  tags = merge(local.tags, local.karpenter_discovery_tag, {
    Name                                        = "${var.cluster_name}-nodes-sg"
    "kubernetes.io/cluster/${var.cluster_name}" = "owned"
  })
}

resource "aws_security_group_rule" "nodes_self" {
  description       = "Node to node (pod network, kube-proxy, DNS)"
  type              = "ingress"
  from_port         = 0
  to_port           = 0
  protocol          = "-1"
  self              = true
  security_group_id = aws_security_group.nodes.id
}

#trivy:ignore:AWS-0104 Per-pod egress is enforced via Cilium CNI NetworkPolicy; node SG allows registry pulls and runtime-configured hospital/ABDM integrations.
resource "aws_security_group_rule" "nodes_egress_all" {
  #checkov:skip=CKV_AWS_382: workers pull images from any registry and pods reach hospital integrations and payment/ABDM APIs on ports set at runtime; egress control is per pod, through network policy on the Cilium CNI this module installs
  description       = "Workers to anywhere (images, AWS APIs, integrations)"
  type              = "egress"
  from_port         = 0
  to_port           = 0
  protocol          = "-1"
  cidr_blocks       = ["0.0.0.0/0"]
  security_group_id = aws_security_group.nodes.id
}

resource "aws_security_group_rule" "cluster_to_nodes" {
  description              = "Control plane to kubelet and webhooks"
  type                     = "ingress"
  from_port                = 1025
  to_port                  = 65535
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.cluster.id
  security_group_id        = aws_security_group.nodes.id
}

resource "aws_security_group_rule" "nodes_to_cluster_443" {
  description              = "Workers to the Kubernetes API"
  type                     = "ingress"
  from_port                = 443
  to_port                  = 443
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.nodes.id
  security_group_id        = aws_security_group.cluster.id
}
