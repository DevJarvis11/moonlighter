# Moonlighter: shortcuts for the pnpm scripts. Run `make` to see them.
# Usage examples:
#   make setup          # first time: install, start Postgres
#   make dashboard      # Mission Control on http://127.0.0.1:4646
#   make night          # start a night (HOURS=7 BUDGET=6 by default)
#   make stop           # ask the running night to stop after its current step

HOURS ?= 7
BUDGET ?= 40
PORT ?= 4646
NIGHT ?=
REPO ?= DevJarvis11/streamlink

.DEFAULT_GOAL := help
.PHONY: help setup install db db-stop dashboard night resume stop scout report verify demo test lint typecheck check

help: ## Show this list
	@awk 'BEGIN {FS = ":.*## "} /^[a-z-]+:.*## / {printf "  \033[1mmake %-11s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@echo ""
	@echo "  Options: HOURS=$(HOURS) BUDGET=$(BUDGET) PORT=$(PORT) NIGHT=<night id> (report/verify)"

setup: install db ## First time: install dependencies and start Postgres
	@test -f .env || { cp .env.example .env; echo "Created .env from .env.example: fill in the keys before 'make night'."; }

install: ## Install dependencies (pnpm install)
	pnpm install

db: ## Start Postgres in Docker (port 54329)
	docker compose up -d db

db-stop: ## Stop Postgres
	docker compose stop db

dashboard: db ## Open Mission Control on http://127.0.0.1:4646 (or PORT=...)
	pnpm crew dashboard --port $(PORT)

night: db ## Start a night in this terminal (HOURS, BUDGET)
	@rm -f STOP
	pnpm crew run --hours $(HOURS) --budget $(BUDGET)

resume: db ## Continue an interrupted night from its last checkpoint
	pnpm crew run --hours $(HOURS) --budget $(BUDGET)

stop: ## Stop the running night cleanly after its current step
	@date -u +"requested with make stop at %Y-%m-%dT%H:%M:%SZ" > STOP
	@echo "STOP file written: the crew stops after its current step."

scout: db ## Preview the issues the crew would fix (changes nothing, no model calls)
	pnpm crew scout --dry-run

report: db ## Write the Morning Report for the latest night (or NIGHT=<id>)
	pnpm crew report $(if $(NIGHT),--night $(NIGHT),)

verify: ## Check a night's run log covers 6 hours: make verify NIGHT=<id>
	@test -n "$(NIGHT)" || { echo "Usage: make verify NIGHT=<night id>   (files are in runs/)"; ls -1 runs/*.jsonl | tail -5; exit 1; }
	pnpm verify:run runs/$(NIGHT).jsonl --repo $(REPO)

demo: db ## Crash-and-resume demo with fakes: no keys, no cost
	pnpm demo:pull-the-plug

test: ## Run all tests
	pnpm test

lint: ## Lint
	pnpm lint

typecheck: ## Typecheck
	pnpm typecheck

check: lint typecheck test ## Lint, typecheck and test
