.PHONY: maestro maestro-staff help dev dev-docker dev-stop dev-status dev-extras dev-extras-stop dev-vpn dev-import-docker icd-up-docker dev-watch dev-fast dev-icd dev-backend dev-frontend dev-simulator-admin db dev-db-roles db-stop db-reset db-icd \
       sim-hospital sim-hospital-batch sim-hospital-clean \
       local-https-cert dev-proxy dev-https dev-pf-setup dev-pf-remove \
       build build-backend build-frontend \
       ios-devices ios-doctor ios-platform \
       check check-backend check-frontend lint check-api check-sqlx prepare-sqlx guard-sqlx-nonprod \
       check-ui-api check-types check-print-types check-ui-seam check-raw-html check-secrets check-all \
       check-field-classes check-authz-collapse check-ui-slop check-query-fallbacks check-docs check-decisions decisions-index check-kernel-boundary check-kernel-authz check-kernel-no-domain check-size-budgets check-ai-label check-query-collapse check-query-in-loop check-boundary-filter check-conditional-authz check-permission-codes check-permission-reachable check-ui-permission-match check-ui-permission-match-strict check-ui-permission-match-update-baseline check-relation-parity check-parent-id-scoping check-soft-delete-filter check-phi-audit-coverage authz-ledger coverage-ledger coverage-ledger-check coverage-ledger-update-baseline \
       check-rls check-sharing check-authz-posture check-print-placeholders check-requirement-flags check-surface-drift check-role-templates check-tx-error-discard check-pg-enum-parity check-default-parity check-unbounded-reads check-permission-enforcement check-tenant-registry-reads check-pool-reads check-rls-only-writes check-tenant-leak check-runtime-sqlx check-audit check-tracing \
       check-migration-headers check-migration-immutable perf-web e2e-generate e2e-screens e2e-linkages e2e-writes e2e-writes-generate e2e-rbac-generate native-tokens native-core native-ios native-ios-test native-android \
       check-region-pinning check-no-card-logging check-egress-allowlist check-cert-readiness check-encryption-at-rest check-redaction-masking \
       smoke-test e2e-test e2e-smoke e2e-crud e2e-forms e2e-analytics e2e-rbac e2e-journeys e2e-ui-aaa e2e-full e2e-all generate-smoke generate-e2e \
       test-rust test-unit test-db test-ts test-all test-coverage bench bench-build bench-run \
       ship ship-quick ship-cold hotpush-ui ship-help \
       docker-build \
       packer-build packer-destroy packer-destroy-dry \
       deploy deploy-plan deploy-bootstrap \
       desktop desktop-dev desktop-setup-dev desktop-reports-dev desktop-build desktop-build-macos desktop-build-windows desktop-build-linux \
       icd-up icd-down icd-logs icd-open \
       clean logs db-shell seed

# SQLx policy:
# - Normal build/check/test/deploy uses the committed .sqlx cache with SQLX_OFFLINE=true.
# - Only prepare-sqlx/check-sqlx connect to a schema database, and that database must be local/CI/staging.
# - Never run cargo sqlx prepare against production; deployment only runs embedded migrations at app startup.
# Local dev runs natively (scripts/dev/native_stack.sh, docs/DEV-SETUP.md):
# PostgreSQL 17 on 5436, so Docker's 5435 and the test cluster's 54317 can
# run beside it. `make dev-docker` is the Docker fallback.
DEV_PG_PORT ?= 5436
PG_BIN ?= /opt/homebrew/opt/postgresql@17/bin
NATIVE_STACK = DEV_PG_PORT=$(DEV_PG_PORT) PG_BIN=$(PG_BIN) scripts/dev/native_stack.sh
DEV_PSQL = PGPASSWORD=medbrains_dev $(PG_BIN)/psql -h 127.0.0.1 -p $(DEV_PG_PORT) -U medbrains -d medbrains
# Exported to the server for native dev. These win over .env (dotenvy never
# overrides a variable already set), so an .env still on 5435 keeps working.
NATIVE_ENV = DATABASE_URL=postgres://medbrains_app:medbrains_dev@127.0.0.1:$(DEV_PG_PORT)/medbrains \
	MIGRATION_DATABASE_URL=postgres://medbrains:medbrains_dev@127.0.0.1:$(DEV_PG_PORT)/medbrains \
	WORKER_DATABASE_URL=postgres://medbrains_outbox_worker:medbrains_dev@127.0.0.1:$(DEV_PG_PORT)/medbrains \
	GOTENBERG_URL=http://127.0.0.1:3005 SPICEDB_ENDPOINT=http://localhost:50051 SPICEDB_TOKEN=devsecret
SPICEDB_SCHEMA = SPICEDB_SKIP_START=true SPICEDB_ENDPOINT=http://localhost:50051 SPICEDB_TOKEN=devsecret \
	SPICEDB_INSTANCE_ID="$$($(NATIVE_STACK) spicedb-id)" scripts/spicedb_local_schema.sh
LOCAL_SQLX_DATABASE_URL ?= postgres://medbrains:medbrains_dev@localhost:$(DEV_PG_PORT)/medbrains
SQLX_DATABASE_URL ?= $(if $(DATABASE_URL),$(DATABASE_URL),$(LOCAL_SQLX_DATABASE_URL))
SQLX_PREPARE_CARGO_ARGS ?= --package medbrains-server
DEV_HTTPS_DOMAIN ?= medbrains.localhost
DEV_HTTPS_ORIGIN ?= https://$(DEV_HTTPS_DOMAIN)
DEV_DESKTOP_HTTPS_DOMAIN ?= medbrains-desktop.localhost
DEV_DESKTOP_HTTPS_ORIGIN ?= https://$(DEV_DESKTOP_HTTPS_DOMAIN)
DEV_SIMULATOR_HTTPS_DOMAIN ?= medbrains-simulator.localhost
DEV_SIMULATOR_HTTPS_ORIGIN ?= https://$(DEV_SIMULATOR_HTTPS_DOMAIN)
DEV_ICD_HTTPS_DOMAIN ?= medbrains-icd.localhost
DEV_ICD_HTTPS_ORIGIN ?= https://$(DEV_ICD_HTTPS_DOMAIN)
DEV_KIWI_HTTPS_DOMAIN ?= medbrains-kiwi.localhost
DEV_KIWI_HTTPS_ORIGIN ?= https://$(DEV_KIWI_HTTPS_DOMAIN)
# Mail hostname for the dev Stalwart (Outlook/Apple Mail point here). Included
# in the mkcert SAN list so the system-trusted dev cert covers it; the cert is
# mounted into Stalwart (make stalwart-cert) so mail clients get a trusted TLS.
DEV_MAIL_HTTPS_DOMAIN ?= mail.medbrains.localhost
DEV_HTTPS_ALT_DOMAINS ?= $(DEV_DESKTOP_HTTPS_DOMAIN),$(DEV_SIMULATOR_HTTPS_DOMAIN),$(DEV_ICD_HTTPS_DOMAIN),$(DEV_KIWI_HTTPS_DOMAIN),$(DEV_MAIL_HTTPS_DOMAIN)
DEV_PROXY_CONFIG ?= infra/local/pingora-dev.toml
SIM_CONFIG ?= configs/simulators/hospital-stream.demo.json
SIM_RUN_ID ?= nmc-demo
SIM_PATIENTS ?= 60
SIM_RATE ?= 3
WHO_ICD_RELEASE_ID ?= 2026-01
ICD_API_PORT ?= 8382
ICD_API_INCLUDE ?= $(WHO_ICD_RELEASE_ID)_en
ICD_API_SAVE_ANALYTICS ?= false
ICD_API_LOCAL_BASE_URL ?= $(DEV_ICD_HTTPS_ORIGIN)

# Default
help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

# ── Development ──────────────────────────────────────────────

dev: local-https-cert ## Start everything natively (postgres, spicedb, rustenberg, stalwart) with the HTTPS proxy; ICD-11 is `make dev-extras`
	@$(NATIVE_STACK) start
	@$(SPICEDB_SCHEMA)
	@MEDBRAINS_LOG_PAYLOAD_SIZES=1 $(NATIVE_ENV) WHO_ICD_API_BASE_URL=$(ICD_API_LOCAL_BASE_URL) WHO_ICD_AUTH_MODE=none WHO_ICD_RELEASE_ID=$(WHO_ICD_RELEASE_ID) DEV_HTTPS_DOMAIN=$(DEV_HTTPS_DOMAIN) DEV_HTTPS_ORIGIN=$(DEV_HTTPS_ORIGIN) DEV_DESKTOP_HTTPS_DOMAIN=$(DEV_DESKTOP_HTTPS_DOMAIN) DEV_DESKTOP_HTTPS_ORIGIN=$(DEV_DESKTOP_HTTPS_ORIGIN) DEV_SIMULATOR_HTTPS_DOMAIN=$(DEV_SIMULATOR_HTTPS_DOMAIN) DEV_SIMULATOR_HTTPS_ORIGIN=$(DEV_SIMULATOR_HTTPS_ORIGIN) DEV_ICD_HTTPS_DOMAIN=$(DEV_ICD_HTTPS_DOMAIN) DEV_ICD_HTTPS_ORIGIN=$(DEV_ICD_HTTPS_ORIGIN) DEV_HTTPS_ALT_DOMAINS=$(DEV_HTTPS_ALT_DOMAINS) DEV_PROXY_CONFIG=$(DEV_PROXY_CONFIG) scripts/dev_https.sh

