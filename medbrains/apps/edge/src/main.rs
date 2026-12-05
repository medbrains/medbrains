//! medbrains-edge appliance — serves a Loro-CRDT-backed doc store to
//! every device on the hospital LAN, and registers itself via mDNS.
//!
//! The sync listener speaks plain `ws://` and binds loopback only. Devices
//! reach it as `wss://<host>/ws` through the front proxy, which terminates TLS
//! (rustls, hybrid X25519MLKEM768). A non-loopback `listen` is refused at
//! start-up rather than served as plaintext on the network.
//!
//! Usage:
//!   medbrains-edge --config /etc/medbrains-edge/config.toml

mod peer;
mod roster_fetch;

use anyhow::{Context, Result};
use clap::Parser;
use futures::{SinkExt, StreamExt};
use mdns_sd::{ServiceDaemon, ServiceInfo};
use medbrains_edge::SyncSession;
use medbrains_edge::sync::Frame;
use medbrains_edge::{DocStore, MerkleAudit, SyncServer};
use serde::Deserialize;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;
use tracing::{error, info, warn};

#[derive(Parser, Debug)]
#[command(name = "medbrains-edge", about = "MedBrains LAN Sync Edge Appliance")]
struct Cli {
    #[arg(short, long, default_value = "/etc/medbrains-edge/config.toml")]
    config: PathBuf,
}

#[derive(Debug, Deserialize)]
struct Config {
    /// Loopback address the plain-`ws://` sync listener binds. Defaults to
    /// `127.0.0.1:7811`; a non-loopback address is refused (see `parse_listen`).
    #[serde(default = "default_listen")]
    listen: String,
    /// Disable in public standalone installs that do not need LAN discovery.
    mdns_enabled: Option<bool>,
    /// Hostname to advertise via mDNS (must end with `.local.`)
    mdns_hostname: String,
    /// Friendly service name shown in tools like `dns-sd -B`
    service_name: String,
    docs_path: PathBuf,
    chain_path: PathBuf,
    /// Peer-to-peer sync. Absent means the appliance serves its LAN listener
    /// only, which is how every existing install is configured.
    iroh: Option<peer::IrohConfig>,
}

/// Loopback by default: the front proxy is the only way in from the network.
fn default_listen() -> String {
    "127.0.0.1:7811".to_owned()
}

/// Parses the `listen` setting and refuses any address that is not loopback.
///
/// The listener has no TLS, so binding it to a LAN or public interface would
/// put clinical sync traffic on the wire in clear. Failing to start is the
/// safe answer; devices go through the proxy's `wss://<host>/ws` instead.
fn parse_listen(listen: &str) -> Result<SocketAddr> {
    let addr: SocketAddr = listen
        .parse()
        .with_context(|| format!("listen = {listen:?} is not an ip:port"))?;
    if !addr.ip().is_loopback() {
        anyhow::bail!(
            "listen = {addr} refused: this listener speaks plaintext ws:// and must not be \
             reachable from the network. Bind 127.0.0.1:7811 (the default) and let devices \
             connect through the front proxy at wss://<host>/ws"
        );
    }
    Ok(addr)
}

