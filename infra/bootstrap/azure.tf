data "azurerm_client_config" "current" {}

# ---------- Terraform state (Azure stacks) ----------

resource "azurerm_resource_group" "state" {
  name     = "rg-${local.project}-tfstate"
  location = var.location
  tags     = local.tags
}

resource "azurerm_storage_account" "state" {
  name                            = "st${local.short}tf${local.suffix}"
  resource_group_name             = azurerm_resource_group.state.name
  location                        = azurerm_resource_group.state.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  shared_access_key_enabled       = false # Entra ID auth only, no account keys
  allow_nested_items_to_be_public = false
  tags                            = local.tags

  blob_properties {
    versioning_enabled = true
    delete_retention_policy {
      days = 7
    }
  }
}

resource "azurerm_storage_container" "state" {
  name                  = "tfstate"
  storage_account_id    = azurerm_storage_account.state.id
  container_access_type = "private"
}

# The person running bootstrap needs data access to the state container too.
resource "azurerm_role_assignment" "me_state" {
  scope                = azurerm_storage_account.state.id
  role_definition_name = "Storage Blob Data Owner"
  principal_id         = data.azurerm_client_config.current.object_id
}

# ---------- Application resource group ----------

resource "azurerm_resource_group" "app" {
  name     = "rg-${local.project}"
  location = var.location
  tags     = local.tags
}

# Needed by Functions Flex Consumption; the provider's automatic registration
# does not cover it.
resource "azurerm_resource_provider_registration" "app" {
  name = "Microsoft.App"
}

# Lets the owner apply the Azure stack by hand: Owner alone cannot write
# secrets into an RBAC Key Vault.
resource "azurerm_role_assignment" "me_kv" {
  scope                = azurerm_resource_group.app.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

# ---------- GitHub Actions identity (OIDC, no client secret) ----------

resource "azuread_application" "ci" {
  display_name = "${local.project}-github-ci"
  owners       = [data.azuread_client_config.current.object_id]
}

resource "azuread_service_principal" "ci" {
  client_id = azuread_application.ci.client_id
  owners    = [data.azuread_client_config.current.object_id]
}

resource "azuread_application_federated_identity_credential" "ci_main" {
  application_id = azuread_application.ci.id
  display_name   = "github-main"
  description    = "Deploys from the main branch"
  audiences      = ["api://AzureADTokenExchange"]
  issuer         = "https://token.actions.githubusercontent.com"
  subject        = "repo:${local.repo}:ref:refs/heads/main"
}

resource "azuread_application_federated_identity_credential" "ci_pr" {
  application_id = azuread_application.ci.id
  display_name   = "github-pull-request"
  description    = "terraform plan on pull requests"
  audiences      = ["api://AzureADTokenExchange"]
  issuer         = "https://token.actions.githubusercontent.com"
  subject        = "repo:${local.repo}:pull_request"
}

# CI only gets rights on the app resource group and the state account,
# never on the whole subscription.
locals {
  ci_app_roles = [
    "Contributor",
    "Role Based Access Control Administrator", # to grant the function's managed identity access to Cosmos/Key Vault/Storage
    "Key Vault Secrets Officer",               # to write secrets into the vault
    "Storage Blob Data Contributor",           # to upload function packages to the Flex deployment container
  ]
}

resource "azurerm_role_assignment" "ci_app" {
  for_each             = toset(local.ci_app_roles)
  scope                = azurerm_resource_group.app.id
  role_definition_name = each.value
  principal_id         = azuread_service_principal.ci.object_id
}

resource "azurerm_role_assignment" "ci_state" {
  scope                = azurerm_storage_account.state.id
  role_definition_name = "Storage Blob Data Contributor"
  principal_id         = azuread_service_principal.ci.object_id
}
