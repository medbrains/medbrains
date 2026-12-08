#!/usr/bin/env bash
# Boots a built image in QEMU (Tianocore EDK2 UEFI) on Apple silicon (HVF) or arm64 Linux (KVM).
#
#   ./qemu-run.sh [--fresh] [--tpm] [--window] [path/to/image.raw]
#
# The image stays untouched: the VM writes to a 32 GB qcow2 overlay, which is
# what first boot grows the data partition into. --fresh discards the overlay
# and TPM state (a brand-new box); without it, a reboot keeps its data.
# --tpm attaches a virtual TPM 2.0 (swtpm) so first boot seals /var to TPM2.
# --window opens a native macOS Cocoa display instead of headless VNC.
#
#   Web:     https://localhost:8443  (OS_WEB_PORT to change it)
#   Sign-in: https://localhost:9443  (OS_IDP_PORT to change it)
#   Serial:  $OS_WORK/vm/serial.sock   (socat -,raw,echo=0 UNIX:<path>)
#   Monitor: $OS_WORK/vm/monitor.sock  (screendump /path/to/shot.png -f png)
#   Screen:  $OS_WORK/vm/vnc.sock; size OS_SCREEN_W x OS_SCREEN_H (1280x800)
#   Input:   $OS_WORK/vm/qmp.sock (QMP send-key, input-send-event)
#   LAN:     OS_NET_ARGS replaces the network devices (tests/two-machines.sh wires two boxes)
#   OS_SECOND_NIC=1 adds a second wired link, for choosing between them.
set -euo pipefail

OS_WORK="${OS_WORK:-/tmp/mb-osimage}"
VM="$OS_WORK/vm"
FRESH=0
USE_TPM="${OS_TPM:-0}"
USE_WINDOW="${OS_WINDOW:-0}"
while [[ $# -gt 0 ]]; do
    case "$1" in
        --fresh) FRESH=1; shift ;;
        --tpm) USE_TPM=1; shift ;;
        --window) USE_WINDOW=1; shift ;;
        *) break ;;
    esac
done
if [[ "$FRESH" == 1 ]]; then
    rm -rf "$VM"
fi
IMAGE="${1:-$(ls -t "$OS_WORK"/out-arm64/medbrains-os*.raw | head -1)}"
mkdir -p "$VM"

QEMU_SHARE="$(dirname "$(dirname "$(command -v qemu-system-aarch64)")")/share/qemu"
[[ -f "$VM/vars.fd" ]] || cp "$QEMU_SHARE/edk2-arm-vars.fd" "$VM/vars.fd"
[[ -f "$VM/disk.qcow2" ]] || qemu-img create -q -f qcow2 -F raw -b "$IMAGE" "$VM/disk.qcow2" 32G

case "$(uname -s)" in
    Darwin) ACCEL=hvf ;;
    *) ACCEL=kvm ;;
esac

TPM_ARGS=()
SWTPM_PID=""
QEMU_PID=""
cleanup() {
    if [[ -n "$QEMU_PID" ]]; then
        kill "$QEMU_PID" 2>/dev/null || true
    fi
    if [[ -n "$SWTPM_PID" ]]; then
        kill "$SWTPM_PID" 2>/dev/null || true
    fi
}
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM
if [[ "$USE_TPM" == 1 ]]; then
    command -v swtpm >/dev/null 2>&1 || { echo "swtpm is required for --tpm (brew install swtpm)" >&2; exit 1; }
    mkdir -p "$VM/tpm"
    rm -f "$VM/swtpm.sock"
    swtpm socket --tpm2 --tpmstate "dir=$VM/tpm" --ctrl "type=unixio,path=$VM/swtpm.sock" --log "file=$VM/swtpm.log" &
    SWTPM_PID=$!
    for _ in $(seq 1 50); do
        [[ -S "$VM/swtpm.sock" ]] && break
        sleep 0.1
    done
    TPM_ARGS=(-chardev "socket,id=chrtpm,path=$VM/swtpm.sock" -tpmdev emulator,id=tpm0,chardev=chrtpm -device tpm-tis-device,tpmdev=tpm0)
fi

DISPLAY_ARGS=(-display none -vnc "unix:$VM/vnc.sock")
if [[ "$USE_WINDOW" == 1 ]]; then
    if [[ "$(uname -s)" == Darwin ]]; then
        DISPLAY_ARGS=(-display cocoa,zoom-to-fit=on -vnc "unix:$VM/vnc.sock")
    else
        DISPLAY_ARGS=(-display gtk -vnc "unix:$VM/vnc.sock")
    fi
fi

# One word per argument, because a caller's devices arrive as a single string.
# shellcheck disable=SC2086
NET_ARGS="${OS_NET_ARGS:--netdev user,id=net0,hostfwd=tcp:127.0.0.1:${OS_WEB_PORT:-8443}-:443,hostfwd=tcp:127.0.0.1:${OS_IDP_PORT:-9443}-:9443 -device virtio-net-pci,netdev=net0}"
QEMU_CMD=(
    qemu-system-aarch64
    -machine virt -accel "$ACCEL" -cpu host -smp 4 -m "${OS_MEM_MB:-4096}"
    -drive "if=pflash,format=raw,readonly=on,file=$QEMU_SHARE/edk2-aarch64-code.fd"
    -drive "if=pflash,format=raw,file=$VM/vars.fd"
    -drive "if=virtio,format=qcow2,file=$VM/disk.qcow2"
    -device "virtio-gpu-pci,xres=${OS_SCREEN_W:-1280},yres=${OS_SCREEN_H:-800}" -device qemu-xhci -device usb-kbd -device usb-tablet
    -device i6300esb
    ${TPM_ARGS[@]+"${TPM_ARGS[@]}"}
    $NET_ARGS
    ${OS_SECOND_NIC:+-netdev user,id=net1,net=10.0.3.0/24 -device virtio-net-pci,netdev=net1}
    "${DISPLAY_ARGS[@]}"
    -serial "unix:$VM/serial.sock,server,nowait"
    -monitor "unix:$VM/monitor.sock,server,nowait"
    -qmp "unix:$VM/qmp.sock,server,nowait"
)
if [[ "$USE_TPM" == 1 ]]; then
    "${QEMU_CMD[@]}" &
    QEMU_PID=$!
    wait "$QEMU_PID"
else
    exec "${QEMU_CMD[@]}"
fi
