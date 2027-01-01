//! Updates over Flight's existing verified same-device connection. Only signed
//! packages from the private catalog are eligible. iOS still verifies signing,
//! provisioning and the identity of the app being replaced.
use super::{c_string, quoted, with_room, Link, RRDevice};
use idevice::{
    afc::{opcode::AfcFopenMode, AfcClient},
    installation_proxy::InstallationProxyClient,
    IdeviceError, RsdService,
};
use plist::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    ffi::{c_char, CStr},
    fs::File,
    io::Read,
    path::Path,
    ptr,
    time::Duration,
};
use tokio::time::timeout;

// Same main app IDs as tools/ios-family-manifest.py. No extension, URL or
// catalog-provided identifier can expand this list.
const APPS: &[&str] = &[
    "org.ld0.wobot",
    "org.rootenterprise.ytdl",
    "org.ld0.tabulate",
    "org.rootenterprise.yhwhmobile",
    "org.ld0.yhwh-health",
    "org.ld0.yhwh.helth",
    "dev.rskottap.yhwhhealth",
    "org.ld0.yhwh-weather",
    "com.thedynamiclinker.yhwh.cloud",
    "org.weboard.ime",
    "org.rootenterprise.nostalgia",
    "com.thedynamiclinker.optimal",
    "org.rootenterprise.ancestral",
    "org.rootenterprise.btshouse",
    "org.rootenterprise.btsideas",
    "org.ld0.dos",
    "org.ld0.lanternduel",
];

const BAD_REQUEST: i32 = 1;
const BAD_PACKAGE: i32 = 2;
const STALE: i32 = 3;
const LINK: i32 = 4;
const REFUSED: i32 = 5;
const UNCONFIRMED: i32 = 6;
const CANCELLED: i32 = 7;
const MAX_IPA: u64 = 128 << 20;
const LOOKUP: Duration = Duration::from_secs(15);

#[derive(Debug, Eq, PartialEq)]
struct Release {
    version: String,
    build: String,
}

fn numeric(raw: &str) -> Option<Vec<u64>> {
    if raw.is_empty() || raw.len() > 64 { return None; }
    let mut parts = Vec::new();
    for part in raw.split('.') {
        if part.is_empty() || !part.bytes().all(|b| b.is_ascii_digit()) { return None; }
        parts.push(part.parse().ok()?);
    }
    while parts.last() == Some(&0) { parts.pop(); }
    Some(parts)
}

fn compatible(old: &Release, new: &Release) -> bool {
    let (Some(from), Some(to)) = (numeric(&old.build), numeric(&new.build)) else {
        return false;
    };
    if let (Some(a), Some(b)) = (numeric(&old.version), numeric(&new.version)) {
        if a != b { return b > a; } // A new marketing version can reset the build.
    }
    to >= from // Same-build signing renewals are selected by the catalog client.
}

fn release(id: &str, info: &Value) -> Option<Release> {
    let fields = info.as_dictionary()?;
    if fields.get("CFBundleIdentifier")?.as_string()? != id
        || ["IsPlaceholder", "Placeholder", "IsDemoted"].iter().any(|k|
            fields.get(*k).and_then(Value::as_boolean) == Some(true))
    {
        return None;
    }
    let build = fields.get("CFBundleVersion")?.as_string()?;
    numeric(build)?;
    let version = fields.get("CFBundleShortVersionString")
        .and_then(Value::as_string).unwrap_or("");
    if version.len() > 128 { return None; }
    Some(Release { version: version.into(), build: build.into() })
}

type Inventory = BTreeMap<String, Release>;

async fn lookup(link: &mut Link, ids: &[&str]) -> Result<Inventory, i32> {
    if ids.is_empty() || !ids.iter().all(|id| APPS.contains(id)) { return Err(BAD_REQUEST); }
    timeout(LOOKUP, async {
        let mut proxy = InstallationProxyClient::connect_rsd(&mut link.handle, &mut link.handshake)
            .await.map_err(|_| LINK)?;
        let wanted = ids.iter().map(|id| id.to_string()).collect();
        let result = proxy.get_apps(Some("User"), Some(wanted)).await.map_err(|_| LINK)?;
        let mut filtered = Inventory::new();
        for &id in ids {
            if let Some(app) = result.get(id).and_then(|info| release(id, info)) {
                filtered.insert(id.to_string(), app);
            }
        }
        Ok(filtered)
    }).await.map_err(|_| UNCONFIRMED)?
}

