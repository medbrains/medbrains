//! Both address families on one port, without the `[::]` socket claiming the IPv4 one.

use super::{LISTENER_PANIC, ipv6_available, ipv6_only};
use pingora_core::listeners::TcpSocketOptions;
use socket2::{Domain, Socket, Type};
use std::net::{SocketAddr, TcpListener, TcpStream};

/// Binds the way Pingora's `bind_tcp` does: `SO_REUSEADDR`, then the socket options, then bind.
fn bind_like_pingora(addr: SocketAddr, options: &TcpSocketOptions) -> std::io::Result<TcpListener> {
    let domain = if addr.is_ipv6() {
        Domain::IPV6
    } else {
        Domain::IPV4
    };
    let socket = Socket::new(domain, Type::STREAM, None)?;
    socket.set_reuse_address(true)?;
    if let Some(only) = options.ipv6_only {
        socket.set_only_v6(only)?;
    }
    socket.bind(&addr.into())?;
    socket.listen(16)?;
    Ok(socket.into())
}

/// The IPv4 listener, on a port the kernel picks; the IPv6 listener then takes the same port.
fn ipv4_listener() -> anyhow::Result<(TcpListener, u16)> {
    let v4 = bind_like_pingora("0.0.0.0:0".parse()?, &TcpSocketOptions::default())?;
    let port = v4.local_addr()?.port();
    Ok((v4, port))
}

/// The live-install failure: `[::]` after `0.0.0.0` on the same port. Both must bind, and
/// localhost must answer over `127.0.0.1` and `::1`.
#[test]
#[allow(clippy::print_stderr)] // a skipped test must say so in the test output
fn the_ipv6_listener_leaves_the_ipv4_port_to_the_ipv4_listener() -> anyhow::Result<()> {
    if !ipv6_available() {
        eprintln!("skipped: this machine cannot open an IPv6 socket");
        return Ok(());
    }
    let (_v4, port) = ipv4_listener()?;
    let _v6 = bind_like_pingora(format!("[::]:{port}").parse()?, &ipv6_only())?;
    TcpStream::connect(("127.0.0.1", port))?;
    TcpStream::connect(("::1", port))?;
    Ok(())
}

/// Without the flag, a dual-stack `[::]` collides: the bug the test above guards, reproduced, so a
/// pass above means the flag fixed it rather than the machine happening to allow it.
#[cfg(target_os = "linux")]
#[test]
fn a_dual_stack_ipv6_listener_collides_with_the_ipv4_one() -> anyhow::Result<()> {
    if !ipv6_available() {
        return Ok(());
    }
    let (_v4, port) = ipv4_listener()?;
    let mut dual_stack = TcpSocketOptions::default();
    dual_stack.ipv6_only = Some(false);
    let collided = bind_like_pingora(format!("[::]:{port}").parse()?, &dual_stack);
    assert_eq!(
        collided.err().map(|e| e.kind()),
        Some(std::io::ErrorKind::AddrInUse)
    );
    Ok(())
}

/// The exit hook matches Pingora's panic by its text; a re-vendored Pingora that rewords it would
/// leave a failed listener silent again.
#[test]
fn the_vendored_pingora_still_words_a_listener_failure_as_the_hook_expects() {
    let source = include_str!("../../../vendor/pingora-core-0.9.1/src/services/listening.rs");
    assert!(source.contains(&format!(".expect(\"{LISTENER_PANIC}\")")));
}