dev-docker: local-https-cert icd-up-docker ## Fallback: the old Docker stack (postgres on 5435, gotenberg, ICD in Docker)
	@echo "Starting PostgreSQL and local SpiceDB..."
	@docker compose up -d postgres spicedb gotenberg stalwart
	@echo "Waiting for PostgreSQL..."
	@until docker compose exec -T postgres pg_isready -U medbrains > /dev/null 2>&1; do sleep 1; done
	@SPICEDB_SKIP_START=true SPICEDB_ENDPOINT=http://localhost:50051 SPICEDB_TOKEN=devsecret scripts/spicedb_local_schema.sh
	@MEDBRAINS_LOG_PAYLOAD_SIZES=1 WHO_ICD_API_BASE_URL=$(ICD_API_LOCAL_BASE_URL) WHO_ICD_AUTH_MODE=none WHO_ICD_RELEASE_ID=$(WHO_ICD_RELEASE_ID) DEV_HTTPS_DOMAIN=$(DEV_HTTPS_DOMAIN) DEV_HTTPS_ORIGIN=$(DEV_HTTPS_ORIGIN) DEV_DESKTOP_HTTPS_DOMAIN=$(DEV_DESKTOP_HTTPS_DOMAIN) DEV_DESKTOP_HTTPS_ORIGIN=$(DEV_DESKTOP_HTTPS_ORIGIN) DEV_SIMULATOR_HTTPS_DOMAIN=$(DEV_SIMULATOR_HTTPS_DOMAIN) DEV_SIMULATOR_HTTPS_ORIGIN=$(DEV_SIMULATOR_HTTPS_ORIGIN) DEV_ICD_HTTPS_DOMAIN=$(DEV_ICD_HTTPS_DOMAIN) DEV_ICD_HTTPS_ORIGIN=$(DEV_ICD_HTTPS_ORIGIN) DEV_HTTPS_ALT_DOMAINS=$(DEV_HTTPS_ALT_DOMAINS) DEV_PROXY_CONFIG=$(DEV_PROXY_CONFIG) scripts/dev_https.sh

dev-stop: ## Stop the native dev services (data is kept)
	@$(NATIVE_STACK) stop

dev-status: ## Show which native dev services are up
	@$(NATIVE_STACK) status

dev-extras: ## Start Orthanc, WHO ICD-API and Kiwi TCMS under Apple container
	ICD_API_ACCEPT_LICENSE=true ICD_API_SAVE_ANALYTICS=$(ICD_API_SAVE_ANALYTICS) ICD_API_INCLUDE=$(ICD_API_INCLUDE) ICD_API_PORT=$(ICD_API_PORT) scripts/dev/icd_api.sh start
	scripts/dev/orthanc.sh start
	scripts/dev/kiwi.sh start

dev-extras-stop: ## Stop the Apple container extras (their volumes are kept)
	scripts/dev/kiwi.sh stop
	scripts/dev/orthanc.sh stop
	scripts/dev/icd_api.sh stop

dev-vpn: ## Start native Headscale on 127.0.0.1:8089 (opt-in, like compose's vpn profile)
	@$(NATIVE_STACK) start headscale

dev-import-docker: ## Copy the running Docker dev database into native postgres (Docker volume untouched)
	@$(NATIVE_STACK) import-docker

dev-watch: ## Same as `make dev` but the BACKEND auto-rebuilds+restarts on save (cargo-watch; only the changed crate recompiles)
	@DEV_BACKEND_WATCH=true $(MAKE) dev

dev-fast: local-https-cert ## Start everything natively with the HTTPS proxy, skip compile check
	@$(NATIVE_STACK) start
	@$(SPICEDB_SCHEMA)
	@SKIP_BACKEND_BUILD=true $(NATIVE_ENV) WHO_ICD_API_BASE_URL=$(ICD_API_LOCAL_BASE_URL) WHO_ICD_AUTH_MODE=none WHO_ICD_RELEASE_ID=$(WHO_ICD_RELEASE_ID) DEV_HTTPS_DOMAIN=$(DEV_HTTPS_DOMAIN) DEV_HTTPS_ORIGIN=$(DEV_HTTPS_ORIGIN) DEV_DESKTOP_HTTPS_DOMAIN=$(DEV_DESKTOP_HTTPS_DOMAIN) DEV_DESKTOP_HTTPS_ORIGIN=$(DEV_DESKTOP_HTTPS_ORIGIN) DEV_SIMULATOR_HTTPS_DOMAIN=$(DEV_SIMULATOR_HTTPS_DOMAIN) DEV_SIMULATOR_HTTPS_ORIGIN=$(DEV_SIMULATOR_HTTPS_ORIGIN) DEV_ICD_HTTPS_DOMAIN=$(DEV_ICD_HTTPS_DOMAIN) DEV_ICD_HTTPS_ORIGIN=$(DEV_ICD_HTTPS_ORIGIN) DEV_HTTPS_ALT_DOMAINS=$(DEV_HTTPS_ALT_DOMAINS) DEV_PROXY_CONFIG=$(DEV_PROXY_CONFIG) scripts/dev_https.sh

dev-icd: dev ## Alias for make dev; ICD-11 is now part of the default dev stack

dev-backend: db ## Start database + backend only
	$(SPICEDB_SCHEMA)
	MAKEFLAGS= $(NATIVE_ENV) cargo run -p medbrains-server --bin medbrains-server

dev-backend-reload: db ## Backend only, RN-Metro style: press `r` to rebuild+restart, `q` to quit
	$(SPICEDB_SCHEMA)
	$(NATIVE_ENV) scripts/dev_backend_reload.sh

dev-backend-watch: db ## Backend auto-rebuild+restart on save (incremental — only the changed crate recompiles + relink, thanks to the crate split)
	$(SPICEDB_SCHEMA)
	MAKEFLAGS= $(NATIVE_ENV) \
	cargo watch --why --watch crates --exec 'run -p medbrains-server --bin medbrains-server'

dev-mail-mailboxes: ## Create a local Stalwart mailbox for every seeded user (via the app API)
	DATABASE_URL="$(SQLX_DATABASE_URL)" scripts/dev_mail_mailboxes.sh

dev-edge: ## Run medbrains-edge appliance locally for offline-mode testing
	@mkdir -p var/medbrains-edge/docs var/medbrains-edge/chain
	@cargo run -p medbrains-edge-app -- --config apps/edge/etc/medbrains-edge/dev.toml

dev-frontend: ## Start frontend only (assumes backend running)
	pnpm dev:web

dev-simulator-admin: ## Start simulator control UI on http://127.0.0.1:5180
	pnpm --filter @medbrains/simulator-admin dev

local-https-cert: ## Generate local HTTPS certificate for MedBrains local domains
	DEV_HTTPS_DOMAIN=$(DEV_HTTPS_DOMAIN) DEV_HTTPS_ALT_DOMAINS=$(DEV_HTTPS_ALT_DOMAINS) scripts/local_https_cert.sh

dev-proxy: local-https-cert ## Start local Pingora HTTPS proxy (no sudo; binds 8080/8443)
	cargo build -p medbrains-proxy
	target/debug/medbrains-proxy --config $(DEV_PROXY_CONFIG)

dev-pf-setup: ## One-time sudo setup: forward ports 80/443 -> 8080/8443 so make dev needs no sudo
	sudo scripts/dev_pf_setup.sh

dev-pf-remove: ## Remove the dev pf port-forward rules
	sudo scripts/dev_pf_setup.sh --remove

dev-https: dev ## Alias for make dev

dev-split: ## Start backend + web without local HTTPS proxy
	@$(NATIVE_STACK) start postgres
	@trap 'kill 0' EXIT; \
		MAKEFLAGS= $(NATIVE_ENV) cargo run -p medbrains-server --bin medbrains-server & \
		pnpm dev:web & \
		wait

sim-hospital: ## Stream synthetic OPD/lab/radiology/pharmacy traffic into local dev DB
	DATABASE_URL="$(SQLX_DATABASE_URL)" node scripts/simulators/hospital_stream.mjs --config $(SIM_CONFIG) --run-id $(SIM_RUN_ID) --patients $(SIM_PATIENTS) --rate $(SIM_RATE) --stream

sim-hospital-batch: ## Bulk-generate synthetic hospital traffic quickly
	DATABASE_URL="$(SQLX_DATABASE_URL)" node scripts/simulators/hospital_stream.mjs --config $(SIM_CONFIG) --run-id $(SIM_RUN_ID) --patients $(SIM_PATIENTS) --rate $(SIM_RATE) --batch

sim-hospital-clean: ## Remove only simulator records for SIM_RUN_ID
	DATABASE_URL="$(SQLX_DATABASE_URL)" node scripts/simulators/hospital_stream.mjs cleanup --config $(SIM_CONFIG) --run-id $(SIM_RUN_ID)

# ── Native iOS helpers ───────────────────────────────────────

ios-devices: ## List available iOS simulators/devices
	xcrun simctl list devices available

ios-doctor: ## Show Xcode SDKs, simulator runtimes, and devices
	@xcodebuild -version
	@xcodebuild -showsdks | grep -E "iOS|Simulator" || true
	@xcrun simctl list runtimes
	@xcrun simctl list devices available

ios-platform: ## Install the matching iOS platform/runtime for current Xcode
	xcodebuild -downloadPlatform iOS

# ── Database ─────────────────────────────────────────────────

db: ## Start the native dev services (postgres, spicedb, rustenberg, stalwart)
	@$(NATIVE_STACK) start

db-icd: db icd-up ## Start PostgreSQL, SpiceDB, and local WHO ICD-API

db-stop: ## Stop the native dev services
	@$(NATIVE_STACK) stop

db-reset: ## Drop and recreate the native medbrains + spicedb databases (Stalwart mail is kept)
	@$(NATIVE_STACK) reset
	@echo "Database reset. Run 'make dev-backend' to re-run migrations + seed."

dev-db-roles: ## Give medbrains_app + medbrains_outbox_worker the dev password from .env.example
	@bash -c '. deploy/standalone/db-roles.sh && db_roles_sql medbrains_dev medbrains_dev' \
		| $(DEV_PSQL) -X -q -v ON_ERROR_STOP=1
	@echo "medbrains_app and medbrains_outbox_worker log in with medbrains_dev"

