//! OS-native keystore (`macOS Keychain`, `Windows DPAPI`) and in-memory test store.

use std::collections::HashMap;
use std::fmt;
#[cfg(any(target_os = "macos", target_os = "windows"))]
use std::io::Write;
#[cfg(any(target_os = "macos", target_os = "windows"))]
use std::process::{Command, Output, Stdio};
use std::sync::Mutex;

use zeroize::Zeroizing;

use crate::VaultError;

/// Default Keychain/DPAPI service namespace for `OsKeyStore`.
const DEFAULT_SERVICE: &str = "com.medbrains.desktop.vault";
/// Maximum character length allowed for keystore identifiers.
const MAX_IDENT_LEN: usize = 128;
/// Standard RFC 4648 base64 alphabet.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Persistence boundary for a device's OS-protected wrapped vault key material.
pub trait DeviceKeyStore {
    /// Stores `wrapped_key` under `account`, overwriting any prior entry.
    fn save_wrapped_key(&self, account: &str, wrapped_key: &[u8]) -> Result<(), VaultError>;
    /// Loads wrapped key bytes for `account`, or `None` if absent.
    fn load_wrapped_key(&self, account: &str) -> Result<Option<Zeroizing<Vec<u8>>>, VaultError>;
    /// Deletes any stored wrapped key for `account` idempotently.
    fn delete_wrapped_key(&self, account: &str) -> Result<(), VaultError>;
}

/// Thread-safe in-memory keystore for unit tests; redacts stored keys in `Debug`.
#[derive(Default)]
pub struct InMemoryKeyStore(Mutex<HashMap<String, Zeroizing<Vec<u8>>>>);

impl fmt::Debug for InMemoryKeyStore {
    /// Never prints stored key material.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("InMemoryKeyStore([REDACTED])")
    }
}

impl InMemoryKeyStore {
    /// Creates an empty in-memory keystore.
    pub fn new() -> Self {
        Self::default()
    }
}

impl DeviceKeyStore for InMemoryKeyStore {
    fn save_wrapped_key(&self, account: &str, wrapped_key: &[u8]) -> Result<(), VaultError> {
        validate_ident(account)?;
        let val = Zeroizing::new(wrapped_key.to_vec());
        self.0.lock().map_err(lock_err)?.insert(account.into(), val);
        Ok(())
    }
    fn load_wrapped_key(&self, account: &str) -> Result<Option<Zeroizing<Vec<u8>>>, VaultError> {
        validate_ident(account)?;
        Ok(self.0.lock().map_err(lock_err)?.get(account).cloned())
    }
    fn delete_wrapped_key(&self, account: &str) -> Result<(), VaultError> {
        validate_ident(account)?;
        self.0.lock().map_err(lock_err)?.remove(account);
        Ok(())
    }
}

/// OS-native keystore backed by macOS Keychain (`security`) or Windows DPAPI (`PowerShell`).
///
/// Fails closed with `VaultError::UnsupportedOs` on unsupported platforms; never falls back to
/// plaintext files on disk and never logs key material.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OsKeyStore {
    service: String,
}

impl Default for OsKeyStore {
    fn default() -> Self {
        Self {
            service: DEFAULT_SERVICE.to_owned(),
        }
    }
}

impl OsKeyStore {
    /// Creates an OS keystore scoped to `service` after validating the identifier.
    pub fn new(service: &str) -> Result<Self, VaultError> {
        validate_ident(service)?;
        Ok(Self {
            service: service.to_owned(),
        })
    }

    /// Returns the configured keystore service namespace.
    pub fn service(&self) -> &str {
        &self.service
    }
}

