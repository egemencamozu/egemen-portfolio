# Egemen Çamözü — personal site on two clouds

Live site: https://gentle-smoke-0b3b48c0f.8.azurestaticapps.net

Demo video: https://youtu.be/9i2Hx1kP85o

A personal portfolio whose picture is a field of a few thousand points: Egemen’s 3D portrait on the home page, project clusters on Work, network layers in the Lab, a listening ring on Contact. Visitors can drag it, disturb it with the cursor and watch it settle again. Behind it is a small, complete cloud application split across **Microsoft Azure** and **Amazon Web Services**, built with Terraform and deployed by GitHub Actions over OIDC.

## Architecture

![Architecture](docs/architecture.png)

<details><summary>Diagram source (Mermaid)</summary>

```mermaid
flowchart LR
  subgraph Browser
    V[Visitor]
    A[Admin]
  end

  subgraph AZ["Azure · swedencentral"]
    ENTRA[Entra ID, global<br/>egemen-portfolio-web]
    SWA[Static Web Apps, eastus2<br/>swa-egemen-portfolio]
    FN[Functions Flex Consumption<br/>func-egp-60z15]
    COS[(Cosmos DB free tier<br/>cosmos-egp-60z15)]
    KV[Key Vault<br/>kv-egp-60z15]
    AI[App Insights<br/>appi-egemen-portfolio]
  end

  subgraph AW["AWS · eu-north-1"]
    S3[(S3 private bucket<br/>egemen-portfolio-media-<br/>60z15-922597443734)]
    L[Lambda<br/>egemen-portfolio-<br/>image-processor]
    SM[Secrets Manager<br/>egemen-portfolio-<br/>media-callback-60z15]
  end

  GA4[Google Analytics 4]
  GH[GitHub Actions]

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
  GH -.->|OIDC: Terraform, API, site| AZ
  GH -.->|OIDC: Terraform| AW
```

</details>

### What runs where, and why

Azure serves every request and handles identity and data. AWS stores the files and does the work that a new file triggers, because S3 events start a Lambda natively.

| Component | Cloud and region | Service (name) | Why here |
|---|---|---|---|
| Web interface | Azure, `eastus2` | Static Web Apps, Free (`swa-egemen-portfolio`) | Free hosting and TLS; deploys straight from Actions. |
| Backend API | Azure, `swedencentral` | Functions, Flex Consumption, Node 22 (`func-egp-60z15`) | Scales to zero; managed identity removes database keys; the Linux Consumption plan retires in 2028, so Flex is the long-term choice. |
| Database | Azure, `swedencentral` | Cosmos DB for NoSQL, free tier (`cosmos-egp-60z15`) | 1000 RU/s and 25 GB free for the lifetime of the account. Keys are disabled; access is through Entra ID identities. |
| Authentication | Azure, global (tenant) | Microsoft Entra ID (`egemen-portfolio-web`) | Required by the brief. One app registration exposes the `access_as_admin` scope and an `Admin` app role. |
| Secrets | Azure and AWS | Key Vault (`kv-egp-60z15`), Secrets Manager (`egemen-portfolio-media-callback-60z15`) | Each side keeps the secrets its own code uses. App settings hold only Key Vault references and the Lambda holds only the secret's ARN. |
| Monitoring | Azure, `swedencentral`; AWS, `eu-north-1` | App Insights and Log Analytics; CloudWatch Logs | Built into each platform. Daily cap of 0.1 GB on Azure, 14-day retention on AWS. |
| Object storage | AWS, `eu-north-1` | S3, private (`egemen-portfolio-media-60z15-922597443734`) | Cheap, durable, and its events trigger Lambda. Public access is blocked; every read and write uses a short-lived signed URL. |
| Event-driven function | AWS, `eu-north-1` | Lambda, Node 22, arm64 (`egemen-portfolio-image-processor`) | Runs on every upload (not on HTTP): makes 480/960/1800 px WebP variants, a dominant colour and a blurred placeholder, then calls the API back. |
| Terraform state | Azure and AWS | Blob Storage (`stegptf60z15`), S3 (`egemen-portfolio-tfstate-60z15-922597443734`) | Each cloud's state stays in that cloud: Entra ID auth on Azure, native lock file on S3. |
| Analytics | Google | GA4 | Page views plus custom events: `portrait_interact`, `project_open`, `contact_submit`, `cv_download`, `upload_image`. |
| CI/CD | GitHub | Actions with OIDC | Pull request: build, test, `terraform plan` on both clouds, plan posted on the PR. Merge to `main`: apply AWS, apply Azure, deploy API, deploy site. |

### How the two clouds talk

