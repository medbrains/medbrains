---
date: 2026-11-29
title: A rename on the boot partition flushes the moved file, not only its folder
status: decided
area: os
---
## What

Every rename in `medbrains-os-update` goes through `state::rename_durably`: rename, then flush the moved file at its new path, then the folder it went to, then the folder it left. That covers publishing a boot file (`boot::apply`), going back (`boot::go_back`), staging a boot file (`disk::copy_flushed`), the machine id and the update record. Jira MB-100, closes #5458.

## Why

A failure that could recur. `/boot` is FAT. Linux's FAT rename writes the new entry with size 0 and no start cluster; the real ones land only when the moved file's inode is written back. The updater flushed the folder and not the file, which made the empty entry durable: on QEMU, a power cut after publishing left `medbrains-os_1.0.2+3-0.efi` at 0 bytes, systemd-boot skipped it and 1.0.1 started, against `OS-UPDATES.md` ("power cut after publishing: starts new version on trial"). A cross-folder move also leaves the old entry in the folder it left, so that folder is flushed too. One helper means no future rename on the ESP can forget a step.

## Rejected

Flushing the whole boot partition (`sync --file-system /boot`, as #5451 does): it works, but shells out on every write and hides which step was missing. Flushing only at the boot-file call sites: the next rename added would repeat the bug. Routing `medbrains-os-setup`'s renames: they write to `/var/lib` on ext4, where flushing the folder is enough.
