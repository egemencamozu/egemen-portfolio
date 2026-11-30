# Entra ID app registration for the admin panel.
# One registration acts as both the SPA (MSAL in the browser) and the API
# it calls: the browser asks for api://<client-id>/access_as_admin and the
# Azure Functions API validates that token (issuer, audience, scope, role).

data "azuread_client_config" "current" {}

resource "random_uuid" "scope_admin" {}
resource "random_uuid" "role_admin" {}

resource "azuread_application" "web" {
  display_name     = "${local.project}-web"
  sign_in_audience = "AzureADMyOrg"
  # CI must own the app to keep its redirect URIs in sync with the
  # Static Web App hostname (Application.ReadWrite.OwnedBy below).
  owners = [
    data.azuread_client_config.current.object_id,
    azuread_service_principal.ci.object_id,
  ]

  api {
    requested_access_token_version = 2

    oauth2_permission_scope {
      id                         = random_uuid.scope_admin.result
      value                      = "access_as_admin"
      type                       = "User"
      enabled                    = true
      admin_consent_display_name = "Manage the portfolio"
      admin_consent_description  = "Create and edit projects and notes, upload files and read messages."
      user_consent_display_name  = "Manage the portfolio"
      user_consent_description   = "Create and edit projects and notes, upload files and read messages."
    }
  }

  app_role {
    id                   = random_uuid.role_admin.result
    value                = "Admin"
    display_name         = "Admin"
    description          = "Can use the admin panel."
    allowed_member_types = ["User"]
    enabled              = true
  }

  # Redirect URIs and the identifier URI are managed by separate resources
  # (here and in infra/azure), so the application itself ignores them.
  lifecycle {
    ignore_changes = [single_page_application, identifier_uris]
  }
}

resource "azuread_application_identifier_uri" "web" {
  application_id = azuread_application.web.id
  identifier_uri = "api://${azuread_application.web.client_id}"
}

resource "azuread_service_principal" "web" {
  client_id                    = azuread_application.web.client_id
  app_role_assignment_required = true # only users given the Admin role can sign in
  owners                       = [data.azuread_client_config.current.object_id]
}

# Give the person running bootstrap (you) the Admin role.
resource "azuread_app_role_assignment" "me_admin" {
  app_role_id         = random_uuid.role_admin.result
  principal_object_id = data.azuread_client_config.current.object_id
  resource_object_id  = azuread_service_principal.web.object_id
}

# Let CI update apps it owns (only the web app above) - nothing else in the directory.
data "azuread_service_principal" "msgraph" {
  client_id = "00000003-0000-0000-c000-000000000000"
}

resource "azuread_app_role_assignment" "ci_graph" {
  app_role_id         = data.azuread_service_principal.msgraph.app_role_ids["Application.ReadWrite.OwnedBy"]
  principal_object_id = azuread_service_principal.ci.object_id
  resource_object_id  = data.azuread_service_principal.msgraph.object_id
}
