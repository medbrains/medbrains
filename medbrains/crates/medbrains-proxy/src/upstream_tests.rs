use super::{MedBrainsProxy, ProxyConfig, https_redirect};

/// Two hospitals on one proxy, with hospital 1's edge daemon and ICD sidecar as overrides.
const CONFIG: &str = r#"
    [[edge_policies]]
    prefix = "/ws"
    upstream = "127.0.0.1:7811"

    [[edge_policies]]
    prefix = "/icd/"
    upstream = "127.0.0.1:8382"

    [[routes]]
    domain = "hospital-1.example.in"
    upstream = "127.0.0.1:3000"

    [[routes]]
    domain = "hospital-2.example.in"
    upstream = "127.0.0.1:3010"
"#;

/// The upstream a request for `host` and `path` reaches under [`CONFIG`].
fn upstream(host: &str, path: &str) -> anyhow::Result<String> {
    let cfg: ProxyConfig = toml::from_str(CONFIG)?;
    let proxy = MedBrainsProxy::from_config(&cfg)?;
    let route = proxy
        .routes
        .get(host)
        .ok_or_else(|| anyhow::anyhow!("route {host}"))?;
    let policy = proxy.edge_policy_for_route(route, path);
    Ok(MedBrainsProxy::upstream_for(route, &policy).to_owned())
}

#[test]
fn a_second_hospital_never_reaches_the_first_hospitals_overrides() -> anyhow::Result<()> {
    for path in [
        "/ws/queue/abc",
        "/ws/counter-display",
        "/ws/anything",
        "/icd/search",
        "/api/x",
    ] {
        assert_eq!(
            upstream("hospital-2.example.in", path)?,
            "127.0.0.1:3010",
            "{path}"
        );
    }
    Ok(())
}

#[test]
fn the_token_board_socket_reaches_the_server_that_served_the_page() -> anyhow::Result<()> {
    assert_eq!(
        upstream("hospital-1.example.in", "/ws/queue/abc")?,
        "127.0.0.1:3000"
    );
    assert_eq!(
        upstream("hospital-1.example.in", "/ws/counter-display")?,
        "127.0.0.1:3000"
    );
    Ok(())
}

#[test]
fn the_first_hospital_keeps_its_edge_daemon_and_icd_sidecar() -> anyhow::Result<()> {
    assert_eq!(
        upstream("hospital-1.example.in", "/ws/sync")?,
        "127.0.0.1:7811"
    );
    assert_eq!(
        upstream("hospital-1.example.in", "/icd/search")?,
        "127.0.0.1:8382"
    );
    Ok(())
}

#[test]
fn plain_http_for_an_unlisted_host_is_refused_not_sent_to_another_hospital() {
    let routes = [
        "hospital-1.example.in".to_owned(),
        "hospital-2.example.in".to_owned(),
    ];
    assert_eq!(
        https_redirect(&routes, Some("hospital-3.example.in"), "/"),
        None
    );
    assert_eq!(https_redirect(&routes, None, "/"), None);
    assert_eq!(
        https_redirect(&routes, Some("hospital-2.example.in"), "/opd?x=1").as_deref(),
        Some("https://hospital-2.example.in/opd?x=1")
    );
}
