# WalletWise AI

A personal finance management and AI-assisted financial coaching application, built with React, Node.js, Express, PostgreSQL and Prisma.

WalletWise brings financial records, planning tools and contextual insights together in one application. This project is under active development and is intended as a software engineering portfolio project, not a regulated financial advisory service.

## Features

- Financial accounts, balances, transactions, categories and merchants.
- Monthly budgets, savings goals, debt and bill tracking, and financial planning.
- CSV transaction imports with classification and import-batch processing.
- Financial analytics, forecasts, scenario modelling and contextual suggestions.
- AI-assisted coaching and statement processing using Groq.
- Authentication and workspace-based data access, session and refresh-token management, device tracking, MFA and security audit modules.
- Automated backend tests covering finance and intelligence modules.

## Technology stack

| Layer          | Technologies                                               |
| -------------- | ---------------------------------------------------------- |
| Frontend       | React, Vite, React Router, TanStack Query, Axios, Recharts |
| Backend        | Node.js, Express, Zod, Helmet, JOSE                        |
| Database       | PostgreSQL, Prisma ORM, SQL migrations                     |
| AI integration | Groq SDK                                                   |
| Development    | Docker Compose, Node.js test runner, Supertest, ESLint     |

## Architecture

```mermaid
flowchart LR
    UI[React frontend] --> API[Express REST API /api/v1]
    API --> Middleware[Authentication, validation and rate limiting]
    Middleware --> Finance[Finance modules]
    Middleware --> Intelligence[Intelligence modules]
    Middleware --> Security[Platform and security modules]
    Finance --> DB[(PostgreSQL via Prisma)]
    Intelligence --> DB
    Security --> DB
    Intelligence --> AI[Groq integration]
```

The backend separates HTTP controllers, domain services, repositories and validation logic. Financial calculations and ledger classification are kept separate from presentation code. The database schema includes user workspaces, security records, transactions, planning entities and import batches.

## Repository structure

```text
WalletWise-AI/
├── backend/
│   ├── prisma/              # Schema and migrations
│   ├── scripts/             # Development utilities
│   └── src/
│       ├── config/          # Environment and database configuration
│       ├── financial/       # Ledger and monetary logic
│       ├── middleware/      # API middleware
│       ├── modules/         # Finance, intelligence and security features
│       └── routes/          # REST API registration
├── frontend/               # React application
└── docker-compose.yml      # Local PostgreSQL service
```

## Running locally

Prerequisites: a Node.js version compatible with the checked-in Vite and Prisma versions (Node.js 24 LTS is a suggested starting point), npm, and Docker or a PostgreSQL instance.

Clone the repository:

```bash
git clone https://github.com/Khulile02/WalletWise-AI.git
cd WalletWise-AI
docker compose up -d postgres
cd backend
npm ci
```

Create `backend/.env` using your own local values. The database connection must match your local PostgreSQL instance; do not reuse development credentials in production.

| Variable             | Purpose                                               |
| -------------------- | ----------------------------------------------------- |
| `DATABASE_URL`       | PostgreSQL connection string                          |
| `PORT`               | API port; use `5020` to match the frontend default    |
| `NODE_ENV`           | `development` for local work                          |
| `CORS_ORIGINS`       | Allowed frontend origin, e.g. `http://localhost:5173` |
| `JWT_ACCESS_SECRET`  | Random secret at least 32 bytes long                  |
| `MFA_ENCRYPTION_KEY` | Base64url-encoded random 32-byte key                  |
| `GROQ_API_KEY`       | Your Groq API key, required for AI features           |

Generate independent random local secrets with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Never commit them.

Generate Prisma's client and apply the existing migrations to a development database:

```bash
npx prisma generate --config prisma7.config.ts
npx prisma migrate deploy --config prisma7.config.ts
npm run dev
```

In a second terminal, from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

Set `VITE_API_BASE_URL=http://localhost:5020/api/v1` in `frontend/.env.local` if needed. Keep both processes running. These setup instructions are based on the checked-in manifests and configuration; a clean installation still needs to be verified.

## API overview

The API is grouped under `/api/v1`. Important route groups include:

| Route group                                           | Purpose                                |
| ----------------------------------------------------- | -------------------------------------- |
| `/health`                                             | API health check                       |
| `/auth`, `/security`                                  | Account access and security operations |
| `/accounts`, `/balances`, `/transactions`             | Financial records                      |
| `/categories`, `/merchants`, `/imports`               | Classification and imported data       |
| `/budgets`, `/goals`, `/debts`, `/bills`, `/planning` | Financial planning                     |
| `/analytics`, `/insights`, `/forecasts`, `/scenarios` | Analysis and projections               |
| `/coach`, `/statements`, `/suggestions`               | AI-assisted workflows                  |

## Tests

From `backend/`:

```bash
npm test
npm run test:coach
npm run test:imports
```

From `frontend/`:

```bash
npm run lint
npm run build
```

Use an isolated test database and synthetic financial data. Test coverage and passing CI status are not claimed here until verified.

## Design and project status

- [Figma design](https://www.figma.com/design/qXIwAzliwkxsUdQtWWwTmI/WalletWise?node-id=0-1&p=f)
- Public application demo: not yet documented.
- Next improvements: reproducible setup, environment templates, CI, synthetic demo data, API documentation and deployment verification.

AI output is informational and may be inaccurate. No live banking connection, production readiness or financial advice is implied by this repository.
