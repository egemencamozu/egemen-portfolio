terraform {
  required_version = ">= 1.10.0"

  # Partial config: storage_account_name comes from -backend-config.
  backend "azurerm" {
    resource_group_name = "rg-egemen-portfolio-tfstate"
    container_name      = "tfstate"
    key                 = "azure/terraform.tfstate"
    use_azuread_auth    = true
  }

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.30"
    }
    azuread = {
      source  = "hashicorp/azuread"
      version = "~> 3.4"
    }
  }
}

provider "azurerm" {
  features {
    key_vault {
      purge_soft_delete_on_destroy = true
    }
  }
  subscription_id     = var.azure_subscription_id
  storage_use_azuread = true
  # CI's identity only has rights on its own resource group.
  resource_provider_registrations = "none"
}

provider "azuread" {}
