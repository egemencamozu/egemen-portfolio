# Egemen Çamözü — personal site on two clouds

A personal portfolio whose picture is a field of a few thousand points: Egemen’s 3D portrait on the home page, project clusters on Work, network layers in the Lab, a listening ring on Contact. Visitors can drag it, disturb it with the cursor and watch it settle again. Behind it is a small, complete cloud application split across **Microsoft Azure** and **Amazon Web Services**, built entirely with Terraform and deployed by GitHub Actions over OIDC.

> **Demo video:** _add the unlisted YouTube / OneDrive link here_
> **Live site:** _add the URL here_

## Architecture

![Architecture](docs/architecture.png)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
flowchart LR
  subgraph Browser
    V[Visitor]
    A[Admin]
  end

  subgraph Azure
    ENTRA[Entra ID<br/>app registration]
    SWA[Static Web Apps<br/>Astro site, Free plan]
    FN[Functions Flex Consumption<br/>TypeScript API]
    COS[(Cosmos DB<br/>free tier)]
    KV[Key Vault]
    AI[App Insights]
  end

  subgraph AWS
    S3[(S3 private bucket<br/>uploads/ and media/)]
    L[Lambda<br/>image processor]
    SM[Secrets Manager]
  end

  GA4[Google Analytics 4]

  V -->|pages| SWA
  V -->|gtag events| GA4
  V -->|image request, 302 to signed URL| FN
  A -->|MSAL sign-in| ENTRA
  A -->|Bearer token| FN
  A -->|presigned PUT| S3
  FN -->|managed identity| COS
  FN -->|Key Vault references| KV
  FN --> AI
  FN -->|presign with scoped IAM key| S3
  S3 -->|ObjectCreated event| L
  L -->|reads HMAC key| SM
  L -->|writes WebP variants| S3
  L -->|signed callback| FN
