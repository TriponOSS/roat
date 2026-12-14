use roat_core::engine::Core;
use roat_core::identity::Identity;
use roat_core::proto::RelayNode;
use roat_core::relay::{serve_listener, RelayConfig};
use roat_core::state::{AppState, InviteCode};
use tokio::net::TcpListener;

#[tokio::test]
async fn invite_redeem_group_and_server() {
    let dir = std::env::temp_dir().join(format!("roat-invite-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap().to_string();
    tokio::spawn(serve_listener(
        listener,
        RelayConfig {
            data_dir: dir.clone(),
        },
    ));
    let nodes = vec![RelayNode {
        id: "test".into(),
        addr: addr.clone(),
    }];

    let alice_id = Identity::from_entropy(&[41u8; 32]).unwrap();
    let bob_id = Identity::from_entropy(&[42u8; 32]).unwrap();
    let carol_id = Identity::from_entropy(&[43u8; 32]).unwrap();
    let (au, bu, cu) = (
        alice_id.userid.clone(),
        bob_id.userid.clone(),
        carol_id.userid.clone(),
    );

    // Alice (owner) knows bob+carol; bob/carol here are fresh installs:
    // no contacts, no relay nodes configured.
    let mut alice = Core::new(alice_id.clone(), AppState::default(), nodes.clone());
    for o in [&bob_id, &carol_id] {
        let card = Identity::encode_card(&o.card(None));
        alice.add_contact(&card, "peer").unwrap();
    }
    alice.poll_all().await.unwrap(); // register alice's mailbox
    let mut bob = Core::new(bob_id.clone(), AppState::default(), Vec::new());
    let mut carol = Core::new(carol_id.clone(), AppState::default(), Vec::new());

    // --- group invite: only a listed member can redeem ---
    let gid = alice
        .create_group("invite club", std::slice::from_ref(&bu))
        .await
        .unwrap();
    let code = alice.make_invite_group(&gid).unwrap();

    let stranger_err = carol.preview_invite(&code).unwrap_err();
    assert!(
        stranger_err.contains("does not list you"),
        "non-member rejected: {stranger_err}"
    );
    assert!(
        carol.redeem_invite(&code).is_err(),
        "non-member cannot redeem"
    );

    // The owner herself cannot redeem her own invite.
    assert!(
        alice.preview_invite(&code).is_err(),
        "owner redeem rejected"
    );

    // Tampered name breaks the owner signature.
    let mut tampered = InviteCode::decode(&code).unwrap();
    tampered.descriptor.as_mut().unwrap().name = "pwned".into();
    assert!(
        bob.preview_invite(&tampered.encode()).is_err(),
        "tampered descriptor rejected"
    );

    // Forged owner key breaks the owner binding.
    let mut forged = InviteCode::decode(&code).unwrap();
    forged.descriptor.as_mut().unwrap().owner_signer_public = bob_id.signer.public.clone();
    assert!(
        bob.preview_invite(&forged.encode()).is_err(),
        "forged owner rejected"
    );

    // Bob previews, redeems: node added, group pending, owner contact seeded.
    let preview = bob.preview_invite(&code).unwrap();
    assert_eq!(preview.kind, "group");
    assert_eq!(preview.name, "invite club");
    assert_eq!(preview.nodes, vec![addr.clone()]);

    let redeemed = bob.redeem_invite(&code).unwrap();
    assert_eq!(redeemed.nodes_added, vec![addr.clone()]);
    assert_eq!(bob.nodes.len(), 1, "invite node merged into relay list");
    let g = bob.state.groups.get(&gid).expect("group stored");
    assert!(!g.accepted, "group pending until Join");
    assert!(bob.state.contacts.contains_key(&au), "owner contact seeded");
    assert!(
        !bob.state.contacts.contains_key(&bu),
        "no contact seeded for self"
    );
    // Register bob's mailbox on the invite-carried node before alice
    // sends: the relay rejects deposits to unregistered mailboxes.
    bob.poll_all().await.unwrap();

    bob.accept_group(&gid).unwrap();
    alice.send_group(&gid, "via invite").await.unwrap();
    bob.poll_all().await.unwrap();
    let hist = bob
        .state
        .history
        .get(&format!("group:{gid}"))
        .cloned()
        .unwrap_or_default();
    assert!(
        hist.iter().any(|x| x.body == "via invite"),
        "bob receives group mail on the invite-carried node"
    );

    // Re-redeeming after joining preserves the accepted state.
    bob.redeem_invite(&code).unwrap();
    assert!(bob.state.groups.get(&gid).unwrap().accepted);

    // --- server invite: redeem -> accept tells owner -> channels sync ---
    let rid = alice
        .create_server("crew", std::slice::from_ref(&bu))
        .await
        .unwrap();
    let chid = alice
        .create_group("announce", std::slice::from_ref(&bu))
        .await
        .unwrap();
    alice.add_channel_to_server(&rid, &chid).await.unwrap();
    alice.add_server_member(&rid, &cu).await.unwrap();
    let rcode = alice.make_invite_server(&rid).unwrap();

    let rpreview = carol.preview_invite(&rcode).unwrap();
    assert_eq!(rpreview.kind, "server");
    assert_eq!(rpreview.name, "crew");

    carol.redeem_invite(&rcode).unwrap();
    assert_eq!(carol.nodes.len(), 1, "carol got the node from the invite");
    assert!(
        carol
            .state
            .servers
            .get(&rid)
            .map(|r| !r.accepted)
            .unwrap_or(false),
        "server pending until Join"
    );
    carol.poll_all().await.unwrap(); // register carol's mailbox (see above)
                                     // Alice's channel invite to carol was queued in her outbox with
                                     // exponential backoff while carol had no registered mailbox (she
                                     // syncs channels at add time, before carol's redeem registers
                                     // her). Simulate the retry timer expiring; production delivers on
                                     // the next poll after the backoff.
    for entry in alice.state.outbox.iter_mut() {
        entry.next_attempt_ms = 0;
    }
    carol.accept_server(&rid).await.unwrap();
    alice.poll_all().await.unwrap(); // delivers queued invites; rack_accepted sync is a no-op
    carol.poll_all().await.unwrap();
    assert!(
        carol.state.groups.contains_key(&chid),
        "channel invite delivered after server accept"
    );
    carol.accept_group(&chid).unwrap();
    alice.send_group(&chid, "welcome via invite").await.unwrap();
    carol.poll_all().await.unwrap();
    let chist = carol
        .state
        .history
        .get(&format!("group:{chid}"))
        .cloned()
        .unwrap_or_default();
    assert!(chist.iter().any(|x| x.body == "welcome via invite"));

    let _ = std::fs::remove_dir_all(dir);
}