.PHONY: test-backups restore-drill check-kit-shell
check-kit-shell: ## Deploy kit: bash -n and shellcheck (warnings fail) on every script
	@cd deploy/standalone && files="$$(grep -lE '^#!(/usr/bin/env bash|/bin/bash)' *)" && \
		for f in $$files; do bash -n "$$f" || exit 1; done && shellcheck -x -S warning $$files && echo "kit shell: ok"
test-backups: ## Backup kit: script checks + encrypted backup → restore drill end to end (age, pg 17 client + initdb)
	bash deploy/standalone/test-backup-key.sh
	bash deploy/standalone/test-pg-backup-local.sh
	bash deploy/standalone/test-backup-drill-e2e.sh

restore-drill: ## Restore the latest backup into a scratch DB and verify it: make restore-drill FROM=s3://… IDENTITY=~/key.txt
	bash deploy/standalone/medbrains-restore-drill --from "$(FROM)" --identity "$(IDENTITY)"

db-shell: ## Open psql on the native dev database
	$(DEV_PSQL)

partition-audit-tables: ## MAINTENANCE WINDOW: rebuild access_log/security_access_logs/break_glass_events as monthly partitions (DATABASE_URL, else local dev DB)
	@if [ -n "$(DATABASE_URL)" ]; then psql "$(DATABASE_URL)" -f scripts/maintenance/partition-audit-tables.sql; \
	else $(DEV_PSQL) -f scripts/maintenance/partition-audit-tables.sql; fi

logs: ## Tail the native dev database log
	tail -f $${MEDBRAINS_DEV_HOME:-$$HOME/.local/share/medbrains-dev}/logs/postgres.log

icd-up: ## Start local WHO ICD-API (Apple container) for ICD-11 search
	ICD_API_ACCEPT_LICENSE=true ICD_API_SAVE_ANALYTICS=$(ICD_API_SAVE_ANALYTICS) ICD_API_INCLUDE=$(ICD_API_INCLUDE) ICD_API_PORT=$(ICD_API_PORT) scripts/dev/icd_api.sh start
	@echo "WHO ICD-API proxied URL: $(ICD_API_LOCAL_BASE_URL)"

icd-up-docker: ## Fallback: local WHO ICD-API in Docker
	ICD_API_ACCEPT_LICENSE=true ICD_API_SAVE_ANALYTICS=$(ICD_API_SAVE_ANALYTICS) ICD_API_INCLUDE=$(ICD_API_INCLUDE) ICD_API_PORT=$(ICD_API_PORT) docker compose --profile icd up -d icd-api
	@echo "WHO ICD-API proxied URL: $(ICD_API_LOCAL_BASE_URL)"
	@echo "Set WHO_ICD_API_BASE_URL=$(ICD_API_LOCAL_BASE_URL) and WHO_ICD_AUTH_MODE=none for the backend."

icd-down: ## Stop local WHO ICD-API
	scripts/dev/icd_api.sh stop

icd-logs: ## Tail local WHO ICD-API logs
	container logs -f medbrains-icd-api

icd-open: ## Print local WHO ICD-API browser/coding-tool URLs
	@echo "ICD-API Swagger:      $(DEV_ICD_HTTPS_ORIGIN)/swagger/index.html"
	@echo "ICD-11 Coding Tool:   $(DEV_ICD_HTTPS_ORIGIN)/ct"
	@echo "ICD-11 Browser:       $(DEV_ICD_HTTPS_ORIGIN)/browse"
	@echo "Backend base URL:     $(ICD_API_LOCAL_BASE_URL)"

# ── Build ────────────────────────────────────────────────────

build: build-backend build-frontend ## Build everything

build-backend: ## Build Rust backend (release)
	cargo build --release

build-appliance-x86: ## Cross-compile Fat-LTO x86-64-v3 binary for MedBrains hardware appliances
	bash scripts/build_guard.sh --wait
	RUSTFLAGS="-C target-cpu=x86-64-v3" SQLX_OFFLINE=true cargo zigbuild --locked --profile release-appliance --target x86_64-unknown-linux-gnu -p medbrains-server --bin medbrains-server

build-appliance-arm64: ## Cross-compile Fat-LTO Graviton/ARM64 binary for cloud & ARM appliances
	bash scripts/build_guard.sh --wait
	CARGO_ZIGBUILD_ZIG_COMMAND="$(CURDIR)/scripts/zig-cc-wrapper.sh" AR="zig ar" RANLIB="zig ranlib" RUSTFLAGS="-C target-cpu=neoverse-n1" SQLX_OFFLINE=true cargo zigbuild --locked --profile release-appliance --target aarch64-unknown-linux-gnu -p medbrains-server --bin medbrains-server

build-pgo: ## Run 3-stage Profile-Guided Optimization build trained on medbrains-loadtest
	bash scripts/build_pgo.sh

build-frontend: ## Build web frontend
	pnpm build --filter=@medbrains/web

# ── Check / Lint ─────────────────────────────────────────────

check: check-backend check-frontend ## Run all checks

check-backend: ## Run cargo clippy with workspace lint policy
	cargo clippy --workspace

guard-sqlx-nonprod:
	@case "$(SQLX_DATABASE_URL)" in \
		*prod*|*production*|*hims.amh.org.in*|*amh.org.in*|*amazonaws.com*|*rds.amazonaws.com*) \
			echo "❌ Refusing SQLx metadata generation against a production-looking DATABASE_URL."; \
			echo "Use a migrated local/CI database. Example:"; \
			echo "  SQLX_DATABASE_URL=$(LOCAL_SQLX_DATABASE_URL) make prepare-sqlx"; \
			exit 1; \
			;; \
	esac

schema-db: guard-sqlx-nonprod ## Build a migrated schema DB (for prepare-sqlx, smoke tests, experiments)
	@scripts/schema_db.sh "$(SQLX_DATABASE_URL)"

prepare-sqlx: guard-sqlx-nonprod ## Refresh SQLx offline metadata from local/CI schema DB only
	SQLX_OFFLINE=false DATABASE_URL="$(SQLX_DATABASE_URL)" cargo sqlx prepare --workspace -- $(SQLX_PREPARE_CARGO_ARGS)

safe-prepare-sqlx: guard-sqlx-nonprod ## prepare-sqlx that refuses unless the workspace compiles, and restores .sqlx if prepare fails
	bash scripts/safe_prepare_sqlx.sh "$(SQLX_DATABASE_URL)" $(SQLX_PREPARE_CARGO_ARGS)

.PHONY: doctor gate safe-prepare-sqlx fonts check-fonts
doctor: ## Find dev traps (root-owned caches, disk, stale master, busy cargo, .env, DB); prints fixes, changes nothing
	@bash scripts/doctor.sh

.PHONY: release
release: ## Check a release is ready (VERSION=3.33.0) and print the tag commands; never tags or pushes
	@bash scripts/release.sh "$(VERSION)"

gate: ## Strict pre-merge gate: biome, packages+typecheck, check-all, targeted clippy+tests (CRATES=, TESTS=)
	CRATES="$(CRATES)" TESTS="$(TESTS)" bash scripts/gate.sh

check-sqlx: guard-sqlx-nonprod ## Verify SQLx offline metadata matches local/CI schema DB only
	SQLX_OFFLINE=false DATABASE_URL="$(SQLX_DATABASE_URL)" cargo sqlx prepare --check --workspace -- $(SQLX_PREPARE_CARGO_ARGS)

check-frontend: ## Run TypeScript typecheck
	pnpm typecheck --filter=@medbrains/web

lint: ## Run biome lint + format check
	pnpm --filter=@medbrains/web exec biome check src/

# ── API Contract & Coverage ──────────────────────────────

check-api: ## Verify frontend↔backend API contract
	python3 ../scripts/check_api_contract.py

check-fhir-validator: ## HL7 validator over our ABDM + NHCX bundles (needs Java; nightly adds TX=https://tx.fhir.org/r4)
	python3 scripts/check_fhir_validator.py --tx $(or $(TX),n/a)

check-sql-schema: ## Verify runtime SQL resolves against the migrations
	python3 ../scripts/check_sql_schema.py

check-sql-prepare: ## Ask Postgres to parse every runtime query (needs a schema DB)
	python3 ../scripts/check_sql_prepare.py

check-ui-api: ## Verify UI pages ↔ API method coverage
	python3 ../scripts/check_ui_api_coverage.py

check-types: ## Verify TS ↔ Rust type field contracts
	python3 ../scripts/check_type_contract.py

check-print-types: ## Verify print-data.generated.ts matches print_data.rs
	python3 scripts/generate_print_types.py --check

check-circular: ## Fail on circular imports in the web app (prevents TDZ-class build crashes)
	pnpm --filter=@medbrains/web run check:circular

check-nav-drift: ## Verify navigation.ts in sync with access::SCREENS
	python3 scripts/check_nav_drift.py

check-app-screens: ## Fail if app-screens.generated.ts is stale against screens.rs
	python3 scripts/generate_app_screens.py --self-test
	python3 scripts/generate_app_screens.py --check

# Added to check-all here, not on its long line above, so two PRs adding a check do not conflict.
.PHONY: check-web-brick-imports
check-all: check-web-brick-imports
check-web-brick-imports: ## Ratchet: web imports from one brick's source into another's only fall
	python3 scripts/check_web_brick_imports.py --self-test
	python3 scripts/check_web_brick_imports.py

check-ui-slop: ## Decorative effects in the web app only ever go down
	python3 scripts/check_ui_slop.py

.PHONY: check-icon-sizes check-spacing-grid ui-layout-ratchet ui-layout-report
check-all: check-icon-sizes check-spacing-grid
check-icon-sizes: ## Ratchet: tabler icon size/stroke literals off the 16/20/24/32 grid only fall
	python3 scripts/check_icon_sizes.py --self-test
	python3 scripts/check_icon_sizes.py