fn json(apps: Inventory) -> String {
    let entries = apps.into_iter().map(|(id, app)| {
        format!("{}:{{\"version\":{},\"build\":{}}}",
                quoted(&id), quoted(&app.version), quoted(&app.build))
    }).collect::<Vec<_>>();
    format!("{{{}}}", entries.join(","))
}

/// # Safety
/// The caller must retain a live RRDevice and its stop flag until return.
#[no_mangle]
pub unsafe extern "C" fn family_inventory(device: *mut RRDevice) -> *mut c_char {
    let Some(device) = (unsafe { device.as_ref() }) else { return ptr::null_mut() };
    let result = with_room(|| {
        let mut link = device.link.lock().map_err(|_| String::new())?;
        if link.stop.raised() { return Err(String::new()); }
        let apps = device.runtime.block_on(lookup(&mut link, APPS)).map_err(|_| String::new())?;
        Ok(json(apps))
    });
    result.map(c_string).unwrap_or(ptr::null_mut())
}

// Validate the one main app, never an extension's plist. Read from the same
// bounded immutable bytes that will be staged, without extracting to disk.
fn package(bytes: &[u8], bundle: &str, target: &str, digest: &str) -> Option<Release> {
    use futures_lite::io::{AssertAsync, AsyncReadExt, BufReader};
    if !APPS.contains(&bundle) || bytes.len() as u64 > MAX_IPA
        || !format!("{:x}", Sha256::digest(bytes)).eq_ignore_ascii_case(digest)
    {
        return None;
    }
    futures_lite::future::block_on(async {
        let cursor = AssertAsync::new(std::io::Cursor::new(bytes));
        let mut archive = async_zip::base::read::seek::ZipFileReader::new(BufReader::new(cursor))
            .await.ok()?;
        let mut root = None;
        let mut plist_index = None;
        let (mut profile, mut signature) = (false, false);
        let mut size = 0_u64;
        for (i, file) in archive.file().entries().iter().enumerate() {
            size = size.checked_add(file.uncompressed_size())?;
            if size > super::UNPACKED { return None; }
            let name = file.filename().as_str().ok()?;
            if name.starts_with('/') || name.contains('\\') || name.contains('\0')
                || name.split('/').any(|part| part == ".." || part == ".")
            {
                return None;
            }
            let Some(path) = name.strip_prefix("Payload/") else { continue };
            if path.is_empty() { continue; }
            let (app, child) = path.split_once('/')?;
            if !app.ends_with(".app") || root.is_some_and(|other| app != other) { return None; }
            root = Some(app);
            match child {
                "Info.plist" => {
                    if plist_index.is_some() || file.uncompressed_size() > super::INFO_PLIST {
                        return None;
                    }
                    plist_index = Some(i);
                }
                "embedded.mobileprovision" => profile = file.uncompressed_size() > 0,
                "_CodeSignature/CodeResources" => signature = file.uncompressed_size() > 0,
                _ => {}
            }
        }
        if !profile || !signature { return None; }
        let mut data = Vec::new();
        let reader = archive.reader_without_entry(plist_index?).await.ok()?;
        reader.take(super::INFO_PLIST + 1).read_to_end(&mut data).await.ok()?;
        if data.len() as u64 > super::INFO_PLIST { return None; }
        let info = plist::from_bytes::<Value>(&data).ok()?;
        let platforms = info.as_dictionary()?.get("CFBundleSupportedPlatforms")?.as_array()?;
        if platforms.len() != 1 || platforms[0].as_string()? != "iPhoneOS" { return None; }
        let app = release(bundle, &info)?;
        (app.build == target).then_some(app)
    })
}

