use roat_core::identity::Identity;
use roat_core::state::load_sealed_v2_device;

// Reads the user's sealed state with the on-device device key and prints
// their contact card (used once to hand the test bot a pinned card).
fn main() {
    let dir = std::env::var("ROAT_USER_DATA").unwrap_or_else(|_| {
        format!(
            "{}/.local/share/app.roat.messenger",
            std::env::var("HOME").unwrap_or_default()
        )
    });
    let device_raw = std::fs::read(format!("{dir}/device.key")).expect("device.key");
    let mut device_key = [0u8; 32];
    if device_raw.len() == 32 {
        device_key.copy_from_slice(&device_raw);
    } else {
        let dec = xsro_rs::b64u_decode_strict(std::str::from_utf8(&device_raw).unwrap().trim())
            .expect("device key b64");
        device_key.copy_from_slice(&dec);
    }
    let (state, _sk) = load_sealed_v2_device(&format!("{dir}/state.sealed"), &device_key)
        .expect("load sealed state with device key");
    let entropy = xsro_rs::b64u_decode_strict(&state.identity_entropy_b64).expect("entropy");
    let identity = Identity::from_entropy(&entropy).expect("identity");
    eprintln!("userid: {}", identity.userid);
    println!(
        "{}",
        Identity::encode_card(&identity.card(Some(state.display_name.clone())))
    );
}
