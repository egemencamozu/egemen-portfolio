# Bootstrap stack: applied once, by hand, by the account owner.
# It creates what CI needs before CI can run: remote state on both clouds,
# the GitHub OIDC identities, the resource group, and the Entra ID app
# registration used for admin sign-in. Creating app registrations and
# granting roles needs directory-admin rights we deliberately do NOT give CI.
#
# First apply runs with local state; afterwards the state is migrated into
# the Azure state container (see README, "Deploy from scratch").

terraform {
  required_version = ">= 1.10.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.30"
    }
    azuread = {
      source  = "hashicorp/azuread"
      version = "~> 3.4"
    }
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

provider "azurerm" {
  features {}
  subscription_id     = var.azure_subscription_id
  storage_use_azuread = true
  # Bootstrap runs as the subscription owner, so it registers the resource
  # providers (Microsoft.Web, DocumentDB, KeyVault, ...) the app stack needs.
  resource_provider_registrations = "extended"
}

provider "azuread" {}

provider "aws" {
  region = var.aws_region
  default_tags {
    tags = local.tags
  }
}