```

</details>

### What runs where, and why

| Component | Cloud | Service | Why here |
|---|---|---|---|
| Web interface | Azure | Static Web Apps (Free) | Free hosting, TLS and two custom domains; deploys straight from Actions. |
| Backend API | Azure | Functions, Flex Consumption, Node 22 | Scales to zero; managed identity removes database keys; the Linux Consumption plan retires in 2028, so Flex is the long-term choice. |
| Database | Azure | Cosmos DB for NoSQL, free tier | 1000 RU/s and 25 GB free for the lifetime of the account. Keys are disabled; only the API's identity can read and write. |
| Authentication | Azure | Microsoft Entra ID | Required by the brief. One app registration exposes the `access_as_admin` scope and an `Admin` app role. |
| Secrets | Azure + AWS | Key Vault, Secrets Manager | Each side keeps the secrets its own code uses. App settings only hold Key Vault references and the Lambda only holds the secret's ARN. |
| Object storage | AWS | S3 (private) | Cheap, durable, and its events trigger Lambda natively. Public access is blocked; every read and write uses a short-lived signed URL. |
| Event-driven function | AWS | Lambda (arm64) | Runs on every upload (not on HTTP): makes 480/960/1800 px WebP variants, a dominant colour and a blurred placeholder, then calls the API back. |
| Analytics | Google | GA4 | Page views plus custom events: `portrait_interact`, `project_open`, `contact_submit`, `cv_download`, `upload_image`. |
| IaC | both | Terraform, remote state | `infra/bootstrap`, `infra/aws`, `infra/azure`. State in Azure Blob (Entra auth) and S3 (native lock file). |
| CI/CD | GitHub | Actions + OIDC | PR: build, test, `terraform plan` on both clouds, plan posted on the PR. Merge to main: apply AWS, apply Azure, deploy API, deploy site. |

### How the two clouds talk

1. The admin asks the Azure API for an upload. The API writes a `media` document (status `uploading`) to Cosmos DB and returns an **S3 presigned PUT URL**, signed with a scoped IAM key read from **Key Vault**.
2. The browser uploads straight to the private S3 bucket.
3. The **S3 ObjectCreated event** runs the Lambda. It processes the file and **POSTs a callback to the Azure API**, signed with HMAC-SHA256. The key lives in **Secrets Manager** and, as a copy, in **Key Vault**.
4. The API checks the signature and a 5-minute timestamp window, then marks the media `ready` in Cosmos DB. The admin panel shows the image a moment later.
5. Visitors load images through `/api/media/{id}/{size}`, which redirects to a one-hour signed S3 URL.

## Repository

```
infra/bootstrap   state backends, GitHub OIDC identities, Entra app, resource group (applied once by hand)
infra/aws         S3 bucket, Lambda, Secrets Manager, scoped IAM user
infra/azure       Static Web App, Functions (Flex), Cosmos DB, Key Vault, App Insights, Entra redirect URIs
api/              Azure Functions API (TypeScript)
functions/image-processor/   AWS Lambda (TypeScript + sharp)
web/              Astro site, the neural field (src/lib/field.ts), admin panel (src/lib/admin.ts)
.github/workflows ci.yml (pull requests), deploy.yml (main)
```

## Deploy from scratch

You need: Node 22, Terraform ≥ 1.10, Azure CLI, AWS CLI, GitHub CLI, Git (Git Bash on Windows for the `.sh` scripts).

**0. Budgets first.** In both consoles, create a USD 5 budget with an email alert (see "Created by hand" below).

**1. Sign in locally**

```bash
az login            # account that owns the subscription
aws configure sso   # or: aws configure, with an admin user (not root)
gh auth login
```

**2. Bootstrap (once)**

The GitHub repository must exist first: the OIDC trust on both clouds is tied to its numeric IDs (`owner@owner-id/repo@repo-id`). Get them with `gh api repos/OWNER/REPO --jq '.owner.id, .id'`. If the repository is deleted and recreated, update `github_repo_id` and apply bootstrap again.

```bash
cd infra/bootstrap
cp terraform.tfvars.example terraform.tfvars   # fill in subscription id, GitHub owner and both IDs
terraform init
terraform apply
# move this stack's state into the remote backend:
cp backend.tf.example backend.tf               # put the storage account name from: terraform output azure_state_storage_account
terraform init -migrate-state
cd ../..
./scripts/github-vars.sh                       # writes the IDs into GitHub repository variables
```

**3. Lock files and formatting.** Run `npm install` in `api/`, `functions/image-processor/` and `web/`, and `terraform fmt -recursive infra`. Commit the three `package-lock.json` files and any formatting changes; CI uses `npm ci` and fails on unformatted Terraform.

**4. First deploy.** Push to `main`, or run the **Deploy** workflow by hand. It applies AWS, then Azure (which reads the AWS outputs), then deploys the API and the site. The job summary shows the site URL.

**5. Sign in to `/admin/`** with the same Microsoft account. Bootstrap gave it the `Admin` role.

If the deploy prints a warning that the Lambda callback URL does not match the API, set the repository variable `API_BASE_URL` to the API URL it shows and re-run. (This only happens if Azure assigns the function a non-default hostname.)

### Running locally

```bash
cd web && cp .env.example .env && npm run dev        # http://localhost:4321
cd api && cp local.settings.json.example local.settings.json && npm run build && func start
```

### Tearing down

```bash
cd infra/azure && terraform destroy
cd ../aws && terraform destroy
# bootstrap last, only if you are done for good
```

## Cost

Measured against the free tiers as of November 2026.

| Item | Free allowance | Expected monthly cost |
|---|---|---|
| Static Web Apps, Free plan | hosting, TLS, 100 GB bandwidth | $0 |
| Functions Flex Consumption | 100,000 GB-s/month free grant | $0 |
| Cosmos DB free tier | 1000 RU/s + 25 GB, lifetime | $0 (400 RU/s used) |
| Key Vault | per operation | < $0.01 |
| Storage (function package, state) | — | ~ $0.05 |
| Log Analytics / App Insights | daily cap 0.1 GB | ~ $0 |
| Lambda | 1M requests + 400,000 GB-s always free | $0 |
| S3 | — | ~ $0.01–0.05 |
| Secrets Manager | 1 secret × $0.40 | $0.40 |
| **Total** | | **≈ $0.50 / month** |

A custom domain adds about $10–15 a year.

**Actual cost:** _add screenshots of Azure Cost Management and AWS Billing here (`docs/cost-azure.png`, `docs/cost-aws.png`)._

## Security notes

- No secrets in the repository or its history. GitHub holds only IDs (repository variables) and logs in to both clouds with **OIDC**.
- CI's Azure identity has roles on the app resource group and the state account only, not the subscription. CI's AWS role can only touch resources named `egemen-portfolio-*`.
- Cosmos DB and all storage accounts have **key authentication disabled**; access is through Entra ID identities.
- The API checks every admin request's token: signature (tenant JWKS), issuer, audience, the `access_as_admin` scope and the `Admin` role. The Entra app requires role assignment, so other users in the tenant cannot sign in.
- The contact form has a honeypot, a minimum fill time and a per-IP limit (IPs are stored hashed).
- Sensitive Terraform outputs (the scoped IAM key, the callback secret) live only in the encrypted, private state buckets.

## Created by hand (and why)

| What | Why not Terraform |
|---|---|
| The Azure and AWS accounts, and the Azure for Students subscription | They have to exist before anything can authenticate. |
| USD 5 budget alerts on both accounts | The brief asks for them *before* building anything, so before Terraform could run. |
| The first `terraform apply` of `infra/bootstrap` with local state | Nothing remote exists yet to store state in. It is migrated to the remote backend right afterwards. |
| GitHub repository variables (`scripts/github-vars.sh`) | GitHub configuration, not cloud resources; the script copies them from Terraform outputs. |
| The GA4 property and its measurement ID | Google Analytics is not one of the course's cloud providers. |
| DNS records for the custom domain | They live at the domain registrar. |

## Lessons learned

- **The AWS side moved to a second account.** The first account was closed by AWS pending a review and could no longer be reached, so the project moved to a new account (`922597443734`), still in `eu-north-1`. Because everything is Terraform, the move meant removing the old AWS resources from the bootstrap state, applying again, updating two GitHub variables and running the Deploy workflow; on Azure only the AWS secrets and the media bucket name had to change. S3 bucket names are global and the old ones were still taken, so both buckets now end in the account ID. No files were copied over from the old account. The new account is on the Paid plan.
- **Azure runs in `swedencentral`, with Static Web Apps in `eastus2`.** West Europe refused new customers, first for storage and then for Static Web Apps. Static Web Apps only supports a few regions, so it could not follow the rest to `swedencentral`.
- **A clean Azure install takes two applies.** On a clean environment the first `terraform apply` of `infra/azure` stops at the Function App with an azurerm provider bug ("inconsistent final plan", CORS block count) because the Static Web App hostname is unknown at plan time; running apply again completes it.

## Contribution

| Member | Contribution |
|---|---|
| Egemen Çamözü | Everything: idea and design, front end, API, Lambda, Terraform for both clouds, CI/CD, documentation and video. |

## What I would improve

- Render project and note pages at build time (rebuild on publish) for better SEO, instead of loading them in the browser.
- Replace the scoped IAM access key with cross-cloud workload identity federation (Entra token → AWS `AssumeRoleWithWebIdentity`), so no long-lived key exists at all.
- Put CloudFront in front of the media bucket for caching at the edge.
- Generate the portrait from a real 3D scan (`web/public/portrait.json`).
