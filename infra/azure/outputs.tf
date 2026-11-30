output "function_app_name" {
  value = azurerm_function_app_flex_consumption.api.name
}

output "api_base_url" {
  description = "If this differs from the AWS stack's callback_url, set TF_VAR_api_base_url for the AWS stack."
  value       = "https://${azurerm_function_app_flex_consumption.api.default_hostname}"
}

output "static_web_app_name" {
  value = azurerm_static_web_app.site.name
}

output "site_url" {
  value = "https://${azurerm_static_web_app.site.default_host_name}"
}

output "key_vault_name" {
  value = azurerm_key_vault.main.name
}

output "cosmos_account" {
  value = azurerm_cosmosdb_account.main.name
}

output "tenant_id" {
  value = data.azurerm_client_config.current.tenant_id
}
