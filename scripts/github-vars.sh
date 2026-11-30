#!/usr/bin/env bash
# Copies the bootstrap stack's outputs into GitHub repository variables
# (Settings > Secrets and variables > Actions > Variables). None of these are
# secrets: they are IDs and names. Requires the GitHub CLI (gh auth login).
set -euo pipefail
cd "$(dirname "$0")/../infra/bootstrap"

o() { terraform output -raw "$1"; }
set_var() { gh variable set "$1" --body "$2" >/dev/null && echo "  $1 = $2"; }

echo "Setting GitHub Actions variables:"
set_var SUFFIX                      "$(o suffix)"
set_var AZURE_TENANT_ID             "$(o azure_tenant_id)"
set_var AZURE_SUBSCRIPTION_ID       "$(o azure_subscription_id)"
set_var AZURE_CLIENT_ID             "$(o azure_ci_client_id)"
set_var AZURE_STATE_STORAGE_ACCOUNT "$(o azure_state_storage_account)"
set_var ENTRA_WEB_CLIENT_ID         "$(o entra_web_client_id)"
set_var ENTRA_WEB_APPLICATION_ID    "$(o entra_web_application_id)"
set_var AWS_REGION                  "$(o aws_region)"
set_var AWS_ROLE_ARN                "$(o aws_ci_role_arn)"
set_var AWS_STATE_BUCKET            "$(o aws_state_bucket)"
set_var ADMIN_OBJECT_ID             "$(o admin_object_id)"

echo
echo "Still to set by hand when you have them:"
echo "  GA_MEASUREMENT_ID   your GA4 measurement id (G-XXXXXXXXXX)"
echo "  CUSTOM_DOMAINS      e.g. [\"egemencamozu.dev\"]  (optional)"
echo "  SITE_URL            e.g. https://egemencamozu.dev (optional)"
