# Notes for Claude Code

Personal portfolio of Egemen Çamözü + a university multi-cloud term project (deadline 13 Dec 2026).
The grade is about the cloud architecture; the site itself must also look exceptional.

## Layout
- `infra/bootstrap` — applied by hand once (local state, then migrated). Creates state backends, GitHub OIDC identities, Entra app registration, resource group.
- `infra/aws` — S3 media bucket, Lambda image processor, Secrets Manager, scoped IAM user. Backend: S3 with `use_lockfile`.
- `infra/azure` — Static Web App, Functions Flex Consumption, Cosmos DB free tier, Key Vault, App Insights. Reads AWS outputs via `terraform_remote_state`. Backend: azurerm with Entra auth.
- `api/` — Azure Functions v4 Node programming model, TypeScript, ESM. Routes must not start with `admin` (reserved) — admin routes are `manage/*`.
- `functions/image-processor/` — Lambda, Node 22 arm64, sharp. `npm run build` → `dist/function.zip`.
- `web/` — Astro 5 static site. `src/lib/field.ts` is the point-cloud renderer; the canvas persists across pages (`transition:persist`) and each page sets its shape with `data-field*` attributes on `<main>`.

## Commands
- API: `cd api && npm test` (tsc + node:test)
- Lambda: `cd functions/image-processor && npm run typecheck && npm run build`
- Web: `cd web && npm run dev` / `npm run build`
- Terraform AWS: `terraform -chdir=infra/aws init -backend-config="bucket=<AWS_STATE_BUCKET>" -backend-config="region=eu-central-1"`
- Terraform Azure: `terraform -chdir=infra/azure init -backend-config="storage_account_name=<AZURE_STATE_STORAGE_ACCOUNT>"`
- Both stacks need TF_VAR_* values; see the `env:` block of `.github/workflows/deploy.yml`. Apply order: AWS, then Azure.

## Rules
- Run `terraform fmt -recursive infra` before committing; CI checks it.
- Never commit secrets, tfvars, state or `local.settings.json`. GitHub holds only IDs as repository variables.
- Visible copy on the site stays plain and non-technical; technical detail belongs in the Lab notes.
- Keep everything on free tiers. Do not add NAT gateways, VMs, AKS, API Management, Front Door or paid SKUs.
