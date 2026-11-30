variable "azure_subscription_id" {
  type = string
}

variable "suffix" {
  description = "Shared random suffix from the bootstrap stack."
  type        = string
}

variable "resource_group_name" {
  type    = string
  default = "rg-egemen-portfolio"
}

variable "static_web_app_location" {
  description = "Static Web Apps exists in fewer regions than other services."
  type        = string
  default     = "westeurope"
}

variable "entra_web_client_id" {
  description = "Client ID of the admin app registration (bootstrap output)."
  type        = string
}

variable "entra_web_application_id" {
  description = "Resource ID /applications/<object-id> of the admin app registration (bootstrap output)."
  type        = string
}

variable "aws_state_bucket" {
  description = "S3 bucket holding the AWS stack's state (bootstrap output)."
  type        = string
}

variable "aws_region" {
  type    = string
  default = "eu-central-1"
}

variable "custom_domains" {
  description = "Custom domains for the site, e.g. [\"egemencamozu.dev\"]. Leave empty until DNS is ready."
  type        = list(string)
  default     = []
}

locals {
  name  = "egemen-portfolio"
  short = "egp"
  tags = {
    project    = local.name
    managed_by = "terraform"
    stack      = "azure"
  }
}

variable "admin_object_id" {
  description = "Entra object ID of the site owner, given data access to Cosmos DB so the portal's Data Explorer works. Empty to skip."
  type        = string
  default     = ""
}
