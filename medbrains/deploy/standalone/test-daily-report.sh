#!/usr/bin/env bash
# Stubbed regression test for medbrains-daily-report per-hospital recipients (#6058).
# Runs without a live Postgres instance using stub psql and medbrains-send-mail.
#   bash deploy/standalone/test-daily-report.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPORT="$HERE/medbrains-daily-report"
DB_ROLES="$HERE/db-roles.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/bin"

# Stub psql routes by SQL content and tenant argument.
cat > "$TMP/bin/psql" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
tenant=""
sql=""
prev=""
for arg in "$@"; do
    if [[ "$prev" == "-v" && "$arg" == tenant=* ]]; then
        tenant="${arg#tenant=}"
    elif [[ "$prev" == "-c" ]]; then
        sql="$arg"
    fi
    prev="$arg"
done
if [[ -z "$sql" ]]; then
    sql="$(cat)"
fi
if [[ "$sql" == *"FROM tenants WHERE is_active"* ]]; then
    cat "$TEST_TENANTS"
    exit 0
fi
if [[ "$sql" == *"FROM tenant_settings"* ]]; then
    if [[ "${TEST_RECIPIENT_FAIL_TENANT:-}" == "$tenant" ]]; then
        echo "ERROR: permission denied for table tenant_settings" >&2
        exit 1
    fi
    awk -F'\t' -v t="$tenant" '$1 == t { print $2 }' "$TEST_RECIPIENTS"
    exit 0
fi
if [[ "$sql" == *"FROM encounters"* ]]; then
    if [[ "${TEST_REPORT_FAIL_TENANT:-}" == "$tenant" ]]; then
        echo "ERROR: relation encounters does not exist" >&2
        exit 1
    fi
    case "$tenant" in
        11111111-1111-1111-1111-111111111111)
            printf 'date\t2026-12-31\tThu 31 Dec 2026\tThursday\tAsia/Kolkata\n'
            printf 'visits\tOPD visits\t42\t40\t35\n'
            printf 'dept\tAlpha Cardiology\t42\t40\t35\n'
            ;;
        22222222-2222-2222-2222-222222222222)
            printf 'date\t2026-12-31\tThu 31 Dec 2026\tThursday\tAsia/Kolkata\n'
            printf 'visits\tOPD visits\t9\t7\t6\n'
            printf 'dept\tBeta Orthopaedics\t9\t7\t6\n'
            ;;
    esac
    exit 0
fi
echo "unexpected stub psql query: $sql" >&2
exit 9
EOF
chmod +x "$TMP/bin/psql"

# Stub mail sender records each call's recipient, subject, and body text.
cat > "$TMP/bin/send-mail" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
to="$1"
subj="$2"
txt="$3"
{
    printf 'TO=%s\n' "$to"
    printf 'SUBJ=%s\n' "$subj"
    cat "$txt"
    printf '===END===\n'
} >> "$TEST_SENT_LOG"
EOF
chmod +x "$TMP/bin/send-mail"

fail=0
assert_eq() { # label expected actual
    if [[ "$2" == "$3" ]]; then
        echo "ok   $1"
    else
        echo "FAIL $1: expected '$2', got '$3'" >&2
        fail=1
    fi
}
assert_contains() { # label file needle
    if grep -Fq "$3" "$2"; then
        echo "ok   $1"
    else
        echo "FAIL $1: missing '$3' in $2" >&2
        fail=1
    fi
}
assert_not_contains() { # label file needle
    if ! grep -Fq "$3" "$2"; then
        echo "ok   $1"
    else
        echo "FAIL $1: unexpected '$3' in $2" >&2
        fail=1
    fi
}

run_case() { # env_overrides...
    : > "$TMP/sent.log"
    : > "$TMP/stderr.log"
    env PATH="$TMP/bin:$PATH" \
        REPORT_DATABASE_URL="postgres://medbrains_report:pw@localhost:5432/medbrains" \
        MEDBRAINS_SEND_MAIL="$TMP/bin/send-mail" \
        TEST_TENANTS="$TMP/tenants.tsv" \
        TEST_RECIPIENTS="$TMP/recipients.tsv" \
        TEST_SENT_LOG="$TMP/sent.log" \
        "$@" \
        bash "$REPORT" 2>"$TMP/stderr.log"
}

TA="11111111-1111-1111-1111-111111111111"
TB="22222222-2222-2222-2222-222222222222"

# Case 1: Two active tenants with distinct recipients; fallback env var unused.
printf '%s\tHospital A\n%s\tHospital B\n' "$TA" "$TB" > "$TMP/tenants.tsv"
printf '%s\ta1@hosp-a.org,a2@hosp-a.org\n%s\tb@hosp-b.org\n' "$TA" "$TB" > "$TMP/recipients.tsv"
run_case DAILY_REPORT_TO="fallback@ops.org"
assert_eq "case1 email count" "2" "$(grep -c '^TO=' "$TMP/sent.log")"
assert_contains "case1 A recipient" "$TMP/sent.log" "TO=a1@hosp-a.org,a2@hosp-a.org"
assert_contains "case1 B recipient" "$TMP/sent.log" "TO=b@hosp-b.org"
assert_not_contains "case1 fallback unused" "$TMP/sent.log" "fallback@ops.org"
# Verify tenant B's report never goes to tenant A's list.
awk '/^TO=a1@hosp-a.org/{in_a=1} /^===END===/{in_a=0} in_a' "$TMP/sent.log" > "$TMP/to_a.txt"
assert_contains "case1 A sees Alpha Cardiology" "$TMP/to_a.txt" "Alpha Cardiology"
assert_not_contains "case1 A never sees Beta Orthopaedics" "$TMP/to_a.txt" "Beta Orthopaedics"
assert_not_contains "case1 A never sees Hospital B" "$TMP/to_a.txt" "Hospital B"

