variable "azure_subscription_id" {
  description = "Azure subscription to deploy into (az account show --query id -o tsv)."
  type        = string
}

variable "github_owner" {
  description = "GitHub user or organisation that owns the repository."
  type        = string
}

variable "github_repo" {
  description = "Repository name, without the owner."
  type        = string
  default     = "egemen-portfolio"
}

variable "location" {
  description = "Azure region. Student subscriptions sometimes allow only some regions; change this if apply is refused."
  type        = string
  default     = "swedencentral"
}

variable "aws_region" {
  description = "AWS region."
  type        = string
  default     = "eu-north-1"
}

locals {
  project = "egemen-portfolio"
  short   = "egp" # for names with tight length limits (storage accounts, key vaults)
  suffix  = random_string.suffix.result
  repo    = "${var.github_owner}/${var.github_repo}"

  tags = {
    project    = local.project
    managed_by = "terraform"
    stack      = "bootstrap"
  }
}

# One short random suffix shared by every stack, so globally unique names
# (storage accounts, S3 buckets, function hostnames) never collide.
resource "random_string" "suffix" {
  length  = 5
  upper   = false
  special = false
}