check-spacing-grid: ## Ratchet: SCSS/CSS padding/margin/gap literals off the 4/8px Carbon grid only fall
	python3 scripts/check_spacing_grid.py --self-test
	python3 scripts/check_spacing_grid.py

ui-layout-ratchet: ## Overflow/reflow/target ratchet on every screen, mock API (needs vite on E2E_BASE_URL)
	cd apps/web && pnpm exec playwright test --project mock-chromium --no-deps e2e/mock/ui-layout-ratchet.spec.ts
	python3 scripts/ui_layout_ratchet.py report

ui-layout-report: ## Print the last layout ratchet run grouped by screen
	python3 scripts/ui_layout_ratchet.py report

check-query-fallbacks: ## Query data defaulted to []/false only ever goes down (outage is not empty)
	python3 scripts/check_query_fallbacks.py --self-test
	python3 scripts/check_query_fallbacks.py

check-ui-seam: ## Verify pages use @/components/ui (not raw Mantine Button/Badge)
	python3 scripts/check_ui_seam.py

check-raw-html: ## Verify no raw <button>/<input>/<select>/<textarea> in shipped JSX
	python3 scripts/check_raw_html.py

check-secrets: ## Verify no live credentials (AWS/PAT/keys) are tracked in git
	python3 scripts/check_secrets.py

check-all: check-ui-slop check-query-fallbacks check-docs check-decisions check-kernel-boundary check-kernel-authz check-kernel-no-domain check-size-budgets check-llm-redaction check-permissions check-permission-codes check-field-classes check-authz-collapse check-ai-label check-query-collapse check-query-in-loop check-boundary-filter check-parent-id-scoping check-soft-delete-filter check-api check-ui-api check-types check-print-types check-print-placeholders check-requirement-flags check-surface-drift check-role-templates check-tx-error-discard check-pg-enum-parity check-default-parity check-unbounded-reads check-permission-enforcement check-tenant-registry-reads check-pool-reads check-rls-only-writes check-circular check-nav-drift check-ui-seam check-raw-html check-secrets check-rls check-authz-posture check-tenant-leak check-runtime-sqlx check-migrations check-sharing check-audit check-tracing check-migration-headers check-region-pinning check-no-card-logging check-egress-allowlist check-encryption-at-rest check-redaction-masking check-registration-catalogue check-partial-upserts check-updater-events check-bricks check-actions check-app-screens check-shell-theme check-raw-key-bytes check-web-size check-rust-size check-lints-inheritance ## Run all static checks (incl. RLS + sharing + audit + tracing + compliance)

gen-registration: ## Regenerate the web's registration catalogue + fixtures from the Rust rules
	bash scripts/build_guard.sh --wait
	python3 scripts/generate_registration_catalogue.py

check-updater-events: ## Fail if a React state updater reads an event's currentTarget (null by then: the screen crashes)
	python3 scripts/check_updater_event_reads.py

check-partial-upserts: ## Fail if an upsert omits a live-rows-only key predicate, or DO UPDATEs a soft-deletable row without reviving it
	python3 scripts/check_partial_upserts.py

check-registration-catalogue: ## Fail if the web's registration catalogue is stale against the Rust
	bash scripts/build_guard.sh --wait
	python3 scripts/generate_registration_catalogue.py --check

# ── Audit / Authz Static Checks (RFC-INFRA-2026-002 Phase 0) ─

check-rls: ## Verify every tenant_id-bearing table has RLS coverage
	python3 ../scripts/check_rls.py

check-authz-posture: ## Verify authz fail-closed posture invariants
	python3 ../scripts/check_authz_posture.py

check-print-placeholders: ## Verify print endpoints don't invent rows when a query is empty
	python3 ../scripts/check_print_placeholders.py

check-requirement-flags: ## Verify requires_*/_required columns are actually enforced
	python3 ../scripts/check_requirement_flags.py

check-surface-drift: ## Verify the three deployment-surface lists agree
	python3 ../scripts/check_surface_drift.py

check-permissions: ## Verify the UI permission catalogue is generated from the Rust constants
	python3 scripts/generate_permissions_ts.py --check

check-permission-codes: ## Ban guarding on a permission code that is defined nowhere
	python3 scripts/check_permission_codes_defined.py

check-permission-reachable: ## Report permissions nothing grants or nothing guards
	python3 scripts/check_permission_reachable.py

check-conditional-authz: ## Ban a record check nested inside a branch
	python3 scripts/check_conditional_authz.py

check-ui-permission-match: ## Report pages calling an endpoint they do not gate on
	python3 scripts/check_ui_permission_match.py

check-ui-permission-match-strict: ## Ratchet: no NEW page→API call under-gated, no link counter rising (scripts/ui_permission_match.baseline.json)
	python3 scripts/check_ui_permission_match.py --check

check-ui-permission-match-update-baseline: ## Record the current under-gated set as the floor
	python3 scripts/check_ui_permission_match.py --update-baseline

check-authz-collapse: ## Ban collapsing an authz check's error into a denial
	python3 scripts/check_authz_collapse.py

check-lints-inheritance: ## Fail if a crate does not inherit the workspace lints (denied unwrap/panic/print escape it)
	python3 scripts/check_lints_inheritance.py --self-test
	python3 scripts/check_lints_inheritance.py

.PHONY: check-utc-today
check-all: check-utc-today
check-utc-today: ## "Today" is the hospital's date (hospital_time), never Utc::now().date_naive() or chrono::Local
	python3 scripts/check_utc_today.py --self-test
	python3 scripts/check_utc_today.py

.PHONY: check-world-literals
check-all: check-world-literals
check-world-literals: ## No new India literal (₹, +91, en-IN, Asia/Kolkata, GST labels, PIN regex, bare toLocaleString, round_dp(2)) outside an India adapter
	python3 scripts/check_world_literals.py --self-test
	python3 scripts/check_world_literals.py

check-raw-key-bytes: ## Ban building keys from raw bytes, new in-repo dev keys and MEDBRAINS_ENV literals outside medbrains-crypto/src/keys*
	python3 scripts/check_raw_key_bytes.py
	bash deploy/standalone/test-jwt-keys.sh

FONTS_PY = uv run --no-project --python 3.12 --with-requirements tools/fonts/requirements.generated.txt python -I

fonts: ## Rebuild MedBrains Sans from the pinned IBM Plex release, then its review sheet
	$(FONTS_PY) tools/fonts/build_medbrains_sans.py
	$(FONTS_PY) tools/fonts/render_samples.py

check-fonts: ## The committed MedBrains Sans files are exactly what the build makes, and no kerned pair collides
	$(FONTS_PY) tools/fonts/build_medbrains_sans.py --check
	$(FONTS_PY) tools/fonts/check_glyph_collisions.py

check-shell-theme: ## The OS shell's GTK colours match the design tokens and meet WCAG 2.2 AA
	python3 -I os/shell-tokens.py --check

check-docs: ## Every function this branch adds or changes has a doc comment
	cd .. && python3 medbrains/scripts/check_docs_on_new_functions.py

check-decisions: ## Every file in docs/decisions has the name and the shape a decision needs
	python3 scripts/check_decisions.py --self-test
	python3 scripts/decision_row_to_file.py --self-test
	python3 scripts/check_decisions.py

decisions-index: ## Write docs/decisions/README.md, newest first (generated, not committed)
	python3 scripts/check_decisions.py --index

check-kernel-boundary: ## Ratchet: apps reach the trusted core only through medbrains-kernel
	python3 scripts/check_kernel_boundary.py --self-test
	python3 scripts/check_kernel_boundary.py

hooks: ## Install the repo git hooks (rustfmt staged Rust files, migration checks) for this clone
	git config core.hooksPath medbrains/.githooks
	@echo "git hooks installed: medbrains/.githooks"

check-web-size: ## Ratchet: web functions (60 lines, complexity 15) and files (300 lines) only shrink
	python3 scripts/check_web_size.py --self-test
	python3 scripts/check_web_size.py

check-rust-size: ## Ratchet: Rust functions (60 code lines) and files (300) only shrink
	python3 scripts/check_rust_size.py --self-test
	python3 scripts/check_rust_size.py

check-size-budgets: ## Ratchet: kernel lines and deps, package and crate counts, web first load
	python3 scripts/check_size_budgets.py --self-test
	python3 scripts/check_size_budgets.py

# Added to check-all here, not on its long line above, so two PRs adding a check do not conflict.
.PHONY: check-shell-size
check-all: check-shell-size
check-shell-size: ## Ratchet: medbrains-server/src lines and direct .route( calls only shrink
	python3 scripts/check_shell_size.py --self-test
	python3 scripts/check_shell_size.py

check-kernel-authz: ## Kernel crates reach the database only behind an authorisation decision
	python3 scripts/check_kernel_authz.py --self-test
	python3 scripts/check_kernel_authz.py

# Report only, so it is not in check-all: it prints the change and never fails.
.PHONY: brick-tables-report
brick-tables-report: ## Report: SQL in one brick's crates touching another brick's tables
	python3 scripts/check_brick_tables.py --self-test
	python3 scripts/check_brick_tables.py

check-kernel-no-domain: ## The kernel is technical: no domain crates below it, no domain words in it
	python3 scripts/check_kernel_no_domain.py --self-test
	python3 scripts/check_kernel_no_domain.py

# Added to check-all here, not on its long line above, so two PRs adding a check do not conflict.
.PHONY: check-brick-edges
check-all: check-brick-edges
check-brick-edges: ## Ratchet: no new crate edge brick -> brick, base -> domain, shared -> brick
	python3 scripts/check_brick_edges.py --self-test
	python3 scripts/check_brick_edges.py

