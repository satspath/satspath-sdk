use satspath_sdk::hosted_alias::{discover_with, MainnetRecord};

#[tokio::test]
async fn mainnet_record_queries_follow_daemon_scope() {
    for (rail, expected) in [
        (
            MainnetRecord::Ark,
            vec!["u@satspath.com", "u@ark.satspath.com"],
        ),
        (
            MainnetRecord::LightningProfile,
            vec!["u@satspath.com", "u@ark.satspath.com"],
        ),
        (MainnetRecord::Onchain, vec!["u@btc.satspath.com"]),
    ] {
        let mut queries = Vec::new();
        let result = discover_with(
            "u@satspath.com",
            1000,
            rail,
            |name| {
                queries.push(name.clone());
                std::future::ready(Err(satspath_sdk::SatsPathError::AliasNotFound(name)))
            },
            || 100,
        )
        .await;
        assert!(result.is_err());
        assert_eq!(queries, expected);
    }
}

#[tokio::test]
async fn split_bitcoin_record_to_wallet_handoff() {
    use satspath_sdk::{
        hosted_alias::prepare_onchain, sdk_handoff::HandoffProof, Bip353Resolution,
    };
    let alias = "ana@daemon.satspath.com";
    let address = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT";
    let record = discover_with(
        alias,
        1000,
        MainnetRecord::Onchain,
        |name| {
            std::future::ready(Ok(Bip353Resolution {
                name: satspath_core::parse_bip353_name(&name).unwrap(),
                bitcoin_uri: format!("bitcoin:{address}"),
                dnssec_validated: true,
                ttl_seconds: Some(90),
                resolved_at: 100,
                warnings: vec![],
            }))
        },
        || 101,
    )
    .await
    .unwrap();
    let out = prepare_onchain(alias, 1000, &record, 101).unwrap();
    assert_eq!(out.alias, format!("₿{alias}"));
    assert_eq!(
        out.payment_uri,
        format!("bitcoin:{address}?amount=0.00001000")
    );
    assert_eq!(
        out.proof,
        HandoffProof::Dnssec {
            dns_name: "ana.user._bitcoin-payment.btc.daemon.satspath.com".into(),
            expires_at: 190
        }
    );
    assert!(prepare_onchain("ana@satspath.com", 1000, &record, 101).is_err());
    assert!(prepare_onchain(alias, 1000, &record, 190).is_err());
}

#[tokio::test]
async fn daemon_ark_and_profile_use_consolidated_zone_only_after_absence() {
    use satspath_sdk::{hosted_alias::lightning_endpoint, SatsPathError};
    let alias = "a@daemon.satspath.com";
    assert_eq!(
        lightning_endpoint(alias).unwrap(),
        "https://daemon.satspath.com/.well-known/lnurlp/a"
    );
    for rail in [MainnetRecord::Ark, MainnetRecord::LightningProfile] {
        let mut queries = Vec::new();
        let result = discover_with(
            alias,
            1000,
            rail,
            |name| {
                queries.push(name.clone());
                std::future::ready(Err(SatsPathError::AliasNotFound(name)))
            },
            || 100,
        )
        .await;
        assert!(result.is_err());
        assert_eq!(queries, [alias, "a@daemon.ark.satspath.com"]);
        let result = discover_with(
            alias,
            1000,
            rail,
            |name| {
                assert_eq!(name, alias);
                std::future::ready(Err(SatsPathError::DnssecUnavailable))
            },
            || 100,
        )
        .await;
        assert!(matches!(result, Err(SatsPathError::DnssecUnavailable)));
    }
}
