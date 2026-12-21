#!/usr/bin/env bash
# Pull-the-plug demo script for keyless demo mode
#
# Requirements: Docker, Node >= 22.18, pnpm, python3
# No API keys needed - runs entirely offline with fake integrations
#
# Usage: pnpm demo:pull-the-plug
#
# This script demonstrates that crew work survives SIGKILL:
# 1. Starts the crew in demo mode
# 2. Waits until a work item is mid-job (waiting for SonarQube gate)
# 3. Kills the process with SIGKILL (pull the plug)
# 4. Restarts the crew, which carries on from where it stopped
# 5. Verifies all items complete successfully

set -euo pipefail

# Configuration
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"
DB_CONTAINER="db"
DB_NAME="moonlighter_demo"
DB_USER="moonlighter"
LOG_DIR="$ROOT_DIR/runs"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
LOG_FILE="$LOG_DIR/pull-the-plug-${TIMESTAMP}.log"
MAX_WAIT_SECONDS=120
POLL_INTERVAL_SECONDS=1

# Create log directory if needed
mkdir -p "$LOG_DIR"

echo "=== Pull-the-plug Demo ==="
echo ""

# Step 1: Preconditions - Docker db healthy and database ready
echo "Step 1: Checking Docker db is healthy..."

# Check if docker compose is available
if ! command -v docker &> /dev/null; then
    echo "Error: Docker is required but not found"
    exit 1
fi

# Wait for db container to be healthy
check_db_health() {
    docker compose ps "$DB_CONTAINER" 2>/dev/null | grep -q "healthy" || \
    docker compose ps "$DB_CONTAINER" 2>/dev/null | grep -q "running"
}

if ! check_db_health; then
    echo "Starting db container..."
    docker compose up -d "$DB_CONTAINER"
    
    # Wait for health
    echo "Waiting for db to be healthy..."
    for i in $(seq 1 30); do
        if check_db_health; then
            echo "db is healthy"
            break
        fi
        sleep 1
    done
    
    if ! check_db_health; then
        echo "Error: db container did not become healthy"
        exit 1
    fi
fi

# Check if moonlighter_demo database exists
DB_EXISTS=$(docker compose exec -T "$DB_CONTAINER" psql -U "$DB_USER" -d moonlighter -tc \
    "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" 2>/dev/null || echo "")

if [ -z "$DB_EXISTS" ]; then
    echo "Creating database $DB_NAME..."
    docker compose exec -T "$DB_CONTAINER" psql -U "$DB_USER" -d moonlighter -c \
        "CREATE DATABASE $DB_NAME" 2>/dev/null || true
fi

# Reset: drop and recreate database, remove .demo directory
echo "Resetting demo environment..."
docker compose exec -T "$DB_CONTAINER" psql -U "$DB_USER" -d moonlighter -c \
    "DROP DATABASE IF EXISTS $DB_NAME" 2>/dev/null || true
docker compose exec -T "$DB_CONTAINER" psql -U "$DB_USER" -d moonlighter -c \
    "CREATE DATABASE $DB_NAME" 2>/dev/null || true

# Remove .demo directory
rm -rf "$ROOT_DIR/.demo"

echo "Database reset complete"
echo ""

# Step 2: Start the crew in its own process group
echo "Step 2: Starting crew in demo mode..."

# Start setsid process group
setsid pnpm crew run --demo --max-items 3 > "$LOG_FILE" 2>&1 &
CREW_PID=$!
CREW_PGID=$(ps -o pgid= -p "$CREW_PID" | tr -d ' ')

echo "Crew started with PID $CREW_PID, PGID $CREW_PGID"
echo "Logging to $LOG_FILE"
echo ""

# Step 3: Wait until the newest checkpoint has completedNodeIds containing "open_pr"
echo "Step 3: Waiting for first work item to reach 'open_pr' step..."

WAIT_START=$(date +%s)
ISSUE_KEY=""
SUPERSTEP=""