# Added to check-all here, not on its long line above, so two PRs adding a check do not conflict.
.PHONY: check-android-stable
check-all: check-android-stable
check-android-stable: ## Android apps build on stable library releases only: no alpha/beta/rc (#6424)
	python3 scripts/check_android_stable_versions.py --self-test
	python3 scripts/check_android_stable_versions.py

.PHONY: check-server-core-deps
check-all: check-server-core-deps
check-server-core-deps: ## server-core deps stay on their allowlist and its tree under a ceiling
	python3 scripts/check_server_core_deps.py --self-test
	python3 scripts/check_server_core_deps.py

check-ai-label: ## Every screen that shows AI output carries the AiLabel (#4895)
	python3 scripts/check_ai_label.py

# Added to check-all here, not on its long line above, so two PRs adding a check do not conflict.
.PHONY: check-ai-gateway
check-all: check-ai-gateway
check-ai-gateway: ## Ratchet: places that reach an AI model outside the provider layer only fall
	python3 scripts/check_ai_gateway.py --self-test
	python3 scripts/check_ai_gateway.py

# Added to check-all here, not on its long line above, so two PRs adding a check do not conflict.
.PHONY: check-pq-tls
check-all: check-pq-tls
check-pq-tls: ## TLS stays post-quantum: no rustls ring provider unless allowlisted, proxy offers X25519MLKEM768 first
	python3 scripts/check_pq_tls.py --self-test
	python3 scripts/check_pq_tls.py

check-llm-redaction: ## Every LLM call goes through redaction (ai_redact) — no raw text to a model
	python3 scripts/check_llm_redaction.py

eval-ai: ## AI golden cases, offline from recordings (no key, no network) — exact, grounded, no leaks
	bash scripts/build_guard.sh --wait && SQLX_OFFLINE=true cargo run -q -p medbrains-ai-eval

eval-ai-live: ## AI golden cases against the real model (synthetic only; Bedrock ap-south-1, or EVAL_AI_PROVIDER=anthropic via AWS federation; skips without)
	bash scripts/build_guard.sh --wait && SQLX_OFFLINE=true cargo run -q -p medbrains-ai-eval -- --live

eval-ai-record: ## Re-record the golden answers from the real model (synthetic only)
	bash scripts/build_guard.sh --wait && SQLX_OFFLINE=true cargo run -q -p medbrains-ai-eval -- --record

check-query-collapse: ## Ban collapsing a DB read's error into an empty result
	python3 scripts/check_query_collapse.py

check-query-in-loop: ## No new database query inside a loop (N+1 ratchet)
	python3 scripts/check_query_in_loop.py --self-test
	python3 scripts/check_query_in_loop.py --check

check-boundary-filter: ## Ban a deploy mode that needs PHI egress filtering from booting without it
	python3 scripts/check_boundary_filter.py

authz-ledger: ## Report authorization conformance per module (4 axes)
	python3 scripts/authz_ledger.py

coverage-ledger: ## Report e2e coverage per module (API cells + screens), computed from routes and specs
	python3 scripts/coverage_ledger.py

coverage-ledger-check: ## Ratchet: no coverage cell may fall below scripts/coverage_ledger.baseline.json
	python3 scripts/coverage_ledger.py --check

coverage-ledger-update-baseline: ## Record the current coverage counts as the floor
	python3 scripts/coverage_ledger.py --update-baseline

check-parent-id-scoping: ## Ban nested routes that discard their parent id
	python3 scripts/check_parent_id_scoping.py

anatomy-sync: ## Fetch the pinned anatomy model for the body-site picker into apps/web/public/anatomy
	python3 scripts/sync_anatomy_atlas.py

anatomy-check-upstream: ## Is there a newer human-atlas release than the one pinned?
	python3 scripts/sync_anatomy_atlas.py --check-upstream

check-soft-delete-filter: ## Ban new lists that show soft-deleted rows (ratchet)
	python3 scripts/check_soft_delete_filter.py --check

check-soft-delete-filter-update-baseline: ## Shrink the soft-delete baseline after fixing leaks
	python3 scripts/check_soft_delete_filter.py --update-baseline

check-marketing-wall: ## Keep clinical data out of the mkt_* schema
	python3 scripts/check_marketing_wall.py
	python3 scripts/test_check_marketing_wall.py

check-patient-filter-bind: ## Ban a uuid[] patient predicate with no permitted set bound to it
	python3 scripts/check_patient_filter_bind.py

.PHONY: check-unindexed-fks
check-all: check-unindexed-fks
check-unindexed-fks: ## Refuse new migrations (>= 1546) that add a foreign key without a supporting index (#5971)
	python3 scripts/check_unindexed_fks.py --self-test
	python3 scripts/check_unindexed_fks.py

check-all: check-relation-parity
check-relation-parity: ## Verify schema.zed and the Relation enum name the same relations
	python3 scripts/check_relation_parity.py

check-phi-audit-coverage: ## Verify every PHI list route is audited
	python3 scripts/check_phi_audit_coverage.py

check-field-classes: ## Verify every redactable field declares a DataClass
	python3 scripts/check_field_classes.py

check-role-templates: ## Verify UI role templates match the seeded built-in roles
	python3 ../scripts/check_role_template_parity.py

check-tx-error-discard: ## Ban discarding a Result from a statement run inside a transaction
	python3 ../scripts/check_tx_error_discard.py

check-pg-enum-parity: ## Verify sqlx enum variants exist in the Postgres enum they name
	python3 ../scripts/check_pg_enum_parity.py

check-default-parity: ## Verify server-side unwrap_or defaults match the column DEFAULT
	python3 ../scripts/check_default_parity.py

check-unbounded-reads: ## Ban multi-row reads with neither a LIMIT nor a WHERE
	python3 ../scripts/check_unbounded_reads.py

check-permission-enforcement: ## Ban UI permission gates no handler enforces
	python3 ../scripts/check_permission_enforcement.py

check-tenant-registry-reads: ## Ban unowned `tenants` reads on a caller-supplied id
	python3 ../scripts/check_tenant_registry_reads.py

check-pool-reads: ## Ban unscoped off-transaction reads of RLS-policed tables
	python3 ../scripts/check_pool_reads_policed_tables.py

check-rls-only-writes: ## Ratchet writes keyed only on a caller-supplied id
	python3 ../scripts/check_rls_only_writes.py

check-bricks: ## Every module name comes from bricks.rs; ratchets bricks with no server check
	python3 ../scripts/check_bricks.py

check-bricks-minimal: ## Verify Registration + OPD + Pharmacy compiles alone with --no-default-features
	SQLX_OFFLINE=true cargo check -p medbrains-server --no-default-features

check-actions: ## Every typed action names a brick, a permission constant and its own id
	python3 ../scripts/check_actions.py

check-tenant-leak: ## Ban raw sqlx::query* in routes/ (ratchets against baseline)
	python3 ../scripts/check_tenant_leak.py

check-runtime-sqlx: ## Strict compile-time SQL — block new sqlx::query() runtime calls in routes (ratchets against baseline)
	python3 ../scripts/check_runtime_sqlx.py

check-migrations: ## Migration sanity — version uniqueness, FK targets, idempotency, NOW()-in-index, dup tables/enums
	python3 ../scripts/check_migrations.py

check-tenant-leak-update-baseline: ## Update baseline after cleanup PR
	python3 ../scripts/check_tenant_leak.py --update-baseline

check-sharing: ## Verify shareable entities are registered in sharing/registry.rs (soft until Phase 3)
	python3 ../scripts/check_sharing.py

check-audit: ## Verify state-changing handlers use AuditLayer (soft until Phase 2)
	python3 ../scripts/check_audit_coverage.py

check-tracing: ## Verify route handlers carry #[tracing::instrument(... fields(tenant_id))]
	python3 ../scripts/check_tracing_spans.py

check-migration-headers: ## Verify migrations >=124 carry RLS-Posture header block
	python3 ../scripts/migration_header_lint.py

check-migration-immutable: ## A migration already on master may never change (sqlx checksums)
	python3 ../scripts/check_migration_immutable.py

check-region-pinning: ## DPDP residency check — region-pinned configs may not reference other regions
	python3 ../scripts/check_region_pinning.py

check-no-card-logging: ## PCI scope check — card identifiers banned from log statements
	python3 ../scripts/check_no_card_logging.py

check-egress-allowlist: ## Cilium egress allowlist coherence check (soft until Phase 4)
	python3 ../scripts/check_egress_allowlist.py

check-cert-readiness: ## Map modules to ISO/SOC/HIPAA/HITRUST/NABH/ABDM/SaMD readiness evidence
	python3 ../scripts/check_cert_readiness.py

check-encryption-at-rest: ## Verify KMS-backed at-rest encryption evidence for SOC 2/ISO readiness
	python3 ../scripts/check_encryption_at_rest.py

check-redaction-masking: ## Verify privacy masking/redaction evidence beyond storage encryption
	python3 ../scripts/check_redaction_masking.py

# ── Docker ───────────────────────────────────────────────────

docker-build: ## Build the medbrains-server Docker image
	docker build -t medbrains-server:dev -f Dockerfile .

# ── Packer (Sprint B) ────────────────────────────────────────

packer-build: ## Build the postgres-patroni AMI (~$0.05, ~10min real EC2)
	cd infra/packer/postgres-bottlerocket && packer build -var "region=ap-south-1" postgres.pkr.hcl

packer-destroy: ## Deregister + delete medbrains-postgres-* AMIs we built
	infra/packer/postgres-bottlerocket/destroy.sh

packer-destroy-dry: ## Preview what packer-destroy would delete
	infra/packer/postgres-bottlerocket/destroy.sh --dry-run

# ── Terraform (RFC-INFRA-2026-002 Phase 4) ───────────────────