impl DeviceKeyStore for OsKeyStore {
    fn save_wrapped_key(&self, account: &str, wrapped_key: &[u8]) -> Result<(), VaultError> {
        validate_ident(account)?;
        #[cfg(target_os = "macos")]
        {
            let b64 = encode_base64(wrapped_key);
            let (svc, val) = (&self.service, b64.as_str());
            let line = format!("add-generic-password -U -s {svc} -a {account} -w {val}\n");
            let cmd = Zeroizing::new(line);
            let out = run_cmd("/usr/bin/security", &["-i"], Some(cmd.as_bytes()))?;
            let ok = out.status.success();
            ok.then_some(())
                .ok_or_else(|| ks_err("keychain save failed"))
        }
        #[cfg(target_os = "windows")]
        {
            let path = dpapi_path(&self.service, account)?;
            if let Some(dir) = path.parent() {
                std::fs::create_dir_all(dir)?;
            }
            let protected = run_dpapi("Protect", &encode_base64(wrapped_key))?;
            std::fs::write(path, protected.as_bytes()).map_err(VaultError::Io)
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = wrapped_key;
            Err(VaultError::UnsupportedOs)
        }
    }

    fn load_wrapped_key(&self, account: &str) -> Result<Option<Zeroizing<Vec<u8>>>, VaultError> {
        validate_ident(account)?;
        #[cfg(target_os = "macos")]
        {
            let s = self.service.as_str();
            let args = ["find-generic-password", "-s", s, "-a", account, "-w"];
            let out = run_cmd("/usr/bin/security", &args, None)?;
            if out.status.code() == Some(44) {
                return Ok(None);
            }
            if !out.status.success() {
                return Err(ks_err("keychain load failed"));
            }
            let b64 = Zeroizing::new(String::from_utf8(out.stdout).map_err(|_| VaultError::Codec)?);
            decode_base64(b64.trim()).map(Some)
        }
        #[cfg(target_os = "windows")]
        match std::fs::read_to_string(dpapi_path(&self.service, account)?) {
            Ok(raw) => decode_base64(run_dpapi("Unprotect", raw.trim())?.trim()).map(Some),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(err) => Err(VaultError::Io(err)),
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        Err(VaultError::UnsupportedOs)
    }

    fn delete_wrapped_key(&self, account: &str) -> Result<(), VaultError> {
        validate_ident(account)?;
        #[cfg(target_os = "macos")]
        {
            let s = self.service.as_str();
            let args = ["delete-generic-password", "-s", s, "-a", account];
            let out = run_cmd("/usr/bin/security", &args, None)?;
            let ok = out.status.success() || out.status.code() == Some(44);
            ok.then_some(())
                .ok_or_else(|| ks_err("keychain delete failed"))
        }
        #[cfg(target_os = "windows")]
        match std::fs::remove_file(dpapi_path(&self.service, account)?) {
            Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(VaultError::Io(err)),
            _ => Ok(()),
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        Err(VaultError::UnsupportedOs)
    }
}

/// Runs a subprocess with optional secret stdin and captured stdout (stderr silenced).
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn run_cmd(bin: &str, args: &[&str], input: Option<&[u8]>) -> Result<Output, VaultError> {
    let mut cmd = Command::new(bin);
    cmd.args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = cmd.spawn()?;
    if let (Some(bytes), Some(mut pipe)) = (input, child.stdin.take()) {
        pipe.write_all(bytes)?;
    }
    child.wait_with_output().map_err(VaultError::Io)
}

/// Invokes Windows CurrentUser DPAPI `Protect`/`Unprotect` via PowerShell stdin/stdout.
#[cfg(target_os = "windows")]
fn run_dpapi(op: &str, input_b64: &str) -> Result<Zeroizing<String>, VaultError> {
    let script = format!(
        "Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());$r=[System.Security.Cryptography.ProtectedData]::{op}($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser);[Convert]::ToBase64String($r)"
    );
    let args = ["-NoProfile", "-NonInteractive", "-Command", &script];
    let out = run_cmd("powershell.exe", &args, Some(input_b64.as_bytes()))?;
    if !out.status.success() {
        return Err(ks_err("Windows DPAPI operation failed"));
    }
    String::from_utf8(out.stdout)
        .map(Zeroizing::new)
        .map_err(|_| VaultError::Codec)
}

/// Resolves the per-user Windows DPAPI blob path for a validated `(service, account)`.
#[cfg(target_os = "windows")]
fn dpapi_path(service: &str, account: &str) -> Result<std::path::PathBuf, VaultError> {
    let base = std::env::var_os("LOCALAPPDATA").ok_or_else(|| ks_err("LOCALAPPDATA not set"))?;
    let file = format!("MedBrains\\keystore\\{service}__{account}.dpapi").replace(':', "_");
    Ok(std::path::PathBuf::from(base).join(file))
}

/// Maps a poisoned mutex error into a non-secret `VaultError::KeyStore`.
fn lock_err<T>(_: T) -> VaultError {
    ks_err("lock poisoned")
}
/// Constructs a `VaultError::KeyStore` without secret material.
fn ks_err(msg: &str) -> VaultError {
    VaultError::KeyStore(msg.to_owned())
}
/// Validates a keystore identifier against command injection or path traversal characters.
fn validate_ident(val: &str) -> Result<(), VaultError> {
    let ok = !val.is_empty()
        && val.len() <= MAX_IDENT_LEN
        && val
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-_:".contains(&b));
    ok.then_some(())
        .ok_or_else(|| ks_err("invalid keystore identifier"))
}

/// Encodes `bytes` using standard RFC 4648 base64 into zeroizing memory.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
pub(crate) fn encode_base64(bytes: &[u8]) -> Zeroizing<String> {
    let mut out = Zeroizing::new(String::with_capacity(bytes.len().div_ceil(3) * 4));
    let (chunks, rem) = bytes.as_chunks::<3>();
    for &[a, b, c] in chunks {
        let n = (usize::from(a) << 16) | (usize::from(b) << 8) | usize::from(c);
        for sh in [18, 12, 6, 0] {
            out.push(B64[(n >> sh) & 0x3f] as char);
        }
    }
    if !rem.is_empty() {
        let a = usize::from(rem[0]);
        let b = usize::from(*rem.get(1).unwrap_or(&0));
        let n = (a << 16) | (b << 8);
        out.push(B64[(n >> 18) & 0x3f] as char);
        out.push(B64[(n >> 12) & 0x3f] as char);
        out.push(if rem.len() == 2 {
            B64[(n >> 6) & 0x3f] as char
        } else {
            '='
        });
        out.push('=');
    }
    out
}

/// Strictly decodes standard RFC 4648 base64 into zeroizing bytes, rejecting malformed padding.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
pub(crate) fn decode_base64(input: &str) -> Result<Zeroizing<Vec<u8>>, VaultError> {
    let (chunks, rem) = input.as_bytes().as_chunks::<4>();
    if !rem.is_empty() {
        return Err(VaultError::Codec);
    }
    let mut out = Zeroizing::new(Vec::with_capacity(chunks.len() * 3));
    for (idx, &[c0, c1, c2, c3]) in chunks.iter().enumerate() {
        let last = idx + 1 == chunks.len();
        let (v0, v1) = (b64_val(c0)?, b64_val(c1)?);
        out.push((v0 << 2) | (v1 >> 4));
        if c2 == b'=' {
            if !last || c3 != b'=' || (v1 & 0x0f) != 0 {
                return Err(VaultError::Codec);
            }
            continue;
        }
        let v2 = b64_val(c2)?;
        out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
        if c3 == b'=' {
            if !last || (v2 & 0x03) != 0 {
                return Err(VaultError::Codec);
            }
            continue;
        }
        out.push(((v2 & 0x03) << 6) | b64_val(c3)?);
    }
    Ok(out)
}

/// Maps one standard RFC 4648 base64 byte to its 6-bit value.
#[cfg(any(target_os = "macos", target_os = "windows", test))]
const fn b64_val(byte: u8) -> Result<u8, VaultError> {
    match byte {
        b'A'..=b'Z' => Ok(byte - b'A'),
        b'a'..=b'z' => Ok(byte - b'a' + 26),
        b'0'..=b'9' => Ok(byte - b'0' + 52),
        b'+' => Ok(62),
        b'/' => Ok(63),
        _ => Err(VaultError::Codec),
    }
}
