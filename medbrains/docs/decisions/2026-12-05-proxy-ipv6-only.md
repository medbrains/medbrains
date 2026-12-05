---
date: 2026-12-05
title: The edge's IPv6 listeners are IPv6-only, and a listener it cannot open ends the process
status: decided
area: reliability
---

## What

`medbrains-proxy` keeps two listeners per port, `0.0.0.0` and `[::]`, and sets `IPV6_V6ONLY` on
the `[::]` one through Pingora's `TcpSocketOptions { ipv6_only: Some(true) }`. Pingora 0.9.1
takes these options for TLS listeners too (`add_tls_with_settings(addr, Some(options), tls)`),
so plain and TLS ports are opened the same way. Where the machine cannot open an IPv6 socket at
all, the edge listens on IPv4 only and logs a warning.

Pingora `expect`s its listeners inside each service's thread, so a port it cannot open panicked
that thread and left a running process with nothing listening. A panic hook now exits the process
with status 1 when the panic is Pingora's "Failed to build listeners"; systemd marks the unit
failed, the journal says why, and `Restart=on-failure` tries again. A test pins that text in the
vendored source.

`medbrains-front` binds its own sockets and already exits on a failed bind. Its `[::]` listeners
are meant to be dual-stack, so it now clears `IPV6_V6ONLY` on the socket instead of trusting
`net.ipv6.bindv6only`.

## Why

On a live Ubuntu 24.04 install (2026-12-03) the default `bindv6only=0` made `[::]` dual-stack, so
it collided with `0.0.0.0`; Pingora retried, the listener threads panicked with `AddrInUse`, and
systemd kept showing `active` while the site refused every connection. The boxes were fixed by
hand with `bindv6only=1`; setting the flag per socket makes the code right whatever the sysctl
says. The same sysctl would have cut IPv4 off any `[::]`-only front, hence the front change.

Two IPv6-only-plus-IPv4 listeners rather than one dual-stack socket: IPv4 peers stay plain IPv4
addresses instead of `::ffff:` mapped ones, so the edge's IPv4 address rules keep matching, and
a kernel without IPv6 still serves IPv4.

## Rejected

- One dual-stack `[::]` listener (`ipv6_only: Some(false)`) and no `0.0.0.0`: IPv4 clients would
  arrive as mapped IPv6 addresses, and a machine without IPv6 would have no listener at all.
- Relying on the `bindv6only=1` sysctl alone: a fresh install breaks again, and the front breaks
  with it.
- Exiting on every panic: one request that panics would restart the edge for every user.
- Pre-binding the ports in `main` and dropping them before Pingora binds: it checks a moment that
  has passed, and still leaves a later failure silent.