# Usage: make deploy ENV=prod REGION=ap-south-1
deploy: e2e-full ## terraform apply for ENV/REGION combination after full E2E
	@if [ -z "$(ENV)" ] || [ -z "$(REGION)" ]; then \
		echo "Usage: make deploy ENV=<dev|staging|prod> REGION=<aws-region>"; \
		exit 1; \
	fi
	cd infra/terraform/envs/$(ENV)/regions/$(REGION) && \
		terraform init -upgrade && \
		terraform plan -out=plan.tfplan && \
		terraform apply plan.tfplan

deploy-plan: ## terraform plan only for ENV/REGION
	@if [ -z "$(ENV)" ] || [ -z "$(REGION)" ]; then \
		echo "Usage: make deploy-plan ENV=<dev|staging|prod> REGION=<aws-region>"; \
		exit 1; \
	fi
	cd infra/terraform/envs/$(ENV)/regions/$(REGION) && \
		terraform init -upgrade && \
		terraform plan

deploy-bootstrap: ## terraform apply bootstrap (state buckets, run ONCE per region)
	@if [ -z "$(REGION)" ]; then \
		echo "Usage: make deploy-bootstrap REGION=<aws-region>"; \
		exit 1; \
	fi
	cd infra/terraform/modules/bootstrap && \
		terraform init -upgrade && \
		terraform apply -var=region=$(REGION)

# ── Desktop (Tauri 2) ────────────────────────────────────

desktop: desktop-dev ## Start desktop app against the running make dev stack

desktop-dev: ## Start desktop app against the make dev server (https://medbrains.localhost)
	cd apps/desktop && pnpm install && MEDBRAINS_DESKTOP_SERVER=$(DEV_HTTPS_ORIGIN) MEDBRAINS_DESKTOP_START_ROUTE=$(ROUTE) pnpm tauri dev --config src-tauri/tauri.dev.conf.json --config '{"build":{"beforeDevCommand":""}}'

desktop-setup-dev: ## Start desktop app on its first-launch server setup screen
	cd apps/desktop && pnpm install && pnpm dev

desktop-reports-dev: ## Run desktop app directly on the reports command center
	cd apps/desktop && pnpm install && MEDBRAINS_DESKTOP_SERVER=$(DEV_HTTPS_ORIGIN) MEDBRAINS_DESKTOP_START_ROUTE=/reports pnpm tauri dev --config src-tauri/tauri.dev.conf.json --config '{"build":{"beforeDevCommand":""}}'

desktop-build: ## Build desktop bundle for current OS
	cd apps/desktop && pnpm install && pnpm build

desktop-build-macos: ## Build .dmg (macOS host required)
	cd apps/desktop && pnpm install && pnpm build:macos

desktop-build-windows: ## Build .msi (Windows host required)
	cd apps/desktop && pnpm install && pnpm build:windows

desktop-build-linux: ## Build .AppImage + .deb + .rpm (Linux host required)
	cd apps/desktop && pnpm install && pnpm build:linux

# ── Smoke & E2E Tests ────────────────────────────────────

smoke-test: ## Run API smoke tests (needs running backend; no browser required)
	pnpm exec playwright test --config apps/web/playwright.config.ts --project=api

e2e-test: ## Run full E2E scenario tests (needs backend + frontend)
	pnpm exec playwright test --config apps/web/playwright.config.ts e2e/scenarios/

maestro-staff: ## Maestro flows for the staff app (needs a booted device + backend)
	maestro test .maestro/staff-mobile-nurse-calls.yaml .maestro/staff-mobile-bcma.yaml \
		.maestro/staff-mobile-opd-queue.yaml .maestro/staff-mobile-reception-call-next.yaml

maestro: maestro-staff ## Every Maestro flow

generate-smoke: ## Regenerate smoke test files from API contract
	python3 ../scripts/generate_smoke_tests.py

generate-e2e: ## Regenerate E2E skeleton files
	python3 ../scripts/generate_e2e_skeletons.py

sim-tool-shapes: ## Regenerate the simulator's contract-exact tool shapes (embedded via include_str!)
	python3 ../scripts/fetch_api_shape.py --emit-sim crates/medbrains-server/src/services/simulator/tool_shapes.json

collections: ## Generate importable OpenAPI + Postman collections (positive + negative) into test-collections/
	python3 ../scripts/generate_api_collection.py

# ── Layered E2E Suite (per the comprehensive E2E plan) ────

e2e-smoke-generate: ## Regenerate Layer 1 API smoke specs from every crate router
	node apps/web/scripts/generate-api-smoke.mjs

e2e-writes-generate: ## Regenerate Layer 1b write negatives (missing required fields → 4xx, absent record → 404) from every crate router
	node apps/web/scripts/generate-api-writes.mjs

## ── Native device apps (RFCs/RFC-NATIVE-MOBILE.md) ─────────────────────────
NATIVE_TARGET_DIR ?= /tmp/mb-target
IOS_SIM ?= 6A6844C9-82B6-4710-89DC-1DC3C07657AF

native-tokens: ## Carbon tokens → Swift + Kotlin (apps/ios/…/Generated/Carbon.swift, apps/android/ui/…/Carbon.kt)
	python3 scripts/generate_native_tokens.py

native-core: ## Build the Rust core for iOS + Android and regenerate the UniFFI Swift/Kotlin bindings + xcframework
	bash scripts/build_guard.sh --wait
	CARGO_TARGET_DIR=$(NATIVE_TARGET_DIR) cargo build -p medbrains-edge-rn --release
	CARGO_TARGET_DIR=$(NATIVE_TARGET_DIR) cargo build -p medbrains-edge-rn --release --target aarch64-apple-ios-sim
	CARGO_TARGET_DIR=$(NATIVE_TARGET_DIR) cargo build -p medbrains-edge-rn --release --target aarch64-apple-ios
	rm -rf apps/ios/Packages/MedBrainsCore/Generated && mkdir -p apps/ios/Packages/MedBrainsCore/Generated apps/android/core/src/main/kotlin
	CARGO_TARGET_DIR=$(NATIVE_TARGET_DIR) cargo run -q -p medbrains-edge-rn --bin uniffi-bindgen -- generate --library $(NATIVE_TARGET_DIR)/release/libmedbrains_edge_rn.dylib --language swift --out-dir apps/ios/Packages/MedBrainsCore/Generated
	CARGO_TARGET_DIR=$(NATIVE_TARGET_DIR) cargo run -q -p medbrains-edge-rn --bin uniffi-bindgen -- generate --library $(NATIVE_TARGET_DIR)/release/libmedbrains_edge_rn.dylib --language kotlin --out-dir apps/android/core/src/main/kotlin
	rm -rf $(NATIVE_TARGET_DIR)/edge-rn-headers apps/ios/Packages/MedBrainsCore/MedBrainsEdgeRn.xcframework && mkdir -p $(NATIVE_TARGET_DIR)/edge-rn-headers
	cp apps/ios/Packages/MedBrainsCore/Generated/edge_rnFFI.h $(NATIVE_TARGET_DIR)/edge-rn-headers/ && cp apps/ios/Packages/MedBrainsCore/Generated/edge_rnFFI.modulemap $(NATIVE_TARGET_DIR)/edge-rn-headers/module.modulemap
	xcodebuild -create-xcframework -library $(NATIVE_TARGET_DIR)/aarch64-apple-ios-sim/release/libmedbrains_edge_rn.a -headers $(NATIVE_TARGET_DIR)/edge-rn-headers -library $(NATIVE_TARGET_DIR)/aarch64-apple-ios/release/libmedbrains_edge_rn.a -headers $(NATIVE_TARGET_DIR)/edge-rn-headers -output apps/ios/Packages/MedBrainsCore/MedBrainsEdgeRn.xcframework
	ANDROID_NDK_HOME=$$(ls -d $$HOME/Library/Android/sdk/ndk/27* | head -1) CARGO_TARGET_DIR=$(NATIVE_TARGET_DIR) cargo ndk -t arm64-v8a -t x86_64 -o apps/android/core/src/main/jniLibs build --release -p medbrains-edge-rn

native-ios: ## Generate the Xcode project and build MedBrainsStaff for the simulator
	cd apps/ios && xcodegen generate && xcodebuild -project MedBrains.xcodeproj -scheme MedBrainsStaff -destination "platform=iOS Simulator,id=$(IOS_SIM)" -derivedDataPath DerivedData $$(../../scripts/app_version.sh | awk '{print "MARKETING_VERSION=" $$1, "CURRENT_PROJECT_VERSION=" $$2}') build | grep -E "error:|BUILD (SUCCEEDED|FAILED)"

native-ios-test: ## Run the Swift package tests (MedBrainsKit)
	cd apps/ios/Packages/MedBrainsKit && swift test

native-android: ## Build the Android staff app and run the kit unit tests
	cd apps/android && JAVA_HOME=$$(/usr/libexec/java_home -v 17) ./gradlew :kit:testDebugUnitTest :app-staff:assembleDebug -q

e2e-rbac-generate: ## Regenerate Layer 1c permission denials (every guarded route as a role lacking its permission → 403)
	python3 scripts/emit_rbac_routes.py apps/web/e2e/generated/rbac-routes.json
	node apps/web/scripts/generate-api-rbac-deny.mjs

e2e-generate: e2e-smoke-generate e2e-writes-generate e2e-rbac-generate ## Regenerate everything the e2e layers derive from source (smoke specs, write + permission negatives, page gates)
	python3 scripts/coverage_ledger.py --emit-page-gates apps/web/e2e/generated/page-gates.json

e2e-writes: ## Layer 1b — generated write negatives
	cd apps/web && pnpm exec playwright test --project=writes

e2e-smoke: ## Layer 1 — API smoke (every parameterless GET endpoint)
	cd apps/web && pnpm exec playwright test --project=smoke

e2e-crud: ## Layer 2 — Module CRUD specs (REST-driven)
	cd apps/web && pnpm exec playwright test --project=crud

