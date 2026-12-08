---
date: 2026-12-07
title: Smooth MedBrains OS responsiveness on 4 GiB appliances and add Tianocore TPM runner
status: decided
area: os
---

## What

Tune MedBrains OS memory management, software-rendered shell CSS, and PostgreSQL worker memory for 4 GiB appliances, and add `--tpm` (swtpm TPM 2.0) and `--window` (native Cocoa/GTK display) flags to `os/qemu-run.sh`.

- Expand zram to `min(ram, 4096)` (lazily allocated) and add smooth VM watermarks (`vm.watermark_boost_factor=0`, `vm.watermark_scale_factor=125`, `vm.dirty_background_ratio=5`, `vm.dirty_ratio=10`, `vm.vfs_cache_pressure=50`).
- Cap glibc malloc arenas (`MALLOC_ARENA_MAX=2`) on `cage-console` and `medbrains-server`.
- Scale WebKitGTK page/network pressure ceilings (`256 MiB` / `64 MiB`), background view idle reclaim (`180s`), and PostgreSQL `work_mem` / `maintenance_work_mem` (`4 MB` / `64 MB`) when total RAM is `<= 4.5 GiB`.
- Reduce Cairo software-rendered `box-shadow` blur radii in `medbrains-shell/src/style.css` (`40px`/`24px` -> `8px`/`4px`) to cut per-frame CPU rasterization cost.
- Add `--tpm` (`swtpm --tpm2` + `tpm-tis-device`) and `--window` flags to `os/qemu-run.sh` for repeatable fresh TPM 2.0 setup testing under Tianocore EDK2 UEFI.

## Why

On 4 GiB hardware and VMs running `GSK_RENDERER=cairo` with software rasterization, large Gaussian shadow blurs, unbounded glibc arena fragmentation, default kswapd watermark boosts, and 10-minute idle WebKit views caused visible UI stutter and premature memory pressure. Testing encrypted first-boot disk setup locally also required a one-command Tianocore EDK2 + virtual TPM 2.0 runner because Apple Virtualization in UTM does not expose a TPM device.

## Rejected

- **Switching `GSK_RENDERER` to `ngl`:** Already measured in `os/README.md` to grow shell RSS from 125 MB to 272 MB on software Mesa without a hardware GPU.
- **Disabling disk encryption or AppArmor for speed:** Never trade security invariants for responsiveness.
- **Using disk-backed swap:** Patient data in memory must never reach unencrypted swap partitions; zram stays strictly RAM-only with zstd compression.
