# After the first `terraform apply`, rename this file to backend.tf, fill in
# the storage account name from `terraform output azure_state_storage_account`
# and run:  terraform init -migrate-state
# The bootstrap state then lives next to the Azure stack's state, remotely.

terraform {
  backend "azurerm" {
    resource_group_name  = "rg-egemen-portfolio-tfstate"
    storage_account_name = "stegptf60z15"
    container_name       = "tfstate"
    key                  = "bootstrap/terraform.tfstate"
    use_azuread_auth     = true
  }
}