e2e-forms: ## Layer 3 — Form-field validation (UI; needs dev server)
	cd apps/web && pnpm exec playwright test --project=forms

e2e-analytics: ## Layer 4 — Analytics endpoints (REST)
	cd apps/web && pnpm exec playwright test --project=analytics

e2e-rbac: ## Layer 6 — RBAC matrix (REST, multi-role)
	cd apps/web && pnpm exec playwright test --project=rbac

e2e-journeys: ## Layer 5 — End-to-end journeys (hybrid UI + REST)
	cd apps/web && pnpm exec playwright test --project=journeys --project=payments

perf-web: ## Web startup JS, heap, CPU and a shift-long heap slope (needs the backend on :3000)
	bash apps/web/e2e/perf/run.sh

e2e-linkages: ## Layer 5b — Cross-module linkages (an action in one module, its effect asserted in another)
	cd apps/web && pnpm exec playwright test --project=linkages

e2e-screens: ## Layer 3b — Every nav screen renders for a role holding its gate and redirects one that does not
	cd apps/web && pnpm exec playwright test --project=screens

e2e-ui-aaa: ## Accessibility — WCAG 2 AAA UI journey gates
	cd apps/web && pnpm exec playwright test --project=accessibility

e2e-full: ## Full E2E gate: smoke + CRUD + forms + analytics + RBAC + journeys + linkages + screens + accessibility
	cd apps/web && pnpm exec playwright test --project=smoke --project=writes --project=crud --project=forms --project=analytics --project=rbac --project=journeys --project=payments --project=linkages --project=screens --project=accessibility

e2e-all: e2e-full ## Alias for the full E2E gate used before deploy

# ── Load test ─────────────────────────────────────────────────

loadtest-generate: ## Regenerate goose AllEndpoints scenario from routes/mod.rs
	node apps/web/scripts/generate-goose-endpoints.mjs

loadtest-build: loadtest-generate ## Build the goose loadtest binary
	cargo build -p medbrains-loadtest --release

loadtest: loadtest-build ## Run curated scenarios + AllEndpoints (4 users, 60s)
	cargo run --release -p medbrains-loadtest -- \
		--host http://localhost:3000 --users 4 --hatch-rate 1 --run-time 60s \
		--no-reset-metrics --report-file target/loadtest-report.html

loadtest-all: loadtest-build ## Run only the AllEndpoints breadth scenario
	cargo run --release -p medbrains-loadtest -- \
		--host http://localhost:3000 --users 4 --hatch-rate 1 --run-time 60s \
		--no-reset-metrics --scenarios AllEndpoints \
		--report-file target/loadtest-all-report.html

# ── Misc ─────────────────────────────────────────────────────

clean: ## Clean build artifacts
	cargo clean
	rm -rf apps/web/dist
	rm -rf packages/*/lib

seed: db ## Start db and run backend (triggers auto-seed)
	@echo "Running backend to execute migrations + seed..."
	@cargo run &
	@sleep 5
	@kill $$! 2>/dev/null || true
	@echo "Seed complete. Default login: admin / admin123"

# ── Testing ─────────────────────────────────────────────────

test-rust: ## Run all Rust tests + export results
	cargo test --workspace 2>&1 | python3 qa/reporters/cargo-kiwi-report.py

test-unit: ## Run Rust unit tests only (no DB needed)
	cargo test -p medbrains-adapter-sdk -p medbrains-core 2>&1 | python3 qa/reporters/cargo-kiwi-report.py

# CodSpeed benchmarks (crates/*/benches, divan). Needs `cargo install cargo-codspeed --locked`;
# `make bench` measures in CPU simulation with the codspeed CLI, as CI does (.github/workflows/codspeed.yml).
BENCH_CRATES ?= -p medbrains-adapter-sdk -p medbrains-core

bench: bench-build ## Run the CodSpeed benchmarks in CPU simulation (needs the codspeed CLI)
	codspeed run -m simulation -- $(MAKE) --no-print-directory bench-run

bench-build: ## Build the CodSpeed benchmarks
	SQLX_OFFLINE=true cargo codspeed build --locked -m simulation $(BENCH_CRATES)

bench-run: ## Run the built benchmarks; `make bench` runs this under the codspeed CLI
	cargo codspeed run $(BENCH_CRATES)

test-db: ## Start (or reuse) the machine's PostgreSQL 17 for DB tests; prints its URL (docs/TESTING-DB.md)
	@bash scripts/test_db.sh

test-ts: ## Run TypeScript unit tests (Vitest)
	pnpm run test

test-e2e: ## Run Playwright E2E tests (results go to Allure)
	pnpm --filter @medbrains/web exec playwright test e2e/scenarios/

test-all: test-rust test-ts ## Run Rust + TypeScript tests
	@echo "All tests done. Results in qa/kiwi-results/"
	@echo "Run 'python3 qa/sync.py' to push cases to Kiwi."

# ── ship pipeline (Track 0.epsilon) ───────────────────────
#
# Three flavours:
#   make ship-quick   — local dev sanity (lint + typecheck + cargo check + audit)
#   make ship         — full CI gate (everything except deploy)
#   make ship-cold    — full release: ship + deploy to prod
#
# Each step is independently runnable as its own target. `ship` chains
# them so failures stop at the offending stage with a clear marker.

ship-quick: ## Local sanity: lint + typecheck + cargo check + audit (~5 min)
	@echo "── 1/4 lint ─────────────────────────────"
	@$(MAKE) -s lint
	@echo "── 2/4 typecheck ────────────────────────"
	@$(MAKE) -s check-frontend
	@echo "── 3/4 cargo check ──────────────────────"
	@$(MAKE) -s check-backend
	@echo "── 4/4 screen audit ────────────────────"
	@python3 ../scripts/audit_screens.py
	@echo "✅ ship-quick clean."

ship: ## Full CI gate (no deploy). Includes full E2E before release build.
	@echo "── 1/10 lint ─────────────────────────────"
	@$(MAKE) -s lint
	@echo "── 2/10 typecheck (frontend) ─────────────"
	@$(MAKE) -s check-frontend
	@echo "── 3/10 cargo check ──────────────────────"
	@$(MAKE) -s check-backend
	@echo "── 4/10 unit tests ───────────────────────"
	@$(MAKE) -s test-all
	@echo "── 5/10 API + UI + type contract ─────────"
	@$(MAKE) -s check-api
	@$(MAKE) -s check-ui-api
	@$(MAKE) -s check-ui-permission-match-strict
	@$(MAKE) -s check-types
	@$(MAKE) -s check-nav-drift
	@echo "── 6/10 RLS + audit + tenant + tracing + sqlx ──"
	@$(MAKE) -s check-rls
	@$(MAKE) -s check-tenant-leak
	@$(MAKE) -s check-runtime-sqlx
	@$(MAKE) -s check-audit
	@$(MAKE) -s check-tracing
	@echo "── 7/10 compliance (region/PCI/egress) ──"
	@$(MAKE) -s check-region-pinning
	@$(MAKE) -s check-no-card-logging
	@$(MAKE) -s check-egress-allowlist
	@$(MAKE) -s check-migration-headers
	@$(MAKE) -s check-migration-immutable
	@echo "── 8/10 screen audit (strict) + coverage ratchet ──"
	@python3 ../scripts/audit_screens.py --strict
	@$(MAKE) -s coverage-ledger-check
	@echo "── 9/10 full E2E gate ───────────────────"
	@$(MAKE) -s e2e-full
	@echo "── 10/10 release build ──────────────────"
	@$(MAKE) -s build
	@echo "✅ ship clean — ready to deploy."

ship-cold: ship ## Full ship + deploy to prod (Starter tier; host from TF_VAR_domain in infra/.env)
	@echo "── deploy ──────────────────────────────"
	@cd infra/terraform/envs/standalone/hospital-a && $(MAKE) apply
	@echo "── post-deploy smoke ───────────────────"
	@set -a; . infra/.env; set +a; curl -sS --fail --max-time 10 "https://$${TF_VAR_domain:?Set TF_VAR_domain in infra/.env}/api/health" > /dev/null \
		&& echo "✅ /api/health 200" \
		|| { echo "❌ /api/health failed"; exit 1; }
	@echo "✅ ship-cold complete."

hotpush-ui: ## Build and deploy only the web SPA to the standalone host
	@set -euo pipefail; \
	if [ -f infra/.env ]; then set -a; . infra/.env; set +a; fi; \
	: "$${TF_VAR_ssh_private_key_path:?Set TF_VAR_ssh_private_key_path in infra/.env}"; \
	DOMAIN="$${TF_VAR_domain:?Set TF_VAR_domain in infra/.env}"; \
	SSH_ENDPOINT="$$(cd infra/terraform/envs/standalone/hospital-a && terraform output -raw ssh_endpoint 2>/dev/null || true)"; \
	if [ -z "$$SSH_ENDPOINT" ] || [ "$$SSH_ENDPOINT" = "null" ]; then SSH_ENDPOINT="ubuntu@$$DOMAIN"; fi; \
	echo "── hotpush-ui: typecheck web ───────────"; \
	pnpm --filter @medbrains/web typecheck; \
	echo "── hotpush-ui: build web ───────────────"; \
	pnpm --filter @medbrains/web build; \
	echo "── hotpush-ui: upload SPA ──────────────"; \
	rsync -az --delete -e "ssh -i $${TF_VAR_ssh_private_key_path} -o StrictHostKeyChecking=no" apps/web/dist/ "$$SSH_ENDPOINT:/tmp/medbrains-web-hotpush/"; \
	ssh -i "$${TF_VAR_ssh_private_key_path}" -o StrictHostKeyChecking=no "$$SSH_ENDPOINT" "sudo rm -rf /var/www/medbrains && sudo mkdir -p /var/www/medbrains && sudo cp -r /tmp/medbrains-web-hotpush/. /var/www/medbrains/ && sudo chown -R medbrains:medbrains /var/www/medbrains && rm -rf /tmp/medbrains-web-hotpush"; \
	echo "── hotpush-ui: post-deploy smoke ───────"; \
	curl -sS --fail --max-time 10 "https://$$DOMAIN/api/health" > /dev/null; \
	echo "✅ hotpush-ui complete: https://$$DOMAIN"