# Case 2: Multi-tenant where B has no recipients -> skipped & logged, no fallback.
printf '%s\ta@hosp-a.org\n%s\t\n' "$TA" "$TB" > "$TMP/recipients.tsv"
run_case DAILY_REPORT_TO="fallback@ops.org"
assert_eq "case2 only A emailed" "1" "$(grep -c '^TO=' "$TMP/sent.log")"
assert_not_contains "case2 fallback unused" "$TMP/sent.log" "fallback@ops.org"
assert_not_contains "case2 B not sent to A" "$TMP/sent.log" "Beta Orthopaedics"
assert_contains "case2 skip logged" "$TMP/stderr.log" "SKIP: tenant=Hospital B"

# Case 3: Single-tenant without setting -> falls back to DAILY_REPORT_TO.
printf '%s\tHospital A\n' "$TA" > "$TMP/tenants.tsv"
: > "$TMP/recipients.tsv"
run_case DAILY_REPORT_TO="solo@hosp-a.org"
assert_eq "case3 email count" "1" "$(grep -c '^TO=' "$TMP/sent.log")"
assert_contains "case3 fallback used" "$TMP/sent.log" "TO=solo@hosp-a.org"

# Case 4: Single-tenant with setting -> setting wins over DAILY_REPORT_TO.
printf '%s\tsetting@hosp-a.org\n' "$TA" > "$TMP/recipients.tsv"
run_case DAILY_REPORT_TO="fallback@ops.org"
assert_contains "case4 setting wins" "$TMP/sent.log" "TO=setting@hosp-a.org"
assert_not_contains "case4 fallback unused" "$TMP/sent.log" "fallback@ops.org"

# Case 5: Multi-tenant where B report fails -> failure email goes only to B, exit 1.
printf '%s\tHospital A\n%s\tHospital B\n' "$TA" "$TB" > "$TMP/tenants.tsv"
printf '%s\ta@hosp-a.org\n%s\tb@hosp-b.org\n' "$TA" "$TB" > "$TMP/recipients.tsv"
if run_case DAILY_REPORT_TO="fallback@ops.org" TEST_REPORT_FAIL_TENANT="$TB"; then
    echo "FAIL case5 expected non-zero exit" >&2
    fail=1
else
    echo "ok   case5 exits non-zero on failure"
fi
awk '/^TO=a@hosp-a.org/{in_a=1} /^===END===/{in_a=0} in_a' "$TMP/sent.log" > "$TMP/to_a.txt"
awk '/^TO=b@hosp-b.org/{in_b=1} /^===END===/{in_b=0} in_b' "$TMP/sent.log" > "$TMP/to_b.txt"
assert_not_contains "case5 A never sees B failure" "$TMP/to_a.txt" "couldn't be generated"
assert_contains "case5 B gets own failure" "$TMP/to_b.txt" "couldn't be generated"
assert_not_contains "case5 fallback unused" "$TMP/sent.log" "fallback@ops.org"

# Case 6: Multi-tenant where B recipient lookup fails -> no email sent for B, exit 1.
if run_case DAILY_REPORT_TO="fallback@ops.org" TEST_RECIPIENT_FAIL_TENANT="$TB"; then
    echo "FAIL case6 expected non-zero exit" >&2
    fail=1
else
    echo "ok   case6 exits non-zero on lookup failure"
fi
assert_eq "case6 only A emailed" "1" "$(grep -c '^TO=' "$TMP/sent.log")"
assert_not_contains "case6 fallback unused" "$TMP/sent.log" "fallback@ops.org"
assert_not_contains "case6 B never leaked to A" "$TMP/sent.log" "Beta Orthopaedics"

# Case 7: db-roles.sh restricts medbrains_report to reports.daily_report_to only.
# shellcheck source=medbrains/deploy/standalone/db-roles.sh
. "$DB_ROLES"
db_report_role_sql "dummy" > "$TMP/grants.sql"
assert_contains "case7 column grant present" "$TMP/grants.sql" \
    "GRANT SELECT (tenant_id, category, key, value, deleted_at) ON public.tenant_settings TO medbrains_report;"
assert_contains "case7 restrictive policy present" "$TMP/grants.sql" \
    "AS RESTRICTIVE FOR SELECT TO medbrains_report"
assert_contains "case7 policy pinned to reports.daily_report_to" "$TMP/grants.sql" \
    "USING (category = 'reports' AND key = 'daily_report_to');"

exit "$fail"
