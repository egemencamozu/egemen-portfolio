terraform {
  required_version = ">= 1.10.0"

  # Partial config: bucket/region come from -backend-config (see README / workflows).
  backend "s3" {
    key          = "aws/terraform.tfstate"
    use_lockfile = true
    encrypt      = true
  }

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
}

provider "aws" {
  region = var.aws_region
  default_tags {
    tags = {
      project    = "egemen-portfolio"
      managed_by = "terraform"
      stack      = "aws"
    }
  }
}
