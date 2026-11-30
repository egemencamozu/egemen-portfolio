output "suffix" {
  value = local.suffix
}

output "azure_tenant_id" {
  value = data.azurerm_client_config.current.tenant_id
}

output "azure_subscription_id" {
  value = var.azure_subscription_id
}

output "azure_location" {
  value = var.location
}

output "azure_ci_client_id" {
  description = "Client ID GitHub Actions logs in with (OIDC)."
  value       = azuread_application.ci.client_id
}

output "azure_resource_group" {
  value = azurerm_resource_group.app.name
}

output "azure_state_resource_group" {
  value = azurerm_resource_group.state.name
}

output "azure_state_storage_account" {
  value = azurerm_storage_account.state.name
}

output "entra_web_client_id" {
  description = "Client ID of the admin-panel app registration (public, goes into the front-end build)."
  value       = azuread_application.web.client_id
}

output "entra_web_application_id" {
  description = "Resource ID (/applications/<object-id>) used by infra/azure to manage redirect URIs."
  value       = azuread_application.web.id
}

output "aws_region" {
  value = var.aws_region
}

output "aws_ci_role_arn" {
  value = aws_iam_role.ci.arn
}

output "aws_state_bucket" {
  value = aws_s3_bucket.state.bucket
}

output "admin_object_id" {
  description = "Your Entra object ID; the Azure stack gives it data access to Cosmos DB (Data Explorer in the portal)."
  value       = data.azuread_client_config.current.object_id
}
