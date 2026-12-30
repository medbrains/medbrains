//! The edge's listening sockets: one per address family per port, and a process that dies when one
//! cannot be opened.
//!
//! `localhost` resolves to `::1` *and* `127.0.0.1`, and an iOS simulator tries `::1` first, so the
//! edge listens on both families. With only `0.0.0.0` bound that first attempt is refused, and
//! whether the request succeeds depends on how quickly the client falls back: the mobile apps
//! reached the dev stack intermittently, and a Detox run spent an hour being diagnosed as a
//! scrolling problem before the device log showed `::1.443 ... Connection refused`.

use pingora_core::listeners::TcpSocketOptions;
use pingora_core::listeners::tls::TlsSettings;
use pingora_core::services::listening::Service;
use pingora_http::RequestHeader;
use std::net::{Ipv6Addr, TcpListener};

/// How Pingora's service thread words the panic when it cannot open a listener.
pub(crate) const LISTENER_PANIC: &str = "Failed to build listeners";

/// Socket options for the `[::]` listeners: IPv6 only.
///
/// With Linux's default `net.ipv6.bindv6only=0`, `[::]` also claims the IPv4 port, collides with
/// the `0.0.0.0` listener, and Pingora retries and then gives up on the port. Setting the flag per
/// socket makes the answer the same whatever the sysctl says, and keeps IPv4 peers as plain IPv4
/// addresses rather than `::ffff:` mapped ones, which the edge's IPv4 rules would not match.
pub(crate) fn ipv6_only() -> TcpSocketOptions {
    let mut options = TcpSocketOptions::default();
    options.ipv6_only = Some(true);
    options
}

/// True if this machine can open an IPv6 socket at all.
///
/// A kernel booted with `ipv6.disable=1` cannot, and since a listener failure ends the process,
/// asking for `[::]` there would turn a working IPv4 edge into a restart loop.
pub(crate) fn ipv6_available() -> bool {
    TcpListener::bind((Ipv6Addr::UNSPECIFIED, 0)).is_ok()
}

/// Builds TLS listener settings with ALPN `h2` and `http/1.1` enabled so browsers and desktop
/// clients multiplex static chunks and API calls over one HTTP/2 connection instead of queuing
/// behind the 6-connection HTTP/1.1 limit.
pub(crate) fn build_tls_settings(
    cert: &str,
    key: &str,
    address: &str,
) -> anyhow::Result<TlsSettings> {
    let mut settings = TlsSettings::intermediate(cert, key)
        .map_err(|e| anyhow::anyhow!("failed to initialize TLS for {address}: {e}"))?;
    settings.enable_h2();
    Ok(settings)
}

/// Extracts the request target host from the HTTP/1.1 `Host` header or the HTTP/2 `:authority`
/// pseudo-header stored on `req.uri`.
pub(crate) fn request_host(req: &RequestHeader) -> Option<&str> {
    req.headers
        .get("host")
        .and_then(|value| value.to_str().ok())
        .or_else(|| req.uri.authority().map(|auth| auth.as_str()))
}

/// Listens on `port` on `0.0.0.0` and, where the machine has IPv6, on `[::]` IPv6-only.
///
/// `tls` is the certificate and key paths for an HTTPS port, `None` for plain HTTP.
/// `TlsSettings` is not `Clone`, so each listener builds its own.
pub(crate) fn add_listeners<A>(
    service: &mut Service<A>,
    port: u16,
    tls: Option<(&str, &str)>,
) -> anyhow::Result<()> {
    let mut addresses = vec![(format!("0.0.0.0:{port}"), None)];
    if ipv6_available() {
        addresses.push((format!("[::]:{port}"), Some(ipv6_only())));
    } else {
        tracing::warn!(port, "this machine has no IPv6: listening on IPv4 only");
    }
    for (address, options) in addresses {
        if let Some((cert, key)) = tls {
            let settings = build_tls_settings(cert, key, &address)?;
            service.add_tls_with_settings(&address, options, settings);
        } else if let Some(options) = options {
            service.add_tcp_with_settings(&address, options);
        } else {
            service.add_tcp(&address);
        }
    }
    Ok(())
}

/// Ends the process when Pingora cannot open a listener.
///
/// Pingora opens each service's listeners in that service's own thread and `expect`s the result,
/// so a port it cannot bind panics one thread and leaves the process running with nothing
/// listening: systemd shows the unit `active` while every connection is refused. Exiting non-zero
/// instead fails the unit, puts the cause in the journal, and lets `Restart=on-failure` try again.
/// Other panics keep Pingora's own handling, so a request that panics cannot take the edge down.
pub(crate) fn exit_when_a_listener_fails() {
    let report = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        report(info);
        if info
            .payload_as_str()
            .is_some_and(|message| message.starts_with(LISTENER_PANIC))
        {
            tracing::error!("a listener could not be opened; exiting so systemd restarts the edge");
            std::process::exit(1);
        }
    }));
}

#[cfg(test)]
#[path = "listeners_tests.rs"]
mod tests;