fn read_ipa(path: &str) -> Option<Vec<u8>> {
    let path = Path::new(path);
    if !path.is_absolute() || !path.symlink_metadata().ok()?.is_file() { return None; }
    let mut file = File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    if !(1..=MAX_IPA).contains(&size) { return None; }
    let mut data = Vec::new();
    data.try_reserve_exact(size as usize).ok()?;
    data.resize(size as usize, 0);
    file.read_exact(&mut data).ok()?;
    Some(data)
}

async fn stage(link: &mut Link, remote: &str, bytes: &[u8]) -> Result<(), i32> {
    let mut files = AfcClient::connect_rsd(&mut link.handle, &mut link.handshake)
        .await.map_err(|_| LINK)?;
    if files.get_file_info("PublicStaging").await.is_err() {
        files.mk_dir("PublicStaging").await.map_err(|_| LINK)?;
    }
    let mut output = files.open(remote, AfcFopenMode::WrOnly).await.map_err(|_| LINK)?;
    let result: Result<(), i32> = async {
        for chunk in bytes.chunks(1 << 20) {
            if link.stop.raised() { return Err(CANCELLED); }
            output.write_entire(chunk).await.map_err(|_| LINK)?;
        }
        Ok(())
    }.await;
    let closed = output.close().await.map_err(|_| LINK);
    result.and(closed)
}

async fn upgrade(link: &mut Link, bundle: &str, installed: &str, target: &Release, bytes: &[u8])
    -> Result<(), i32>
{
    // A per-job name protects other transfers. Clean just this path, including
    // on cancellation or timeout, using a fresh session if the old one broke.
    let remote = format!("PublicStaging/wobot-{}.ipa", uuid::Uuid::new_v4());
    let result = timeout(Duration::from_secs(300), async {
        stage(link, &remote, bytes).await?;
        // Recheck at the last opportunity in case an app was updated or
        // removed while the download was in progress. Never try Install.
        let current = lookup(link, &[bundle]).await?;
        let old = current.get(bundle).ok_or(STALE)?;
        if old.build != installed || !compatible(old, target) { return Err(STALE); }
        let mut proxy = InstallationProxyClient::connect_rsd(&mut link.handle, &mut link.handshake)
            .await.map_err(|_| LINK)?;
        let mut options = plist::Dictionary::new();
        options.insert("CFBundleIdentifier".into(), Value::String(bundle.into()));
        if link.stop.raised() { return Err(CANCELLED); }
        // From here on iOS owns the transaction. Never terminate the app,
        // delete its container, or fall back to an uninstall/reinstall.
        proxy.upgrade(remote.as_str(), Some(Value::Dictionary(options))).await.map_err(|e| {
            match e {
                IdeviceError::InstallationProxy(_) | IdeviceError::ApplicationVerificationFailed(_) => REFUSED,
                _ => UNCONFIRMED,
            }
        })?;
        for attempt in 0..4 {
            if attempt > 0 { tokio::time::sleep(Duration::from_millis(500)).await; }
            let apps = lookup(link, &[bundle]).await.map_err(|_| UNCONFIRMED)?;
            if apps.get(bundle).is_some_and(|app| app.build == target.build
                && (target.version.is_empty() || app.version == target.version))
            {
                return Ok(());
            }
        }
        Err(UNCONFIRMED)
    }).await.unwrap_or(Err(UNCONFIRMED));

    let _ = timeout(Duration::from_secs(5), async {
        if let Ok(mut files) = AfcClient::connect_rsd(&mut link.handle, &mut link.handshake).await {
            let _ = files.remove(remote).await;
        }
    }).await;
    result
}