1. The admin asks the Azure API for an upload. The API writes a `media` document (status `uploading`) to Cosmos DB and returns an **S3 presigned PUT URL**, signed with a scoped IAM key read from **Key Vault**.
2. The browser uploads straight to the private S3 bucket.
3. The **S3 ObjectCreated event** runs the Lambda. It processes the file and **POSTs a callback to the Azure API**, signed with HMAC-SHA256. The key lives in **Secrets Manager** and, as a copy, in **Key Vault**.
4. The API checks the signature and a 5-minute timestamp window, then marks the media `ready` in Cosmos DB. The admin panel shows the image a moment later.
5. Visitors load images through `/api/media/{id}/{size}`, which redirects to a one-hour signed S3 URL.

## Repository

```
infra/bootstrap   state backends, GitHub OIDC identities, Entra app, resource group (applied by hand)
infra/aws         S3 bucket, Lambda, Secrets Manager, scoped IAM user
infra/azure       Static Web App, Functions (Flex), Cosmos DB, Key Vault, App Insights, Entra redirect URIs
api/              Azure Functions API (TypeScript)
functions/image-processor/   AWS Lambda (TypeScript + sharp)
web/              Astro site, the neural field (src/lib/field.ts), admin panel (src/lib/admin.ts)
scripts/          copies bootstrap outputs into GitHub repository variables
docs/             architecture diagram and cost screenshots
.github/workflows ci.yml (pull requests), deploy.yml (main)
```

## Deploy from scratch

You need: an Azure subscription, an AWS account, a GitHub repository holding this code, Node 22, Terraform ≥ 1.10, Azure CLI, AWS CLI, GitHub CLI and Git (Git Bash on Windows for the `.sh` scripts).

**0. Protect the accounts first**

- Turn on MFA for the AWS root user and do not give it access keys.
- Create an IAM user for yourself (here `egemen-admin`, with `AdministratorAccess`) and an access key for it.
- Create a **$2 monthly budget** with an email alert in both AWS and Azure.

**1. Sign in locally**

```bash
az login                          # the account that owns the subscription
aws configure --profile egemen    # the access key of your IAM user
export AWS_PROFILE=egemen         # PowerShell: $env:AWS_PROFILE = "egemen"
gh auth login
```

**2. Bootstrap (by hand, once)**

The GitHub repository must exist first: the OIDC trust on both clouds uses its immutable subject, `owner@owner-id/repo@repo-id`. Get the two numbers with `gh api repos/OWNER/REPO --jq '.owner.id, .id'`. If the repository is deleted and recreated, update `github_repo_id` and apply bootstrap again.

```bash
cd infra/bootstrap
cp terraform.tfvars.example terraform.tfvars   # subscription id, GitHub owner, github_owner_id, github_repo_id
rm backend.tf                                  # the committed file points at this project's state account
terraform init                                 # local state for the first apply
terraform apply
cp backend.tf.example backend.tf               # set storage_account_name to: terraform output -raw azure_state_storage_account
terraform init -migrate-state                  # move this state into Azure Blob Storage
cd ../..
```

Besides the state backends, OIDC identities, Entra app and resource group, bootstrap does two things the Azure stack depends on: it registers the `Microsoft.App` resource provider (needed by Flex Consumption and not registered automatically), and it gives you **Key Vault Secrets Officer** on the resource group (being Owner is not enough to write secrets into an RBAC vault).

**3. GitHub repository variables** (IDs and names only, no secrets)

```bash
./scripts/github-vars.sh                                   # copies the bootstrap outputs
gh variable set GA_MEASUREMENT_ID --body "G-XXXXXXXXXX"    # from your GA4 property
```

Optional: `CUSTOM_DOMAINS`, `SITE_URL`, `API_BASE_URL`.

**4. First deploy.** Push to `main`, or run `gh workflow run deploy.yml`. It applies AWS, then Azure (which reads the AWS outputs), then deploys the API and the site. The job summary shows the site URL.

- On a clean environment the Azure apply can stop at the Function App with an "inconsistent final plan" error about CORS. This is a provider bug: run the workflow again and it completes.
- If the deploy warns that the Lambda callback URL does not match the API, set the repository variable `API_BASE_URL` to the API URL it shows and run again. (This only happens if Azure assigns the function a non-default hostname.)

**5. Sign in to `/admin/`** with the same Microsoft account (bootstrap gave it the `Admin` role) and upload an image. It appears once the Lambda has processed it, which exercises both clouds.

**Deploying without the Lambda.** `gh workflow run deploy.yml -f skip_aws=true` skips the Lambda package, the AWS apply and the callback check; it was added while Lambda was blocked on the first AWS account. It still signs in to AWS and reads the AWS state, so the bucket, IAM key and callback secret must already exist.

### Running locally

```bash
cd web && cp .env.example .env && npm run dev        # http://localhost:4321
cd api && cp local.settings.json.example local.settings.json && npm run build && func start   # needs Azure Functions Core Tools
```

### Tearing down

Initialise each stack with the same backend settings and `TF_VAR_*` values as `deploy.yml`, empty the media bucket, then destroy Azure before AWS (the Azure stack reads the AWS state):

