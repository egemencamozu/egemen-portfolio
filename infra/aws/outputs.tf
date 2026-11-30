# Read by infra/azure through terraform_remote_state.

output "bucket_name" {
  value = aws_s3_bucket.media.bucket
}

output "region" {
  value = var.aws_region
}

output "lambda_name" {
  value = aws_lambda_function.processor.function_name
}

output "callback_url" {
  value = aws_lambda_function.processor.environment[0].variables.CALLBACK_URL
}

output "api_access_key_id" {
  value     = aws_iam_access_key.api.id
  sensitive = true
}

output "api_secret_access_key" {
  value     = aws_iam_access_key.api.secret
  sensitive = true
}

output "callback_secret" {
  value     = random_password.callback.result
  sensitive = true
}
