data "azurerm_client_config" "current" {}

data "azurerm_resource_group" "app" {
  name = var.resource_group_name
}

# Values produced by the AWS stack (bucket, scoped IAM key, callback secret).
data "terraform_remote_state" "aws" {
  backend = "s3"
  config = {
    bucket = var.aws_state_bucket
    key    = "aws/terraform.tfstate"
    region = var.aws_region
  }
}

locals {
  rg       = data.azurerm_resource_group.app.name
  location = data.azurerm_resource_group.app.location
  aws      = data.terraform_remote_state.aws.outputs
}

# =====================================================================
# Web interface: Static Web Apps (Free plan)
# =====================================================================

resource "azurerm_static_web_app" "site" {
  name                = "swa-${local.name}"
  resource_group_name = local.rg
  location            = var.static_web_app_location
  sku_tier            = "Free"
  sku_size            = "Free"
  tags                = local.tags

  # Azure records these on its side. The site is uploaded by GitHub Actions
  # with a deployment token, so Terraform leaves them alone.
  lifecycle {
    ignore_changes = [repository_url, repository_branch]
  }
}

resource "azurerm_static_web_app_custom_domain" "site" {
  for_each          = toset(var.custom_domains)
  static_web_app_id = azurerm_static_web_app.site.id
  domain_name       = each.value
  validation_type   = "cname-delegation"
}

locals {
  site_origins = concat(
    ["https://${azurerm_static_web_app.site.default_host_name}"],
    [for d in var.custom_domains : "https://${d}"],
  )
}

# Keep the Entra app's SPA redirect URIs in sync with the real hostnames.
resource "azuread_application_redirect_uris" "web" {
  application_id = var.entra_web_application_id
  type           = "SPA"
  redirect_uris = concat(
    [for o in local.site_origins : "${o}/admin/"],
    ["http://localhost:4321/admin/"],
  )
}

# =====================================================================
# Monitoring (with a daily cap so logs can never run up a bill)
# =====================================================================

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-${local.name}"
  resource_group_name = local.rg
  location            = local.location
  sku                 = "PerGB2018"
  retention_in_days   = 30
  daily_quota_gb      = 0.1
  tags                = local.tags
}

resource "azurerm_application_insights" "api" {
  name                 = "appi-${local.name}"
  resource_group_name  = local.rg
  location             = local.location
  workspace_id         = azurerm_log_analytics_workspace.main.id
  application_type     = "Node.JS"
  daily_data_cap_in_gb = 0.1
  tags                 = local.tags
}

# =====================================================================
# Database: Cosmos DB for NoSQL, lifetime free tier (1000 RU/s, 25 GB)
# Keys are disabled; the API signs in with its managed identity.
# =====================================================================

resource "azurerm_cosmosdb_account" "main" {
  name                          = "cosmos-${local.short}-${var.suffix}"
  resource_group_name           = local.rg
  location                      = local.location
  offer_type                    = "Standard"
  kind                          = "GlobalDocumentDB"
  free_tier_enabled             = true
  local_authentication_disabled = true
  tags                          = local.tags

  consistency_policy {
    consistency_level = "Session"
  }

  geo_location {
    location          = local.location
    failover_priority = 0
  }
}

resource "azurerm_cosmosdb_sql_database" "main" {
  name                = "portfolio"
  resource_group_name = local.rg
  account_name        = azurerm_cosmosdb_account.main.name
  throughput          = 400 # shared by all containers, inside the free 1000 RU/s
}

# Single container, partitioned by document kind: project | post | media | message | setting
resource "azurerm_cosmosdb_sql_container" "items" {
  name                = "items"
  resource_group_name = local.rg
  account_name        = azurerm_cosmosdb_account.main.name
  database_name       = azurerm_cosmosdb_sql_database.main.name
  partition_key_paths = ["/pk"]
}

# =====================================================================
# Secrets: Key Vault (RBAC). The function reads them through Key Vault
# references, so app settings only contain pointers, never values.
# =====================================================================

resource "azurerm_key_vault" "main" {
  name                       = "kv-${local.short}-${var.suffix}"
  resource_group_name        = local.rg
  location                   = local.location
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  enable_rbac_authorization  = true
  soft_delete_retention_days = 7
  purge_protection_enabled   = false
  tags                       = local.tags
}

locals {
  secret_names = ["aws-access-key-id", "aws-secret-access-key", "media-callback-secret", "appinsights-conn"]
  secrets = {
    "aws-access-key-id"     = local.aws.api_access_key_id
    "aws-secret-access-key" = local.aws.api_secret_access_key
    "media-callback-secret" = local.aws.callback_secret
    "appinsights-conn"      = azurerm_application_insights.api.connection_string
  }
}

resource "azurerm_key_vault_secret" "s" {
  for_each     = toset(local.secret_names)
  name         = each.value
  value        = local.secrets[each.value]
  key_vault_id = azurerm_key_vault.main.id
}

locals {
  kv_ref = { for k in local.secret_names : k => "@Microsoft.KeyVault(VaultName=${azurerm_key_vault.main.name};SecretName=${k})" }
}

