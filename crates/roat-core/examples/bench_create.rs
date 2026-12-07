use roat_core::identity::Identity;
use roat_core::state::{
    derive_seal_key, load_sealed_with_key, save_sealed_mode, save_sealed_with_key, AppState,
};
use std::time::Instant;

fn ms(t: Instant) -> u128 {
    t.elapsed().as_millis()
}

fn main() {
    let t = Instant::now();
    let phrase = Identity::generate_phrase_only().unwrap();
    println!("phrase_only: {} ms", ms(t));

    let t = Instant::now();
    let id = Identity::from_phrase(&phrase).unwrap();
    println!(
        "from_phrase (full derive): {} ms userid={}",
        ms(t),
        id.userid
    );

    let path = std::env::temp_dir()
        .join("roat-bench.sealed")
        .to_string_lossy()
        .to_string();
    let state = AppState {
        identity_entropy_b64: xsro_rs::b64u_encode(&id.entropy),
        ..AppState::default()
    };

    let t = Instant::now();
    save_sealed_mode(&path, "bench passphrase", &state, "passphrase").unwrap();
    println!("seal_save (argon2): {} ms", ms(t));

    // cached-key save path (what the app does after unlock)
    let salt = roat_core::state::peek_seal_salt(&path).unwrap();
    let key = derive_seal_key("bench passphrase", &salt).unwrap();
    let t = Instant::now();
    save_sealed_with_key(&path, &key, &salt, &state, "passphrase").unwrap();
    println!("seal_save_cached_key: {} ms", ms(t));

    let t = Instant::now();
    let (loaded, mode, _s) = load_sealed_with_key(&path, &key).unwrap();
    println!(
        "seal_load_cached_key: {} ms mode={} name={:?}",
        ms(t),
        mode,
        loaded.display_name
    );

    // message crypto roundtrip x3 with cached secret material
    let recip = xsro_rs::generate_recipient();
    let signer = xsro_rs::generate_signer();
    let t = Instant::now();
    for _ in 0..3 {
        let env = xsro_rs::encrypt(&recip.public, b"bench message", &signer.secret).unwrap();
        let mut replay = xsro_rs::MemoryReplayStore::new();
        let pt = xsro_rs::decrypt(&env, &recip.secret, &signer.public, &mut replay).unwrap();
        assert_eq!(pt, b"bench message");
    }
    println!("encrypt+decrypt x3: {} ms total", ms(t));
    let _ = std::fs::remove_file(&path);
}
