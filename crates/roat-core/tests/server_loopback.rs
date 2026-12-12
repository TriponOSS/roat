use roat_core::engine::Core;
use roat_core::identity::{signer_mailbox_token, Identity};
use roat_core::proto::{send_req, ClientReq, RelayNode};
use roat_core::relay::{serve_listener, RelayConfig};
use roat_core::state::{AppState, GroupDescriptor, GroupMember};
use tokio::net::TcpListener;

fn member(id: &Identity) -> GroupMember {
    GroupMember {
        userid: id.userid.clone(),
        recipient_public: id.recipient.public.clone(),
        signer_public: id.signer.public.clone(),
        pic_b64: String::new(),
    }
}

#[tokio::test]
async fn server_sync_and_hostile_paths() {
    let dir = std::env::temp_dir().join(format!("roat-server-test-{}", std::process::id()));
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

    let alice_id = Identity::from_entropy(&[31u8; 32]).unwrap();
    let bob_id = Identity::from_entropy(&[32u8; 32]).unwrap();
    let carol_id = Identity::from_entropy(&[33u8; 32]).unwrap();
    let mut alice = Core::new(alice_id.clone(), AppState::default(), nodes.clone());
    let mut bob = Core::new(bob_id.clone(), AppState::default(), nodes.clone());
    let mut carol = Core::new(carol_id.clone(), AppState::default(), nodes.clone());

    for (core, others) in [
        (&mut alice, [&bob_id, &carol_id]),
        (&mut bob, [&alice_id, &carol_id]),
        (&mut carol, [&alice_id, &bob_id]),
    ] {
        for o in others {
            let card = Identity::encode_card(&o.card(None));
            core.add_contact(&card, "peer").unwrap();
        }
        assert_eq!(core.poll_all().await.unwrap(), 0);
    }
    let (au, bu, cu) = (
        alice.identity.userid.clone(),
        bob.identity.userid.clone(),
        carol.identity.userid.clone(),
    );

    // --- server invite / accept preserves pending until Join ---
    let rid = alice
        .create_server("crew", std::slice::from_ref(&bu))
        .await
        .unwrap();
    bob.poll_all().await.unwrap();
    assert!(
        bob.state
            .servers
            .get(&rid)
            .map(|r| !r.accepted)
            .unwrap_or(false),
        "server invite pending"
    );
    bob.accept_server(&rid).await.unwrap();
    alice.poll_all().await.unwrap(); // rack_accepted processed

    // --- channel added to server; adding a server member syncs them into it ---
    let gid = alice
        .create_group("announce", std::slice::from_ref(&bu))
        .await
        .unwrap();
    bob.poll_all().await.unwrap();
    bob.accept_group(&gid).unwrap();
    alice.add_channel_to_server(&rid, &gid).await.unwrap();
    bob.poll_all().await.unwrap();

    alice.add_server_member(&rid, &cu).await.unwrap();
    carol.poll_all().await.unwrap();
    assert!(
        carol
            .state
            .servers
            .get(&rid)
            .map(|r| !r.accepted)
            .unwrap_or(false),
        "carol server invite pending"
    );
    carol.accept_server(&rid).await.unwrap();
    alice.poll_all().await.unwrap(); // rack_accepted -> resync channels
    carol.poll_all().await.unwrap();
    assert!(
        carol
            .state
            .groups
            .get(&gid)
            .map(|g| !g.accepted)
            .unwrap_or(false),
        "carol should have a pending channel invite from server sync"
    );
    carol.accept_group(&gid).unwrap();
    alice.send_group(&gid, "welcome carol").await.unwrap();
    carol.poll_all().await.unwrap();
    let chist = carol
        .state
        .history
        .get(&format!("group:{gid}"))
        .cloned()
        .unwrap_or_default();
    assert!(chist.iter().any(|x| x.body == "welcome carol"));

    // --- removing a server member removes them from owned channels ---
    alice.remove_server_member(&rid, &cu).await.unwrap();
    assert!(
        alice
            .state
            .groups
            .get(&gid)
            .and_then(|g| g.descriptor.member(&cu))
            .is_none(),
        "carol removed from channel on owner"
    );
    bob.poll_all().await.unwrap();
    assert!(
        bob.state
            .groups
            .get(&gid)
            .and_then(|g| g.descriptor.member(&cu))
            .is_none(),
        "channel update reached bob without carol"
    );
    carol.send_group(&gid, "still here?").await.unwrap();
    alice.poll_all().await.unwrap();
    let ahist = alice
        .state
        .history
        .get(&format!("group:{gid}"))
        .cloned()
        .unwrap_or_default();
    assert!(
        !ahist.iter().any(|x| x.body == "still here?"),
        "removed member's group message must be rejected"
    );

    // --- delete-for-everyone only works on your own messages ---
    let msgid = alice.send_dm(&bu, "mine").await.unwrap();
    bob.poll_all().await.unwrap();
    bob.send_delete(&au, &msgid).await.unwrap();
    alice.poll_all().await.unwrap();
    let dm = alice.state.history.get(&bu).cloned().unwrap_or_default();
    let m = dm.iter().find(|x| x.id == msgid).expect("alice copy");
    assert!(!m.deleted, "bob must not delete alice's message");
    assert_eq!(m.body, "mine");

    // --- starred + mute are local core state ---
    alice.set_starred(&bu, &msgid, true).unwrap();
    let dm = alice.state.history.get(&bu).cloned().unwrap_or_default();
    assert!(dm.iter().find(|x| x.id == msgid).unwrap().starred);
    alice.set_muted(&bu, true);
    assert!(alice.state.muted.contains(&bu));

    // --- forged descriptor: member tries to seize ownership of a group ---
    let gid2 = alice
        .create_group("real group", std::slice::from_ref(&bu))
        .await
        .unwrap();
    bob.poll_all().await.unwrap();
    bob.accept_group(&gid2).unwrap();
    let mut forged = GroupDescriptor {
        group_id: gid2.clone(),
        name: "pwned".into(),
        owner_userid: bu.clone(),
        owner_signer_public: bob_id.signer.public.clone(),
        revision: 99,
        created_ms: 1,
        members: vec![member(&bob_id), member(&alice_id)],
        sig_ed_b64: String::new(),
        sig_pq_b64: String::new(),
    };
    let (ed, pq) = xsro_rs::sign_bytes(&bob_id.signer.secret, &forged.signing_bytes()).unwrap();
    forged.sig_ed_b64 = xsro_rs::b64u_encode(&ed);
    forged.sig_pq_b64 = xsro_rs::b64u_encode(&pq);
    let inner = serde_json::json!({
        "v": 1, "kind": "group_update", "ts": 1,
        "group_id": gid2, "revision": 99,
        "descriptor": serde_json::to_value(&forged).unwrap(),
    });
    let plain = serde_json::to_vec(&inner).unwrap();
    let env = xsro_rs::encrypt(&alice_id.recipient.public, &plain, &bob_id.signer.secret).unwrap();
    let resp = send_req(
        &addr,
        &ClientReq::Deposit {
            token: signer_mailbox_token(&alice_id.signer.public),
            recipient_signer_ed_b64: xsro_rs::b64u_encode(&alice_id.signer.public.ed25519),
            envelope: env,
        },
    )
    .await
    .unwrap();
    assert!(matches!(
        resp,
        roat_core::proto::RelayResp::OkDeposit { .. }
    ));
    alice.poll_all().await.unwrap();
    let g = alice.state.groups.get(&gid2).expect("group still there");
    assert_eq!(
        g.descriptor.name, "real group",
        "forged descriptor rejected"
    );
    assert_eq!(g.descriptor.owner_userid, au);
    assert_ne!(g.descriptor.revision, 99);

    let _ = std::fs::remove_dir_all(dir);
}
