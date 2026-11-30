variable "suffix" {
  description = "Shared random suffix from the bootstrap stack."
  type        = string
}

variable "aws_region" {
  type    = string
  default = "eu-central-1"
}

variable "api_base_url" {
  description = "Base URL of the Azure Functions API the Lambda reports back to. Empty = derived from the function app name."
  type        = string
  default     = ""
}

variable "lambda_zip" {
  description = "Path to the packaged image-processor Lambda (built by functions/image-processor/scripts/package.sh)."
  type        = string
  default     = "../../functions/image-processor/dist/function.zip"
}

locals {
  name         = "egemen-portfolio"
  api_base_url = var.api_base_url != "" ? var.api_base_url : "https://func-egp-${var.suffix}.azurewebsites.net"
}