```bash
aws s3 rm s3://<media-bucket> --recursive
terraform -chdir=infra/azure destroy
terraform -chdir=infra/aws destroy
# bootstrap last, only if you are done for good
```

## Cost

### Estimate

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

### Actual

**Actual cost (8 Dec 2026): Azure $0.00, AWS $0.05 (Secrets Manager)**

The Azure portal shows this as "< $0.01" (storage and Key Vault operations). The AWS figure is for the current account, in use since 4 December. Both clouds have a $2 monthly budget alert.

![Azure actual cost](docs/cost-azure.png)

![AWS actual cost](docs/cost-aws.png)

## Security notes

- No secrets in the repository or its history (full history scanned with gitleaks on 8 December 2026: no leaks found). GitHub holds only IDs, as repository variables, and logs in to both clouds with **OIDC**.
- CI's Azure identity has roles on the app resource group and the state account only, not the subscription, and can edit only the app registration it owns. CI's AWS role can change only resources named `egemen-portfolio-*` (plus three read-only list calls).
- Cosmos DB and both Azure storage accounts have **key authentication disabled**; access is through Entra ID identities.
- The API checks every admin request's token: signature (tenant JWKS), issuer, audience, the `access_as_admin` scope and the `Admin` role. The Entra app requires role assignment, so other users in the tenant cannot sign in.
- The contact form has a honeypot, a minimum fill time and a per-IP limit (IPs are stored hashed).
- Sensitive Terraform values (the scoped IAM key, the callback secret) are kept in the private, encrypted remote state and in the two secret stores.

## Created by hand (and why)

| What | Why by hand |
|---|---|
| The Azure account and Azure for Students subscription, the AWS account, the GitHub repository | They have to exist before anything can authenticate. |
| Budget alerts: AWS $2/month, Azure $2/month | The cost guard has to be in place before the first resource is created. |
| MFA on the AWS root user | The root sign-in has to be protected before any automation uses the account. |
| The `egemen-admin` IAM user and its access key | Bootstrap needs an AWS identity to run with before Terraform has created any. CI does not use this key. |
| The first `terraform apply` of `infra/bootstrap`, with local state, then the state migration | Nothing remote exists yet to hold state, and CI deliberately lacks the rights to create app registrations and grant roles. |
| GitHub repository variables (`scripts/github-vars.sh` and `GA_MEASUREMENT_ID`) | GitHub configuration, not cloud resources; they hold only IDs and names. |
| The GA4 property and its measurement ID | Google Analytics is not one of the two clouds managed here. |
| AWS account migration: `terraform state rm` of the old account's resources in the bootstrap state, then re-apply and update two variables | The old account was unreachable, so Terraform could neither refresh nor destroy what it had recorded there. |

## Lessons learned

- **An account can disappear.** The first AWS account was closed pending review. The project moved to a new account (`922597443734`) and only the AWS part was bootstrapped again; Azure stayed and received the new AWS keys and bucket name. S3 names are global and the old ones were still taken, so bucket names now end in the account ID. No files were copied over.
- **"New AWS experience" region lock.** The first account was locked by an AWS-managed service control policy to `eu-north-1`, `us-east-1` and `us-west-2`. That is why the AWS side is in `eu-north-1`.
- **Azure West Europe was not accepting new customers**, first for storage and then for Static Web Apps. Everything runs in `swedencentral` except the Static Web App, which is only offered in a few regions and runs in `eastus2`.
- **GitHub's immutable OIDC subject claims** include numeric owner and repository IDs. Trust rules written with names only do not match.
- **azurerm CORS bug.** On a clean environment the first Azure apply fails with "inconsistent final plan" (CORS block count) because the Static Web App hostname is unknown at plan time. A second apply completes it.
- **Perpetual diffs.** The App Insights connection string belongs in `site_config`, not `app_settings`; the Static Web App's `repository_url` and `repository_branch` are set on Azure's side and are now ignored.
- **The Lambda zip is not reproducible.** Every build gets a new hash, so the AWS plan shows one Lambda change and every deploy uploads the code again, even with no source change. Harmless, not fixed yet.

## Contribution

| Member | Contribution |
|---|---|
| Egemen Çamözü | Everything: idea, design, front end, API, Lambda, Terraform for both clouds, CI/CD, documentation and video. |

AI assistants (Claude) were used to help write code, infrastructure and documentation.

## What I would improve

- Render project and note pages at build time (rebuild on publish) for better SEO, instead of loading them in the browser.
- Replace the scoped IAM access key with cross-cloud workload identity federation (Entra token → AWS `AssumeRoleWithWebIdentity`), so the API needs no long-lived key at all.
- Package the Lambda reproducibly (fixed timestamps and file order, locked `sharp` version) so plans show only real changes.
- Put CloudFront in front of the media bucket for caching at the edge.
- Generate the portrait from a real 3D scan (`web/public/portrait.json`).