/// Reads the config, binds the loopback sync listener, announces it over mDNS
/// when enabled, starts optional iroh peer sync, and serves connections forever.
#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "medbrains_edge=info,medbrains_edge_app=info".into()),
        )
        .init();

    let cli = Cli::parse();
    let cfg_bytes =
        std::fs::read_to_string(&cli.config).with_context(|| format!("read {:?}", cli.config))?;
    let cfg: Config = toml::from_str(&cfg_bytes)?;

    let docs = DocStore::new(cfg.docs_path);
    let audit = MerkleAudit::new(cfg.chain_path);
    let server = Arc::new(SyncServer::new(docs, audit));

    let listen = parse_listen(&cfg.listen)?;
    let listener = TcpListener::bind(listen).await?;
    info!(%listen, "sync server listening on loopback; TLS is the front proxy's");

    // mDNS — let devices on the LAN find us by service type
    // `_medbrains-sync._tcp.local.`
    let _mdns = if cfg.mdns_enabled.unwrap_or(true) {
        let mdns = ServiceDaemon::new()?;
        let port = listen.port();
        let info = ServiceInfo::new(
            "_medbrains-sync._tcp.local.",
            &cfg.service_name,
            &cfg.mdns_hostname,
            "",
            port,
            None,
        )?;
        mdns.register(info).context("mDNS register")?;
        info!(service = %cfg.service_name, hostname = %cfg.mdns_hostname, port, "mDNS service announced");
        Some(mdns)
    } else {
        info!("mDNS service announcement disabled");
        None
    };

    if let Some(iroh_cfg) = cfg.iroh {
        if iroh_cfg.enabled {
            let server = Arc::clone(&server);
            // Alongside the LAN listener, not instead of it: devices already
            // paired over WebSocket keep working while a fleet moves across.
            tokio::spawn(async move {
                if let Err(e) = peer::serve(iroh_cfg, server).await {
                    error!(error = %e, "iroh sync endpoint stopped");
                }
            });
        } else {
            info!("peer-to-peer sync is configured but disabled");
        }
    }

    loop {
        let (stream, peer) = match listener.accept().await {
            Ok(s) => s,
            Err(e) => {
                error!(error = %e, "accept failed");
                continue;
            }
        };
        let server = Arc::clone(&server);
        tokio::spawn(async move {
            if let Err(e) = handle_conn(server, stream, peer).await {
                warn!(%peer, error = %e, "client disconnected with error");
            }
        });
    }
}

async fn handle_conn(
    server: Arc<SyncServer>,
    stream: tokio::net::TcpStream,
    peer: SocketAddr,
) -> Result<()> {
    let ws = accept_async(stream).await.context("ws handshake")?;
    info!(%peer, "client connected");
    let (mut tx, mut rx) = ws.split();

    // The protocol lives in medbrains-edge so a second transport cannot drift
    // from this one. This loop only moves bytes.
    let mut session = SyncSession::new(server);

    while let Some(msg) = rx.next().await {
        let msg = match msg {
            Ok(m) => m,
            Err(e) => {
                warn!(%peer, error = %e, "ws read error");
                break;
            }
        };
        let text = match msg {
            Message::Text(t) => t,
            Message::Binary(_) => {
                warn!(%peer, "binary frames not supported in this protocol");
                continue;
            }
            Message::Close(_) => break,
            _ => continue,
        };

        let frame: Frame = match serde_json::from_str(&text) {
            Ok(f) => f,
            Err(e) => {
                let err = Frame::Error {
                    message: format!("frame parse: {e}"),
                };
                send_frame(&mut tx, &err).await?;
                continue;
            }
        };

        let response = session.handle(frame).await;
        send_frame(&mut tx, &response).await?;
    }
    info!(%peer, "client disconnected");
    Ok(())
}

async fn send_frame<S>(tx: &mut S, frame: &Frame) -> Result<()>
where
    S: SinkExt<Message, Error = tokio_tungstenite::tungstenite::Error> + Unpin,
{
    let s = serde_json::to_string(frame)?;
    tx.send(Message::Text(s)).await.context("ws write")?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{Config, parse_listen};

    const MINIMAL: &str = r#"
        mdns_hostname = "edge.local."
        service_name  = "edge"
        docs_path     = "/tmp/docs"
        chain_path    = "/tmp/chain"
    "#;

    #[test]
    fn listen_defaults_to_loopback() -> anyhow::Result<()> {
        let cfg: Config = toml::from_str(MINIMAL)?;
        assert!(parse_listen(&cfg.listen)?.ip().is_loopback());
        Ok(())
    }

    #[test]
    fn loopback_addresses_are_accepted() {
        assert!(parse_listen("127.0.0.1:7811").is_ok());
        assert!(parse_listen("[::1]:7811").is_ok());
    }

    #[test]
    fn network_addresses_are_refused() {
        for addr in [
            "0.0.0.0:7811",
            "[::]:7811",
            "192.168.1.20:7811",
            "10.0.0.5:7811",
        ] {
            assert!(parse_listen(addr).is_err(), "{addr} must be refused");
        }
    }
}
