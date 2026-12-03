data "aws_caller_identity" "current" {}

# =====================================================================
# Object storage: private bucket for uploads and processed media
#   uploads/<mediaId>/<file>   originals, written by the browser via a presigned PUT
#   media/<mediaId>/<variant>  derived files, written by the Lambda
# =====================================================================

# S3 names are global, so the account ID keeps them unique if the project
# ever moves to another AWS account.
resource "aws_s3_bucket" "media" {
  bucket = "${local.name}-media-${var.suffix}-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "media" {
  bucket                  = aws_s3_bucket.media.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "media" {
  bucket = aws_s3_bucket.media.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "media" {
  bucket = aws_s3_bucket.media.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# Browsers upload and download with short-lived presigned URLs, so CORS can
# allow any origin: without a valid signature every request is refused.
resource "aws_s3_bucket_cors_configuration" "media" {
  bucket = aws_s3_bucket.media.id
  cors_rule {
    allowed_methods = ["PUT", "GET", "HEAD"]
    allowed_origins = ["*"]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3600
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "media" {
  bucket = aws_s3_bucket.media.id
  rule {
    id     = "abort-multipart"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}

# =====================================================================
# Secret shared with the Azure API: signs the Lambda's callback
# =====================================================================

resource "random_password" "callback" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "callback" {
  name                    = "${local.name}-media-callback-${var.suffix}"
  description             = "HMAC key the image processor uses to sign callbacks to the Azure API"
  recovery_window_in_days = 0 # allows terraform destroy + recreate during the course
}

resource "aws_secretsmanager_secret_version" "callback" {
  secret_id     = aws_secretsmanager_secret.callback.id
  secret_string = random_password.callback.result
}

# =====================================================================
# Serverless function: runs on every upload (S3 ObjectCreated event)
# =====================================================================

resource "aws_cloudwatch_log_group" "processor" {
  name              = "/aws/lambda/${local.name}-image-processor"
  retention_in_days = 14
}

data "aws_iam_policy_document" "lambda_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "processor" {
  name               = "${local.name}-image-processor"
  assume_role_policy = data.aws_iam_policy_document.lambda_trust.json
}

data "aws_iam_policy_document" "processor" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.media.arn}/uploads/*"]
  }
  statement {
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.media.arn}/media/*"]
  }
  statement {
    actions   = ["secretsmanager:GetSecretValue"]
    resources = [aws_secretsmanager_secret.callback.arn]
  }
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.processor.arn}:*"]
  }
}

resource "aws_iam_role_policy" "processor" {
  name   = "process-media"
  role   = aws_iam_role.processor.id
  policy = data.aws_iam_policy_document.processor.json
}

resource "aws_lambda_function" "processor" {
  function_name    = "${local.name}-image-processor"
  role             = aws_iam_role.processor.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = var.lambda_zip
  source_code_hash = filebase64sha256(var.lambda_zip)
  memory_size      = 1024
  timeout          = 30

  environment {
    variables = {
      BUCKET       = aws_s3_bucket.media.bucket
      CALLBACK_URL = "${local.api_base_url}/api/internal/media-processed"
      SECRET_ARN   = aws_secretsmanager_secret.callback.arn # the value itself is never in settings
    }
  }

  logging_config {
    log_format = "JSON"
    log_group  = aws_cloudwatch_log_group.processor.name
  }

  depends_on = [aws_iam_role_policy.processor]
}

resource "aws_lambda_permission" "s3" {
  statement_id   = "AllowS3Invoke"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.processor.function_name
  principal      = "s3.amazonaws.com"
  source_arn     = aws_s3_bucket.media.arn
  source_account = data.aws_caller_identity.current.account_id
}

resource "aws_s3_bucket_notification" "media" {
  bucket = aws_s3_bucket.media.id
  lambda_function {
    lambda_function_arn = aws_lambda_function.processor.arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "uploads/"
  }
  depends_on = [aws_lambda_permission.s3]
}

# =====================================================================
# Narrow IAM user for the Azure API: presign uploads and downloads only.
# Its key is copied into Azure Key Vault by infra/azure.
# =====================================================================

resource "aws_iam_user" "api" {
  name = "${local.name}-azure-api"
}

data "aws_iam_policy_document" "api" {
  statement {
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.media.arn}/uploads/*"]
  }
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.media.arn}/uploads/*", "${aws_s3_bucket.media.arn}/media/*"]
  }
}

resource "aws_iam_user_policy" "api" {
  name   = "presign-media"
  user   = aws_iam_user.api.name
  policy = data.aws_iam_policy_document.api.json
}

resource "aws_iam_access_key" "api" {
  user = aws_iam_user.api.name
}