ship-help: ## Document each ship-pipeline stage
	@echo "make ship-quick    — ~5 min  — local dev sanity"
	@echo "make ship          — ~15 min — full CI gate (no deploy)"
	@echo "make ship-cold     — ~25 min — ship + deploy"
	@echo ""
	@echo "Per-stage targets:"
	@echo "  lint, check-frontend, check-backend, test-all,"
	@echo "  check-api, check-ui-api, check-types, check-nav-drift,"
	@echo "  check-rls, check-tenant-leak, check-audit, check-tracing,"
	@echo "  check-region-pinning, check-no-card-logging,"
	@echo "  check-egress-allowlist, check-migration-headers, e2e-full, build"

kiwi-up: ## Start Kiwi TCMS under Apple container (behind the dev proxy; needs `make dev` running)
	scripts/dev/kiwi.sh start
	@echo "Kiwi TCMS: $(DEV_KIWI_HTTPS_ORIGIN)"
	@echo "  Served through the MedBrains proxy on the shared dev certificate."
	@echo "  Its own HTTPS listener is not published; run 'make dev' for TLS."

kiwi-sync: ## Sync YAML test cases → Kiwi TCMS
	python3 qa/sync.py

test-coverage: ## Show QA coverage report from YAML registry
	python3 qa/coverage-report.py

test-report: ## Show QA test coverage report
	python3 qa/coverage-report.py

# ── Hybrid (cloud + on-prem) deployment ────────────────────
# Per-tenant lifecycle. TENANT=hospital-A is the directory under
# infra/terraform/envs/tenants/. _template/ is copied to a new
# directory and customized for each real hospital.

TENANTS_DIR := infra/terraform/envs/tenants

hybrid-init: ## Initialize a new tenant from the template (TENANT=hospital-A)
	@if [ -z "$(TENANT)" ]; then echo "TENANT= required (e.g. make hybrid-init TENANT=hospital-A)"; exit 2; fi
	@if [ -d $(TENANTS_DIR)/$(TENANT) ]; then echo "Tenant $(TENANT) already exists at $(TENANTS_DIR)/$(TENANT)"; exit 1; fi
	@cp -r $(TENANTS_DIR)/_template $(TENANTS_DIR)/$(TENANT)
	@echo "Created $(TENANTS_DIR)/$(TENANT). Edit terraform.tfvars before running hybrid-up."

hybrid-up: ## Provision cloud + on-prem stacks for a tenant (TENANT=hospital-A)
	@if [ -z "$(TENANT)" ]; then echo "TENANT= required"; exit 2; fi
	@if [ ! -d $(TENANTS_DIR)/$(TENANT) ]; then echo "Tenant dir $(TENANTS_DIR)/$(TENANT) missing — run hybrid-init first"; exit 1; fi
	cd $(TENANTS_DIR)/$(TENANT) && terraform init
	cd $(TENANTS_DIR)/$(TENANT) && terraform apply -auto-approve

hybrid-plan: ## Plan changes for a tenant without applying (TENANT=hospital-A)
	@if [ -z "$(TENANT)" ]; then echo "TENANT= required"; exit 2; fi
	cd $(TENANTS_DIR)/$(TENANT) && terraform plan

hybrid-smoke: ## Run hybrid smoke tests (Headscale + Patroni + outbox path)
	@if [ -z "$(TENANT)" ]; then echo "TENANT= required"; exit 2; fi
	@bash scripts/hybrid-smoke.sh $(TENANT)

hybrid-down: ## Destroy a tenant's stacks (DESTRUCTIVE — irreversible without backups)
	@if [ -z "$(TENANT)" ]; then echo "TENANT= required"; exit 2; fi
	@echo "About to destroy tenant $(TENANT). Press Ctrl+C to abort, Enter to continue."
	@read _
	cd $(TENANTS_DIR)/$(TENANT) && terraform destroy -auto-approve

hybrid-tf-validate: ## Validate every hybrid TF module without applying
	@for d in infra/terraform/modules/headscale \
	          infra/terraform/modules/bridge-ingress \
	          infra/terraform/modules-onprem/k3s-cluster \
	          infra/terraform/modules-onprem/bridge-agent \
	          infra/terraform/modules-onprem/patroni-onprem \
	          infra/terraform/modules-onprem-baremetal/k3s-baremetal \
	          infra/terraform/modules-onprem-baremetal/patroni-baremetal; do \
	    echo "→ $$d"; \
	    (cd "$$d" && terraform init -backend=false -no-color > /dev/null && terraform validate -no-color) || exit $$?; \
	done
	@echo "✓ all hybrid modules valid"

check-fabricated-print: ## Find printed documents that invent their contents
	python3 scripts/check_fabricated_print_data.py

# ── Demo hospital (G2DEMO) ─────────────────────────────────────────
DEMO_PGPORT ?= 5435
DEMO_MONTHS ?= 12
DEMO_TARGET_CRORE ?= 10
.PHONY: demo-seed demo-seed-history demo-restore
demo-seed: ## Seed the G2DEMO demo hospital through the API (scripts/demo-seed/README.md)
	python3 scripts/demo-seed/run_all.py

demo-seed-history: ## Import DEMO_MONTHS of G2DEMO history worth ~DEMO_TARGET_CRORE crore through Admin -> Import history
	cd scripts/demo-seed && python3 run_history.py --months $(DEMO_MONTHS) --target-crore $(DEMO_TARGET_CRORE)

demo-restore: ## Restore a demo snapshot into a NEW database (DEMO_DUMP=… DEMO_DB=…)
	@test -n "$(DEMO_DUMP)" -a -f "$(DEMO_DUMP)" || { echo "DEMO_DUMP must name a pg_dump -Fc file"; exit 1; }
	@test -n "$(DEMO_DB)" || { echo "DEMO_DB must name the new database"; exit 1; }
	@test "$(DEMO_DB)" != "medbrains" || { echo "refusing to restore over the shared medbrains database"; exit 1; }
	@set -e; PW="$${PGPASSWORD:-$$(grep -s '^DATABASE_URL' .env | sed -E 's#.*//[^:]+:([^@]+)@.*#\1#')}"; \
	PSQL="psql -w -h localhost -p $(DEMO_PGPORT) -U medbrains"; \
	EXISTS=$$(PGPASSWORD="$$PW" $$PSQL -d postgres -Atc "select 1 from pg_database where datname='$(DEMO_DB)'"); \
	test -z "$$EXISTS" || { echo "database $(DEMO_DB) already exists; pick a new name"; exit 1; }; \
	PGPASSWORD="$$PW" createdb -w -h localhost -p $(DEMO_PGPORT) -U medbrains "$(DEMO_DB)"; \
	PGPASSWORD="$$PW" pg_restore -w -h localhost -p $(DEMO_PGPORT) -U medbrains -d "$(DEMO_DB)" --no-owner "$(DEMO_DUMP)"; \
	echo "restored $(DEMO_DUMP) into $(DEMO_DB) on :$(DEMO_PGPORT)"

# ── MedBrains OS image (RFCs/RFC-HOSPITAL-OS.md §8b; os/README.md) ──────────
OS_ARCH_TRIPLE = $(if $(filter arm64,$(or $(ARCH),arm64)),aarch64-unknown-linux-gnu,x86_64-unknown-linux-gnu)
OS_TARGET_DIR ?= /tmp/mb-target-osimage

.PHONY: os-image os-boot
os-image: ## Build the MedBrains OS disk image (ARCH=arm64|x86-64, DEBUG=1 for a serial root shell)
	bash scripts/build_guard.sh --wait
	# jemalloc's build runs make itself, and would read this make's ARCH=... as a target. It also
	# takes macOS ar and ranlib unless told, which index Linux objects as Mach-O and break the link.
	env -u MAKEFLAGS -u ARCH CARGO_ZIGBUILD_ZIG_COMMAND="$(CURDIR)/scripts/zig-cc-wrapper.sh" AR="zig ar" RANLIB="zig ranlib" CARGO_TARGET_DIR=$(OS_TARGET_DIR) SQLX_OFFLINE=true cargo zigbuild --release --target=$(OS_ARCH_TRIPLE).2.36 -p medbrains-server --bin medbrains-server -p medbrains-os-setup --bin medbrains-os-setup -p medbrains-os-update --bin medbrains-os-update -p medbrains-agent --bin medbrains-agent -p medbrains-proxy --bin medbrains-front
	OS_TARGET_DIR=$(OS_TARGET_DIR)-kanidm os/build-kanidm.sh --arch $(or $(ARCH),arm64)
	pnpm turbo run build --filter=@medbrains/web...
	CARGO_TARGET_DIR=$(OS_TARGET_DIR) os/build.sh --arch $(or $(ARCH),arm64) $(if $(DEBUG),--debug)

os-test: ## Boot a debug image and check security, boot and memory (IMAGE=path/to/image.raw)
	bash scripts/build_guard.sh --wait
	cargo run -q -p medbrains-os-test -- $(IMAGE)

os-test-updates: ## Prove A/B updates on real QEMU machines (IMAGE=path/to/image.raw BUNDLES=path)
	bash scripts/build_guard.sh --wait
	cargo run -q -p medbrains-os-test -- $(IMAGE) updates $(BUNDLES)

os-boot: ## Boot the built arm64 image in QEMU (FRESH=1 for a brand-new box)
	os/qemu-run.sh $(if $(FRESH),--fresh)
