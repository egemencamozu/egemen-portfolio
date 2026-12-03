data "aws_caller_identity" "current" {}

# ---------- Terraform state (AWS stack) ----------
# S3 native locking (use_lockfile) replaces the old DynamoDB lock table.

# S3 names are global, so the account ID keeps them unique if the project
# ever moves to another AWS account.
resource "aws_s3_bucket" "state" {
  bucket = "${local.project}-tfstate-${local.suffix}-${local.acct}"
}

resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    id     = "old-state-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }
}

# ---------- GitHub Actions identity (OIDC) ----------

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "ci_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values = [
        "repo:${local.repo}:ref:refs/heads/main",
        "repo:${local.repo}:pull_request",
      ]
    }
  }
}

resource "aws_iam_role" "ci" {
  name                 = "${local.project}-github-ci"
  assume_role_policy   = data.aws_iam_policy_document.ci_trust.json
  max_session_duration = 3600
}

# Least privilege: CI can only touch resources whose names start with the
# project prefix.
locals {
  acct = data.aws_caller_identity.current.account_id
  pfx  = local.project
}

data "aws_iam_policy_document" "ci" {
  statement {
    sid     = "ProjectBuckets"
    actions = ["s3:*"]
    resources = [
      "arn:aws:s3:::${local.pfx}-*",
      "arn:aws:s3:::${local.pfx}-*/*",
    ]
  }

  statement {
    sid       = "ProjectLambdas"
    actions   = ["lambda:*"]
    resources = ["arn:aws:lambda:${var.aws_region}:${local.acct}:function:${local.pfx}-*"]
  }

  statement {
    sid = "ProjectRolesAndUsers"
    actions = [
      "iam:GetRole", "iam:CreateRole", "iam:DeleteRole", "iam:UpdateRole", "iam:TagRole", "iam:UntagRole",
      "iam:ListRoleTags", "iam:UpdateAssumeRolePolicy", "iam:PassRole",
      "iam:PutRolePolicy", "iam:GetRolePolicy", "iam:DeleteRolePolicy", "iam:ListRolePolicies",
      "iam:AttachRolePolicy", "iam:DetachRolePolicy", "iam:ListAttachedRolePolicies", "iam:ListInstanceProfilesForRole",
      "iam:GetUser", "iam:CreateUser", "iam:DeleteUser", "iam:TagUser", "iam:UntagUser", "iam:ListUserTags",
      "iam:PutUserPolicy", "iam:GetUserPolicy", "iam:DeleteUserPolicy", "iam:ListUserPolicies",
      "iam:ListAttachedUserPolicies", "iam:ListGroupsForUser",
      "iam:CreateAccessKey", "iam:DeleteAccessKey", "iam:ListAccessKeys",
    ]
    resources = [
      "arn:aws:iam::${local.acct}:role/${local.pfx}-*",
      "arn:aws:iam::${local.acct}:user/${local.pfx}-*",
    ]
  }

  statement {
    sid       = "ProjectSecrets"
    actions   = ["secretsmanager:*"]
    resources = ["arn:aws:secretsmanager:${var.aws_region}:${local.acct}:secret:${local.pfx}-*"]
  }

  statement {
    sid     = "ProjectLogs"
    actions = ["logs:*"]
    resources = [
      "arn:aws:logs:${var.aws_region}:${local.acct}:log-group:/aws/lambda/${local.pfx}-*",
      "arn:aws:logs:${var.aws_region}:${local.acct}:log-group:/aws/lambda/${local.pfx}-*:*",
    ]
  }

  statement {
    sid       = "Describe"
    actions   = ["logs:DescribeLogGroups", "secretsmanager:ListSecrets", "lambda:GetAccountSettings"]
    resources = ["*"]
  }
}

resource "aws_iam_role_policy" "ci" {
  name   = "deploy-project-resources"
  role   = aws_iam_role.ci.id
  policy = data.aws_iam_policy_document.ci.json
}
