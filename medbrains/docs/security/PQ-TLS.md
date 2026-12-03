# Post-quantum TLS: keeping it, and checking a running box

PQC plan slice 1.1 (`docs/security/PQC-MIGRATION-PLAN.md`), refs #6289. The HTTPS front (`medbrains-proxy`)
offers the hybrid **X25519MLKEM768** first. rustls gets it from aws-lc-rs; its `ring` provider has
no ML-KEM and is classical only.

**Regressions** fail `make check-pq-tls` (CI "Audit checks"): a built package turning on
`rustls/ring` with no unexpired entry in `scripts/pq_tls_allowlist.txt`, `rustls::crypto::ring`
in our source, or the proxy losing aws-lc-rs, `prefer-post-quantum` or its handshake test. The
tests in `crates/medbrains-proxy/src/front/tls_tests.rs` prove the order:
`cargo test -p medbrains-proxy --bin medbrains-front tls`.

**A running box.** Needs OpenSSL 3.5+ where you check from; macOS's own `openssl` and `curl` are
LibreSSL and cannot offer the group, so use Homebrew's.

```sh
# Offer only the hybrid; a classical-only server refuses the handshake.
echo | openssl s_client -connect <host>:443 -servername <host> -tls1_3 -groups X25519MLKEM768 -brief
# Expect: "Negotiated TLS1.3 group: X25519MLKEM768"

curl -sv --curves X25519MLKEM768 https://<host>/ -o /dev/null 2>&1 | grep 'SSL connection'
# Expect: "SSL connection using TLSv1.3 / ... / X25519MLKEM768 / ..."
```

PostgreSQL is out of scope here: 17 cannot negotiate the hybrid (18 on OpenSSL 3.5 can, with
`ssl_groups`), and on one box the server reaches it over loopback.