# =====================================================================
# Backend API: Azure Functions, Flex Consumption (scales to zero)
# =====================================================================

# A user-assigned identity exists before the function app, so its roles can be
# granted first (the app needs blob access at creation time to read its package).
resource "azurerm_user_assigned_identity" "api" {
  name                = "id-${local.name}-api"
  resource_group_name = local.rg
  location            = local.location
  tags                = local.tags
}

resource "azurerm_storage_account" "func" {
  name                            = "st${local.short}fn${var.suffix}"
  resource_group_name             = local.rg
  location                        = local.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  min_tls_version                 = "TLS1_2"
  shared_access_key_enabled       = false
  allow_nested_items_to_be_public = false
  tags                            = local.tags
}

resource "azurerm_storage_container" "deploy" {
  name                  = "deployments"
  storage_account_id    = azurerm_storage_account.func.id
  container_access_type = "private"
}

resource "azurerm_service_plan" "api" {
  name                = "asp-${local.name}"
  resource_group_name = local.rg
  location            = local.location
  os_type             = "Linux"
  sku_name            = "FC1"
  tags                = local.tags
}

resource "azurerm_function_app_flex_consumption" "api" {
  name                              = "func-${local.short}-${var.suffix}"
  resource_group_name               = local.rg
  location                          = local.location
  service_plan_id                   = azurerm_service_plan.api.id
  storage_container_type            = "blobContainer"
  storage_container_endpoint        = "${azurerm_storage_account.func.primary_blob_endpoint}${azurerm_storage_container.deploy.name}"
  storage_authentication_type       = "UserAssignedIdentity"
  storage_user_assigned_identity_id = azurerm_user_assigned_identity.api.id
  runtime_name                      = "node"
  runtime_version                   = "22"
  instance_memory_in_mb             = 512
  maximum_instance_count            = 40
  https_only                        = true
  tags                              = local.tags

  # User-assigned: storage, Cosmos DB (exists before the app, so roles can be granted first).
  # System-assigned: resolves the Key Vault references in app_settings (the platform default).
  identity {
    type         = "SystemAssigned, UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.api.id]
  }

  site_config {
    # Set here, not in app_settings: the provider reads it back into this field.
    application_insights_connection_string = local.kv_ref["appinsights-conn"]

    cors {
      allowed_origins     = concat(local.site_origins, ["http://localhost:4321"])
      support_credentials = false
    }
  }

  app_settings = {
    AzureWebJobsStorage__accountName = azurerm_storage_account.func.name
    AzureWebJobsStorage__credential  = "managedidentity"
    AzureWebJobsStorage__clientId    = azurerm_user_assigned_identity.api.client_id
    AZURE_CLIENT_ID                  = azurerm_user_assigned_identity.api.client_id # used by DefaultAzureCredential (Cosmos)

    COSMOS_ENDPOINT  = azurerm_cosmosdb_account.main.endpoint
    COSMOS_DATABASE  = azurerm_cosmosdb_sql_database.main.name
    COSMOS_CONTAINER = azurerm_cosmosdb_sql_container.items.name

    ENTRA_TENANT_ID = data.azurerm_client_config.current.tenant_id
    ENTRA_CLIENT_ID = var.entra_web_client_id

    MEDIA_BUCKET          = local.aws.bucket_name
    MEDIA_REGION          = local.aws.region
    AWS_ACCESS_KEY_ID     = local.kv_ref["aws-access-key-id"]
    AWS_SECRET_ACCESS_KEY = local.kv_ref["aws-secret-access-key"]
    MEDIA_CALLBACK_SECRET = local.kv_ref["media-callback-secret"]
  }

  depends_on = [azurerm_role_assignment.func_storage, azurerm_key_vault_secret.s]
}

# ---- what the API's managed identity may do ----

resource "azurerm_role_assignment" "func_storage" {
  scope                = azurerm_storage_account.func.id
  role_definition_name = "Storage Blob Data Owner"
  principal_id         = azurerm_user_assigned_identity.api.principal_id
}

# Key Vault references are resolved with the app's system-assigned identity.
# Until this role has propagated they show as unresolved; the API deploy
# that follows restarts the app and they resolve.
resource "azurerm_role_assignment" "func_kv" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_function_app_flex_consumption.api.identity[0].principal_id
}

# Cosmos DB data-plane role "Built-in Data Contributor".
resource "azurerm_cosmosdb_sql_role_assignment" "func" {
  resource_group_name = local.rg
  account_name        = azurerm_cosmosdb_account.main.name
  role_definition_id  = "${azurerm_cosmosdb_account.main.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002"
  principal_id        = azurerm_user_assigned_identity.api.principal_id
  scope               = azurerm_cosmosdb_account.main.id
}

# Lets the site owner browse the data in the portal's Data Explorer (keys are disabled).
resource "azurerm_cosmosdb_sql_role_assignment" "admin" {
  count               = var.admin_object_id == "" ? 0 : 1
  resource_group_name = local.rg
  account_name        = azurerm_cosmosdb_account.main.name
  role_definition_id  = "${azurerm_cosmosdb_account.main.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002"
  principal_id        = var.admin_object_id
  scope               = azurerm_cosmosdb_account.main.id
}