while true; do
    NOW=$(date +%s)
    ELAPSED=$((NOW - WAIT_START))
    
    if [ $ELAPSED -ge $MAX_WAIT_SECONDS ]; then
        echo "Error: Timeout waiting for 'open_pr' checkpoint"
        kill -9 -- -"$CREW_PGID" 2>/dev/null || true
        exit 1
    fi
    
    # Check if crew process is still running
    if ! kill -0 "$CREW_PID" 2>/dev/null; then
        echo "Error: Crew process exited before reaching 'open_pr' checkpoint"
        echo ""
        echo "Last 30 lines of log:"
        tail -30 "$LOG_FILE"
        exit 1
    fi
    
    # Query the latest checkpoint for the first work item
    # Get work items with status 'in_progress'
    RESULT=$(docker compose exec -T "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -At -c \
        "SELECT w.issue_key, c.checkpoint->>'superstep' as superstep, c.checkpoint->'completedNodeIds' as completed
         FROM work_items w
         JOIN checkpoints c ON c.work_item_id = w.id
         WHERE w.status = 'in_progress'
         ORDER BY c.created_at DESC
         LIMIT 1" 2>/dev/null || echo "")
    
    if [ -n "$RESULT" ]; then
        # Parse result: issue_key|superstep|completed_node_ids
        ISSUE_KEY=$(echo "$RESULT" | cut -d'|' -f1)
        SUPERSTEP=$(echo "$RESULT" | cut -d'|' -f2)
        COMPLETED=$(echo "$RESULT" | cut -d'|' -f3)
        
        # Check if 'open_pr' is in completed nodes
        if echo "$COMPLETED" | grep -q "open_pr"; then
            echo "Found 'open_pr' checkpoint for $ISSUE_KEY at step $SUPERSTEP"
            break
        fi
    fi
    
    sleep $POLL_INTERVAL_SECONDS
done

sleep 2  # Give it a moment to continue

echo ""

# Step 4: Pull the plug
echo "Step 4: Pulling the plug mid-job..."
kill -9 -- -"$CREW_PGID"
echo "Pulled the plug mid-job: $ISSUE_KEY was waiting for the SonarQube gate (step $SUPERSTEP)"

# Show PRs in github state
GITHUB_STATE="$ROOT_DIR/.demo/github.json"
if [ -f "$GITHUB_STATE" ]; then
    echo ""
    echo "PRs in github state:"
    cat "$GITHUB_STATE" | python3 -m json.tool 2>/dev/null || cat "$GITHUB_STATE"
fi

echo ""

# Step 5: Restart
echo "Step 5: Restarting crew..."

# Resume from checkpoint
pnpm crew resume --demo --until-empty >> "$LOG_FILE" 2>&1

# Run again to finish queue
pnpm crew run --demo --max-items 3 --until-empty >> "$LOG_FILE" 2>&1

echo "Crew completed"
echo ""

# Step 6: Proof - verify everything completed correctly
echo "Step 6: Verifying results..."

ERRORS=()

# Check 1: The killed item ended "merged"
STATUS=$(docker compose exec -T "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -At -c \
    "SELECT status FROM work_items WHERE issue_key = '$ISSUE_KEY'" 2>/dev/null || echo "")

if [ "$STATUS" != "merged" ]; then
    ERRORS+=("Item $ISSUE_KEY has status '$STATUS', expected 'merged'")
fi

# Check 2: Exactly one PR for the branch (no duplicate PR after restart)
if [ -f "$GITHUB_STATE" ]; then
    PR_COUNT=$(python3 -c "
import json
import sys
with open('$GITHUB_STATE') as f:
    state = json.load(f)
branch = 'night/$ISSUE_KEY'
count = sum(1 for pr in state['prs'] if pr['branch'] == branch)
print(count)
" 2>/dev/null || echo "0")
    
    if [ "$PR_COUNT" != "1" ]; then
        ERRORS+=("Found $PR_COUNT PRs for branch night/$ISSUE_KEY, expected 1")
    fi
else
    ERRORS+=("GitHub state file not found")
fi

# Check 3: Log shows a "resumed" line for the killed item
if [ -f "$LOG_FILE" ]; then
    if ! grep -q "\"msg\":\"resumed\"" "$LOG_FILE"; then
        ERRORS+=("Log does not contain 'resumed' message")
    fi
else
    ERRORS+=("Log file not found")
fi

# Check 4: All 3 items merged
MERGED_COUNT=$(docker compose exec -T "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -At -c \
    "SELECT COUNT(*) FROM work_items WHERE status = 'merged'" 2>/dev/null || echo "0")

if [ "$MERGED_COUNT" != "3" ]; then
    ERRORS+=("Only $MERGED_COUNT items merged, expected 3")
fi

# Check 5: Origin main contains the 3 squash commits
TARGET_DIR="$ROOT_DIR/.demo/target"
if [ -d "$TARGET_DIR" ]; then
    COMMIT_COUNT=$(cd "$TARGET_DIR" && git log origin/main --oneline | grep -c "#[123]" || echo "0")
    if [ "$COMMIT_COUNT" != "3" ]; then
        ERRORS+=("Found $COMMIT_COUNT squash commits in origin/main, expected 3")
    fi
else
    ERRORS+=("Demo target directory not found")
fi

# Print results table
echo ""
echo "Verification Results:"
echo "====================="
printf "%-50s %s\n" "Check" "Result"
printf "%-50s %s\n" "-----" "------"
printf "%-50s %s\n" "Item $ISSUE_KEY ended merged" \
    $([ "$STATUS" = "merged" ] && echo "PASS" || echo "FAIL")
printf "%-50s %s\n" "Exactly one PR for branch" \
    $([ "$PR_COUNT" = "1" ] && echo "PASS" || echo "FAIL")
printf "%-50s %s\n" "Log shows 'resumed' message" \
    $(grep -q "\"msg\":\"resumed\"" "$LOG_FILE" 2>/dev/null && echo "PASS" || echo "FAIL")
printf "%-50s %s\n" "All 3 items merged" \
    $([ "$MERGED_COUNT" = "3" ] && echo "PASS" || echo "FAIL")
printf "%-50s %s\n" "Origin main has 3 squash commits" \
    $([ "$COMMIT_COUNT" = "3" ] && echo "PASS" || echo "FAIL")
echo ""

# Report errors
if [ ${#ERRORS[@]} -gt 0 ]; then
    echo "Errors found:"
    for err in "${ERRORS[@]}"; do
        echo "  - $err"
    done
    exit 1
fi

echo "All checks passed!"
echo ""
echo "Demo complete. The crew successfully recovered from SIGKILL and completed all work items."
