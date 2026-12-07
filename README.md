# Cozeva Automation Playwright

Playwright automation tests for the ReportsHub.

## Prerequisites

- Node.js LTS (npm is included)

You do not need to install Playwright or TypeScript globally. The project installs its local tooling from `package-lock.json`.

## Setup

Clone the repository and install dependencies:

```powershell
git clone https://github.com/CozevaQA/ReportsHubAutomation_Playwright.git
cd ReportsHubAutomation_Playwright
npm ci
```

Create a local `.env` file from the template:

```powershell
Copy-Item .env.example .env
```

Edit `.env` and replace the placeholders with your own test environment values. The test configuration requires:

- `environment` — environment name; defaults to `Stage`
- `<environment>_URL` — for example, `Stage_URL` when `environment=Stage`
- `CSUser`
- `CS2Password`
- `Customer`
- `Ref_RM`
- `signature`

Optional report settings are also listed in `.env.example`. Do not commit `.env` or real credentials.

Install the Chromium browser used by the tests:

```powershell
npx playwright install chromium
```

## Run tests

Run the Reports Hub test:

```powershell
npm run test:reports-hub
```

The test runs with a visible browser. On the first run, the configured authentication setup logs in and saves local browser state. Generated authentication state is not meant to be committed.

View the Playwright HTML report after a test run:

```powershell
npx playwright show-report
```

## Generate and email reports

Generate the custom HTML report after running tests:

```powershell
npm run report:generate
```

To email the generated report:

```powershell
npm run email:report
```

Generated reports and test results are written locally and excluded from Git.

## Continuous integration

GitHub Actions is configured in `.github/workflows/playwright.yml` for manual runs from the repository's **Actions** tab. It does not run automatically on pushes or pull requests. The workflow needs the required test environment values and a CI-compatible browser mode before the test job can run successfully.