/// # Safety
/// Keep device and stop flag alive, and pass five valid NUL-terminated UTF-8
/// strings. Keep the app-private file alive and unchanged through the call.
#[no_mangle]
pub unsafe extern "C" fn family_upgrade(
    device: *mut RRDevice,
    path: *const c_char,
    bundle: *const c_char,
    installed_build: *const c_char,
    target_build: *const c_char,
    sha256: *const c_char,
) -> i32 {
    let Some(device) = (unsafe { device.as_ref() }) else { return BAD_REQUEST };
    let [Some(path), Some(id), Some(installed), Some(target), Some(digest)] =
        [path, bundle, installed_build, target_build, sha256].map(|p| {
            if p.is_null() { None } else { unsafe { CStr::from_ptr(p) }.to_str().ok() }
        }) else { return BAD_REQUEST };
    if !APPS.contains(&id) || numeric(installed).is_none() || numeric(target).is_none()
        || digest.len() != 64 || !digest.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return BAD_REQUEST;
    }
    with_room(|| {
        let mut link = device.link.lock().map_err(|_| String::new())?;
        if link.stop.raised() { return Ok(CANCELLED); }
        let Some(bytes) = read_ipa(path) else { return Ok(BAD_PACKAGE) };
        let Some(next) = package(&bytes, id, target, digest) else { return Ok(BAD_PACKAGE) };
        if link.stop.raised() { return Ok(CANCELLED); }
        let result = device.runtime.block_on(upgrade(&mut link, id, installed, &next, &bytes));
        Ok(result.err().unwrap_or(0))
    }).unwrap_or(LINK)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "org.ld0.tabulate";
    const PLIST: &[u8] = br#"<?xml version="1.0"?><plist version="1.0"><dict>
        <key>CFBundleIdentifier</key><string>org.ld0.tabulate</string>
        <key>CFBundleShortVersionString</key><string>2.1</string>
        <key>CFBundleVersion</key><string>10</string>
        <key>CFBundleSupportedPlatforms</key><array><string>iPhoneOS</string></array>
    </dict></plist>"#;

    fn archive(extra: &str) -> Vec<u8> {
        use async_zip::{base::write::ZipFileWriter, Compression, ZipEntryBuilder};
        futures_lite::future::block_on(async {
            let mut zip = ZipFileWriter::new(Vec::new());
            // The markers exercise shape validation only. iOS checks signatures.
            for path in ["Payload/A.app/Info.plist", "Payload/A.app/embedded.mobileprovision",
                         "Payload/A.app/_CodeSignature/CodeResources", extra] {
                let entry = ZipEntryBuilder::new(path.into(), Compression::Deflate);
                zip.write_entry_whole(entry, PLIST).await.unwrap();
            }
            zip.close().await.unwrap()
        })
    }

    #[test]
    fn binds_the_package_to_the_catalog_and_only_one_main_app() {
        let bytes = archive("Payload/A.app/PlugIns/B.appex/Info.plist");
        let hash = format!("{:x}", Sha256::digest(&bytes));
        assert_eq!(package(&bytes, ID, "10", &hash).unwrap().version, "2.1");
        assert!(package(&bytes, "org.ld0.wobot", "10", &hash).is_none());
        assert!(package(&bytes, ID, "11", &hash).is_none());
        assert!(package(&bytes, ID, "10", &"0".repeat(64)).is_none());
        for bad in ["Payload/A.app/Info.plist", "Payload/B.app/Info.plist",
                    "Payload/A.app/../B", "Payload/B.bundle/Info.plist"] {
            let bytes = archive(bad);
            let hash = format!("{:x}", Sha256::digest(&bytes));
            assert!(package(&bytes, ID, "10", &hash).is_none());
        }
    }

    #[test]
    fn recognizes_renewals_and_rejects_rollbacks() {
        let make = |version: &str, build: &str| Release { version: version.into(), build: build.into() };
        let current = make("2.1", "10");
        assert!(compatible(&current, &make("2.1.0", "10")));
        assert!(compatible(&current, &make("2.1", "10.2")));
        assert!(!compatible(&current, &make("2.1", "9.9")));
        assert!(!compatible(&current, &make("2.0", "11")));
        assert!(!compatible(&current, &make("2.1", "10..1")));
        assert!(compatible(&current, &make("2.2", "1")));
    }

    #[test]
    fn excludes_placeholder_entries_and_returns_only_build_metadata() {
        let mut info = plist::from_bytes::<Value>(PLIST).unwrap();
        let app = release(ID, &info).unwrap();
        assert_eq!(json(BTreeMap::from([(ID.into(), app)])),
                   r#"{"org.ld0.tabulate":{"version":"2.1","build":"10"}}"#);
        info.as_dictionary_mut().unwrap().insert("IsPlaceholder".into(), true.into());
        assert!(release(ID, &info).is_none());
        assert_eq!(json(Inventory::new()), "{}");
    }
}
