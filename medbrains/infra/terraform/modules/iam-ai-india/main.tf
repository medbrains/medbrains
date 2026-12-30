# India-resident AI & Voice IAM policies for MedBrains application servers.
#
# Records the exact least-privilege permissions attached to the EC2 role
# (e.g. `medbrains-app-server`) so Bedrock LLM drafting and AWS Transcribe
# Streaming multilingual speech-to-text stay strictly inside India
# (`ap-south-1` / `ap-south-2`, DPDP s.16).

terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.50"
    }
  }
}

variable "environment" {
  type        = string
  description = "Deployment environment label (e.g. prod, staging)."
}

variable "ec2_instance_role_name" {
  type        = string
  description = "EC2 IAM role name to attach India-only Bedrock & Transcribe policies to."
}

variable "india_regions" {
  type        = list(string)
  description = "Allowed AWS regions for clinical AI inference and speech transcription."
  default     = ["ap-south-1", "ap-south-2"]
}

variable "bedrock_model_ids" {
  type        = list(string)
  description = "Allowlisted single-region Mumbai Bedrock foundation model IDs."
  default = [
    "openai.gpt-oss-120b-1:0",
    "openai.gpt-oss-20b-1:0",
    "mistral.voxtral-small-24b-2507",
    "mistral.voxtral-mini-3b-2507",
  ]
}

variable "bedrock_api_key_ssm_arn" {
  type        = string
  description = "Optional SSM SecureString ARN for the Bedrock bearer token (empty to omit)."
  default     = ""
}

locals {
  bedrock_model_arns = flatten([
    for r in var.india_regions : [
      for m in var.bedrock_model_ids : "arn:aws:bedrock:${r}::foundation-model/${m}"
    ]
  ])

  ssm_statement = var.bedrock_api_key_ssm_arn != "" ? [
    {
      Sid      = "ReadBedrockApiKeySsm"
      Effect   = "Allow"
      Action   = ["ssm:GetParameter"]
      Resource = [var.bedrock_api_key_ssm_arn]
      Condition = {
        StringEquals = {
          "aws:RequestedRegion" = var.india_regions
        }
      }
    }
  ] : []
}

resource "aws_iam_role_policy" "bedrock_india" {
  name = "medbrains-${var.environment}-bedrock-mumbai"
  role = var.ec2_instance_role_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [
        {
          Sid    = "InvokeAllowlistedBedrockModelsIndiaOnly"
          Effect = "Allow"
          Action = [
            "bedrock:InvokeModel",
            "bedrock:InvokeModelWithResponseStream",
            "bedrock:Converse",
            "bedrock:ConverseStream",
          ]
          Resource = local.bedrock_model_arns
          Condition = {
            StringEquals = {
              "aws:RequestedRegion" = var.india_regions
            }
          }
        },
        {
          Sid      = "CallWithBearerTokenIndiaOnly"
          Effect   = "Allow"
          Action   = ["bedrock:CallWithBearerToken"]
          Resource = "*"
          Condition = {
            StringEquals = {
              "aws:RequestedRegion" = var.india_regions
            }
          }
        },
      ],
      local.ssm_statement,
    )
  })
}

resource "aws_iam_role_policy" "transcribe_india" {
  name = "medbrains-${var.environment}-transcribe-mumbai"
  role = var.ec2_instance_role_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AllowTranscribeStreamingIndiaOnly"
        Effect = "Allow"
        Action = [
          "transcribe:StartStreamTranscription",
          "transcribe:StartStreamTranscriptionWebSocket",
        ]
        Resource = "*"
        Condition = {
          StringEquals = {
            "aws:RequestedRegion" = var.india_regions
          }
        }
      },
    ]
  })
}
